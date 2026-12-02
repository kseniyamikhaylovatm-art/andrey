import {placementRoutes} from './placement.js';
import {ReadingPilot} from './rea.js';
import {readingRoutes} from './rea-routes.js';
import {Router,type Response} from 'express';
import type {diagnosticsConfig} from './config.js';
import {z} from 'zod';
import type {Store} from '../store.js';
import type {Principal} from '../access.js';
import {AppError} from '../ai.js';
import {itemSchema,levels,skills} from './model.js';
import {availableForSelfTest,DiagnosticsStore,type Audio} from './store.js';
import {assessPronunciation,pronunciationWav,providersAvailable,rateText,transcribe} from './providers.js';
import taxonomy from './taxonomy.json' with {type:'json'};
import blueprints from './blueprints.json' with {type:'json'};

const form=z.object({modules:z.array(z.enum(skills)).min(1).max(8).transform(items=>[...new Set(items)]),
  level:z.enum(levels).default('B1'),topic:z.string().optional()}).strict();
const audioInput=z.object({mime:z.enum(['audio/webm','audio/ogg','audio/mpeg','audio/mp4','audio/wav']),
  data:z.string().min(16).max(8_000_000)}).strict();
function verifiedAudio(audio:Audio){
  if(!/^[A-Za-z0-9+/]+={0,2}$/.test(audio.data))throw new AppError(400,'Некорректная запись.');
  const bytes=Buffer.from(audio.data,'base64');
  if(bytes.length>5_000_000||bytes.length<12)throw new AppError(400,'Размер записи должен быть не больше 5 МБ.');
  const magic=bytes.toString('ascii',0,12);
  const known={
    'audio/webm':bytes.subarray(0,4).equals(Buffer.from('1a45dfa3','hex')),
    'audio/ogg':magic.startsWith('OggS'),
    'audio/mpeg':magic.startsWith('ID3')||(bytes[0]===255&&(bytes[1]&224)===224),
    'audio/mp4':magic.slice(4,8)==='ftyp',
    'audio/wav':magic.startsWith('RIFF')&&magic.slice(8)==='WAVE',
  };
  if(!known[audio.mime as keyof typeof known])throw new AppError(400,'Формат записи не соответствует файлу.');
  return audio;
}
const isTeacher=(res:Response)=>(res.locals.principal as Principal).role==='teacher';
function requireTeacher(res:Response){
  if(!isTeacher(res))throw new AppError(403,'Только преподаватель может выполнить это действие.');
}
function requireOwner(res:Response){
  const principal=res.locals.principal as Principal;
  if(principal.role!=='teacher'||principal.colleagueId)throw new AppError(403,'Банк заданий доступен только владельцу.');
}

