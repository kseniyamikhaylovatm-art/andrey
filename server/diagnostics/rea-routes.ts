import {Router,type Response} from 'express';
import {z} from 'zod';
import type {Principal} from '../access.js';
import {AppError} from '../ai.js';
import {levels} from './model.js';
import {formCatalog,ReadingPilot,readingSummary} from './rea.js';

const level=z.enum(levels);
const plan=z.object({mode:z.enum(['fixed','routing']),levels:z.array(level).min(1).max(6),variant:z.enum(['A','B'])}).strict();
const principal=(res:Response)=>res.locals.principal as Principal;
function teacher(res:Response){
  const actor=principal(res);
  if(actor.role!=='teacher')throw new AppError(403,'Действие доступно преподавателю.');
  return actor.colleagueId?'colleague:'+actor.colleagueId:'owner';
}
const student=(res:Response):string=>res.locals.studentId;
const preview=(res:Response)=>principal(res).role==='teacher'?teacher(res):undefined;
export function readingRoutes(db:ReadingPilot,pilot:boolean){
  const router=Router();
  function enabled(){
    if(!pilot)throw new AppError(409,'Закрытый пилот пока выключен.');
  }
  router.get('/',(_req,res)=>{
    const actor=preview(res),id=student(res);
    res.json({pilot,bankReady:db.ready,allowed:db.allowed(id),forms:formCatalog().map(form=>({...form,approved:db.approved(form.id)})),
      attempts:db.history(id,actor).map(readingSummary)});
  });
  router.post('/bank',(req,res)=>{
    if(teacher(res)!=='owner')throw new AppError(403,'Банк загружает владелец сайта.');
    const {bank}=z.object({bank:z.string().min(1).max(900000)}).strict().parse(req.body);
    db.install(bank);
    res.json({ok:true});
  });
  router.get('/forms/:id',(req,res)=>{
    teacher(res);
    res.json(db.previewForm(req.params.id));
  });
  router.post('/forms/:id/approve',(req,res)=>{
    const actor=teacher(res);
    if(actor!=='owner')throw new AppError(403,'Формы утверждает владелец сайта.');
    z.object({reviewed:z.literal(true)}).strict().parse(req.body);
    db.approve(req.params.id,actor);
    res.json({ok:true});
  });
  router.post('/access',(req,res)=>{
    teacher(res);
    if(student(res)==='legacy')throw new AppError(400,'Выберите личный кабинет ученика.');
    const {allowed}=z.object({allowed:z.boolean()}).strict().parse(req.body);
    db.allow(student(res),allowed);
    res.json({ok:true});
  });
  router.post('/attempts',(req,res)=>{
    enabled();
    res.status(201).json(db.view(db.create(student(res),plan.parse(req.body),preview(res))));
  });
  router.post('/attempts/:id/repeat',(req,res)=>{
    enabled();
    const id=z.uuid().parse(req.params.id);
    res.status(201).json(db.view(db.create(student(res),{mode:'fixed',levels:['B1'],variant:'A'},preview(res),id)));
  });
  router.get('/attempts/:id',(req,res)=>{
    const a=db.attempt(student(res),z.uuid().parse(req.params.id),preview(res));
    if(a.state==='incomplete'||a.state==='finished')res.json({...db.report(a,!!preview(res)),current:null});
    else if((preview(res)&&!a.preview)||(!preview(res)&&!db.allowed(student(res))))res.json({...readingSummary(a),current:null});
    else res.json(db.view(a));
  });
  router.post('/attempts/:id/actions',(req,res)=>{
    enabled();
    const input=z.discriminatedUnion('action',[
      z.object({action:z.literal('answer'),itemId:z.string().max(120),option:z.string().max(20).optional(),requestId:z.uuid(),
        status:z.enum(['submitted','dont_know','skip','technical_invalid'])}).strict(),
      z.object({action:z.enum(['pause','resume','finish'])}).strict(),
    ]).parse(req.body);
    const actor=preview(res),owner=student(res);
    const a=db.update(owner,z.uuid().parse(req.params.id),actor,a=>{
      if(!actor&&!db.allowed(owner))throw new AppError(403,'Доступ к закрытому пилоту закрыт.');
      if(actor&&!a.preview)throw new AppError(403,'Ответы сохраняются из кабинета ученика.');
      if(input.action==='answer')db.answer(a,input);
      else if(input.action==='pause'&&a.state==='running')a.state='paused';
      else if(input.action==='resume'&&a.state==='paused')a.state='running';
      else if(input.action==='finish'&&(a.state==='paused'||a.state==='running')){
        a.state='incomplete';a.reason='manual_finish';
      }else throw new AppError(409,'Действие недоступно для этой попытки.');
    });
    const saved=input.action==='answer'&&input.status==='submitted'
      ?a.blocks.flatMap(block=>block.answers).find(answer=>answer.requestId===input.requestId&&answer.id===input.itemId&&answer.status==='submitted')
      :undefined;
    const state=a.state==='finished'||a.state==='incomplete'?{...db.report(a,!!actor),current:null}:db.view(a);
    res.json({...state,...saved?{feedback:{correct:saved.score===1}}:{}});

  });
  router.post('/attempts/:id/assessment',(req,res)=>{
    const author=teacher(res);
    const input=z.object({level,reason:z.string().trim().min(1).max(2000)}).strict().parse(req.body);
    const a=db.update(student(res),z.uuid().parse(req.params.id),author,a=>{
      db.report(a,true);
      if(!a.blocks.some(block=>block.answers.some(answer=>answer.score!==null)))
        throw new AppError(409,'Для оценки нужны ответы ученика.');
      a.assessment={...input,author,at:new Date().toISOString()};
    });
    res.json({...db.report(a,true),current:null});
  });
  return router;
}