export function diagnosticsRoutes(store:Store,{enabled,pilot}:ReturnType<typeof diagnosticsConfig>){
  const router=Router();
  const db=enabled?new DiagnosticsStore(store.db):undefined;
  router.get('/settings',(_req,res)=>res.json({enabled,pilot:enabled&&pilot,calibrated:false,providers:enabled?providersAvailable():undefined}));
  if(!db)return router;
  router.use('/placement',placementRoutes(store.db,pilot));
  router.use('/reading',readingRoutes(new ReadingPilot(store.db),pilot));
  const student=(res:Response):string=>res.locals.studentId;
  const checkPilot=()=>{if(!pilot)throw new AppError(409,'Прохождение пилота пока выключено.');};
  const previewOwner=(res:Response)=>{
    const principal=res.locals.principal as Principal;
    return principal.role==='teacher'?principal.colleagueId??'owner':undefined;
  };
  router.use(['/attempts/:id','/reports/:id'],(req,res,next)=>{
    const attempt=db.attempt(student(res),z.uuid().parse(req.params.id));
    if(attempt.preview&&attempt.preview!==previewOwner(res))throw new AppError(404,'Попытка не найдена.');
    res.locals.diagnosticPreview=Boolean(attempt.preview);
    next();
  });
  router.get('/catalog',(_req,res)=>{
    const rows=db.bank().filter(row=>row.item.skill!=='REA'&&availableForSelfTest(row,previewOwner(res)==='owner'));
    res.json({skills:taxonomy.competencies.map(skill=>({...skill,available:pilot&&rows.some(row=>row.item.skill===skill.id)})),
      levels,topics:taxonomy.topics,options:rows.map(({item})=>({skill:item.skill,level:item.target_level_hint,topics:item.topic_ids})),
      modes:blueprints.modes.map(mode=>mode.id)});
  });
  router.get('/bank',(_req,res)=>{
    requireOwner(res);
    res.json(db.bank().map(row=>({item:row.item,status:row.status,hasAudio:!!row.audio,recordedTurns:Object.keys(row.turnAudio??{}).map(Number)})));
  });
  router.post('/bank', (req,res)=>{
    requireOwner(res);
    const input=z.array(itemSchema).min(1).max(100).parse(Array.isArray(req.body)?req.body:[req.body]);
    res.status(201).json(db.saveItems(input));
  });
  router.patch('/bank/:id/:version',(req,res)=>{
    requireOwner(res);
    const change=z.object({status:z.enum(['pilot','retired']).optional(),reviewed:z.boolean().optional(),audio:audioInput.optional(),turn:z.number().int().min(0).max(7).optional()}).strict().parse(req.body);
    if(change.audio)verifiedAudio(change.audio);
    const row=db.configureItem(req.params.id,z.coerce.number().int().positive().parse(req.params.version),change);
    res.json({item:row.item,status:row.status,hasAudio:!!row.audio,recordedTurns:Object.keys(row.turnAudio??{}).map(Number)});
  });
  router.get('/bank/:id/:version/stats',(req,res)=>{
    requireOwner(res);
    res.json(db.itemStats(req.params.id,z.coerce.number().int().positive().parse(req.params.version)));
  });
  router.get('/bank/:id/:version/audio',(req,res)=>{
    requireOwner(res);
    const row=db.item(req.params.id,z.coerce.number().int().positive().parse(req.params.version));
    const turn=z.coerce.number().int().min(0).max(7).optional().parse(req.query.turn);
    const audio=turn===undefined?row.audio:row.turnAudio?.[turn];
    if(!audio)throw new AppError(404,'Запись задания отсутствует.');
    res.json(audio);
  });
  router.get('/history',(_req,res)=>res.json(db.history(student(res)).filter(attempt=>!attempt.preview||attempt.preview===previewOwner(res)).map(attempt=>db.summary(attempt))));
  router.post('/attempts',(req,res)=>{
    checkPilot();
    res.status(201).json(db.summary(db.create(student(res),form.parse(req.body),false,previewOwner(res))));
  });
  router.post('/assignments',(req,res)=>{
    checkPilot();requireTeacher(res);
    res.status(201).json(db.summary(db.create(student(res),form.parse(req.body),true)));
  });
  router.get('/attempts/:id',(req,res)=>{
    const attempt=db.attempt(student(res),req.params.id);
    res.json({...db.summary(attempt),current:isTeacher(res)&&!attempt.preview?null:db.present(attempt)});
  });
  router.post('/attempts/:id/responses',(req,res)=>{
    checkPilot();
    if(isTeacher(res)&&!res.locals.diagnosticPreview)throw new AppError(403,'Ответ сохраняется из кабинета ученика.');
    const answer=z.object({slot:z.number().int().nonnegative(),requestId:z.uuid(),status:z.enum(['answered','skipped','unknown','technical']),
      text:z.string().trim().min(1).max(12000).optional(),audio:audioInput.optional(),consent:z.literal(true).optional(),providerConsent:z.boolean().optional()}).strict().parse(req.body);
    if(answer.audio&&!answer.consent)throw new AppError(400,'Подтвердите согласие на сохранение записи.');
    if(answer.audio)verifiedAudio(answer.audio);
    const {consent,...response}=answer;
    db.answer(student(res),req.params.id,response);
    const attempt=db.attempt(student(res),req.params.id);
    res.json({...db.summary(attempt),current:db.present(attempt)});
  });
  router.post('/attempts/:id/play',(req,res)=>{
    checkPilot();
    if(isTeacher(res)&&!res.locals.diagnosticPreview)throw new AppError(403,'Запись ученика открывается в сеансе.');
    const {slot}=z.object({slot:z.number().int().nonnegative()}).strict().parse(req.body);
    res.json(db.update(student(res),req.params.id,attempt=>{
      const current=db.current(attempt);
      if(attempt.state!=='running'||current?.slot!==slot||!current.audio)throw new AppError(409,'Запись недоступна для текущего задания.');
      const count=attempt.replays[slot]??0;
      if(count>=(current.entry.item.stimulus?.replay_limit??2))throw new AppError(409,'Лимит прослушиваний исчерпан.');
      attempt.replays[slot]=count+1;
      return {...current.audio,replayed:count+1};
    }));
  });
  router.post('/attempts/:id/transition',(req,res)=>{
    checkPilot();
    if(isTeacher(res)&&!res.locals.diagnosticPreview)throw new AppError(403,'Сеанс меняется из кабинета ученика.');
    const {action}=z.object({action:z.enum(['pause','resume','finish'])}).strict().parse(req.body);
    db.update(student(res),req.params.id,attempt=>{
      if(action==='pause'&&attempt.state==='running')attempt.state='paused';
      else if(action==='resume'&&(attempt.state==='paused'||attempt.state==='assigned'))attempt.state='running';
      else if(action==='finish'&&attempt.state==='running')db.finish(attempt);
      else throw new AppError(409,'Действие недоступно для этого сеанса.');
    });
    const attempt=db.attempt(student(res),req.params.id);
    res.json({...db.summary(attempt),current:db.present(attempt)});
  });
  router.get('/reports/:id',(req,res)=>res.json(db.report(db.attempt(student(res),req.params.id),isTeacher(res))));
  router.get('/reports/:id/recordings/:slot',(req,res)=>{
    const attempt=db.attempt(student(res),req.params.id);
    if(attempt.state!=='finished')throw new AppError(409,'Запись доступна после завершения.');
    const audio=attempt.answers.find(answer=>answer.slot===Number(req.params.slot))?.audio;
    if(!audio)throw new AppError(404,'Запись не найдена.');
    res.json(audio);
  });
  router.post('/reports/:id/review-request',(req,res)=>{
    db.update(student(res),req.params.id,attempt=>{db.report(attempt,false);attempt.reviewRequested=true;});
    res.json({ok:true});
  });
  router.post('/reports/:id/provider',(req,res)=>{
    requireTeacher(res);checkPilot();
    const {slot}=z.object({slot:z.number().int().nonnegative()}).strict().parse(req.body);
    const owner=student(res),id=req.params.id,attempt=db.attempt(owner,id);
    db.report(attempt,true);
    const answer=attempt.answers.find(row=>row.slot===slot);
    const ref=attempt.items[slot];
    if(!answer?.providerConsent||answer.status!=='answered'||!ref)throw new AppError(403,'Для обработки провайдером требуется согласие ученика.');
    const {item}=db.item(ref.id,ref.version);
    const audio=answer.audio;
    if(!audio&&(!answer.text||!['semantic_short','written_response'].includes(item.type)))throw new AppError(400,'Для этого задания обработка провайдером недоступна.');
    const available=providersAvailable();
    const pronunciation=audio&&item.type==='read_aloud'&&available.pronunciation&&item.stimulus?.text&&audio.mime==='audio/wav';
    if(pronunciation)pronunciationWav(audio);
    if(audio?!pronunciation&&!available.transcription:!available.rater)throw new AppError(503,'Провайдер не настроен для этого формата. Доступна ручная проверка.');
    const at=Date.now();
    db.update(owner,id,value=>{
      const row=value.answers[slot],previous=row.providerJob;
      if(previous?.state==='complete'||(previous?.state==='running'&&at-previous.at<60000)||(previous?.attempts??0)>=3){
        throw new AppError(409,'Запрос уже обработан, выполняется или исчерпал лимит повторов.');
      }
      row.providerJob={at,attempts:(previous?.attempts??0)+1,state:'running'};
    });
    const job=pronunciation?assessPronunciation(audio,item.stimulus!.text!).then(pronunciation=>({pronunciation})):audio?transcribe(audio).then(transcript=>({transcript})):rateText(item,answer.text!).then(ai=>({ai}));
    void job.then(result=>{
      db.update(owner,id,value=>{
        const row=value.answers[slot];
        if(row.providerJob?.at!==at)return;
        Object.assign(row,result);
        row.providerJob.state='complete';
      });
    }).catch(()=>{
      try{db.update(owner,id,value=>{
        const row=value.answers[slot];
        if(row.providerJob?.at===at)row.providerJob.state='failed';
      });}catch{/* The attempt may have been deleted. */}
    });
    res.status(202).json({queued:true});
  });
  router.post('/reports/:id/reviews',(req,res)=>{
    requireTeacher(res);
    const input=z.object({slot:z.number().int().nonnegative(),reason:z.string().trim().min(1).max(2000),
      criteria:z.record(z.string(),z.number().int().min(0).max(3).nullable())}).strict().parse(req.body);
    db.update(student(res),req.params.id,attempt=>{
      const report=db.report(attempt,true);
      const row=report.evidence.find(row=>row.slot===input.slot);
      const allowed=row?.reviewCriteria??[];
      if(!row||row.status!=='answered'||!allowed.length||Object.keys(input.criteria).length!==allowed.length||
        !allowed.every(key=>Object.hasOwn(input.criteria,key)))throw new AppError(400,'Заполните утверждённые критерии задания.');
      attempt.answers[input.slot].reviews??=[];
      attempt.answers[input.slot].reviews!.push({at:new Date().toISOString(),criteria:input.criteria,reason:input.reason});
      attempt.reviewRequested=false;
    });
    res.json(db.report(db.attempt(student(res),req.params.id),true));
  });
  router.delete('/attempts/:id',(req,res)=>{
    db.attempt(student(res),req.params.id);
    db.delete(student(res),req.params.id);
    res.json({ok:true});
  });
  return router;
}
