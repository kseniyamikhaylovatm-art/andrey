import {resolve} from 'node:path';
import {existsSync,readFileSync} from 'node:fs';
import {createHash,randomUUID,verify} from 'node:crypto';
import type {DatabaseSync} from 'node:sqlite';
import {Router,type Response} from 'express';
import {z} from 'zod';
import {AppError} from '../ai.js';
import type {Principal} from '../access.js';
import {levels} from './model.js';
import {current,report,start,submit,validateBank,type Bank,type Mode,type State} from './placement-engine.js';
import {placementBank} from './placement-bank.js';

type Block={levelIndex:number;answers:(number|null)[]};
type LegacyAttempt={id:string;blocks:Block[];finished:boolean};
const pass=6;

function legacyView(attempt:LegacyAttempt){
  if(attempt.finished){
    const blocks=attempt.blocks.map(({levelIndex,answers})=>{
      const level=levels[levelIndex],questions=placementBank[level];
      const correct=answers.filter((answer,index)=>answer===questions[index].correct).length;
      return {level,correct,total:questions.length,passed:correct>=pass};
    });
    return {id:attempt.id,result:{level:blocks.filter(block=>block.passed).at(-1)?.level??null,blocks}};
  }
  return {id:attempt.id};
}

const sources={
  general:{id:'ELE-PLACEMENT',file:'PLACEMENT_BANK.json',hash:'6d80d327f992c5939a80850d08a5fa7cf5b14eb119fd3ee563e773ce02fa8b63'},
  level:{id:'ELE-LEVEL-CHECK',file:'LEVEL_BANK.json',hash:'b0b8b39fe34c2a02f9e06d18636a2c0146489c03b4c7640f6c72b29971dabbee'},
};
const version='2.0.0',modes=['general','level'] as const;
function parseBank(mode:Mode,payload:string){
  const source=sources[mode];
  if(createHash('sha256').update(payload).digest('hex')!==source.hash)
    throw new AppError(400,'Выберите неизменённый файл '+source.file+'.');
  const bank=validateBank(JSON.parse(payload) as Bank);
  if(bank.mode!==mode||bank.version!==version||bank.id!==source.id)throw Error('Invalid bank identity');
  return bank;
}

const releaseKey=`-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAlFlT76X6qO7dZFuNZYEq8UQv8uft1BfJcoqqxFvStyg=
-----END PUBLIC KEY-----`;

export function installPlacementRelease(db:DatabaseSync,body:Buffer,signature:string){
  if(!/^[A-Za-z0-9_-]{86}$/.test(signature)||!verify(null,body,releaseKey,Buffer.from(signature,'base64url')))
    throw new AppError(403,'Подпись пакета не подтверждена.');
  const input=z.object({issued:z.number().int(),general:z.string().max(500000),level:z.string().max(500000)})
    .strict().parse(JSON.parse(body.toString('utf8')));
  if(Math.abs(Date.now()-input.issued)>300000)throw new AppError(403,'Подпись пакета устарела.');
  const banks=modes.map(mode=>parseBank(mode,input[mode]));
  db.exec('BEGIN IMMEDIATE');
  try{
    for(const bank of banks)db.prepare('INSERT OR IGNORE INTO placement_banks VALUES (?,?,?)')
      .run(bank.id,bank.version,input[bank.mode]);
    db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}
  return {installed:banks.map(bank=>({id:bank.id,version:bank.version,questions:bank.items.length}))};
}

export function placementRoutes(db:DatabaseSync,pilot:boolean){
  db.exec(`CREATE TABLE IF NOT EXISTS placement_v1 (
    id TEXT PRIMARY KEY,student_id TEXT NOT NULL REFERENCES students(id),actor TEXT NOT NULL,json TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS placement_v1_actor ON placement_v1(student_id,actor);`);
  const router=Router();
  router.use((_req,_res,next)=>{
    if(!pilot)throw new AppError(409,'Тест пока недоступен.');
    next();
  });
  const actor=(res:Response)=>{
    const p=res.locals.principal as Principal;
    return p.role==='student'?'student':p.colleagueId?'colleague:'+p.colleagueId:'owner';
  };
  db.exec(`CREATE TABLE IF NOT EXISTS placement_banks (
    bank_id TEXT NOT NULL,version TEXT NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(bank_id,version));
    CREATE TABLE IF NOT EXISTS placement_v2 (
      id TEXT PRIMARY KEY,student_id TEXT NOT NULL REFERENCES students(id),actor TEXT NOT NULL,json TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS placement_v2_owner ON placement_v2(student_id,actor);`);
  const banks=new Map<Mode,Bank>();
  for(const mode of modes){
    const source=sources[mode];
    const row=db.prepare('SELECT payload FROM placement_banks WHERE bank_id=? AND version=?').get(source.id,version) as {payload:string}|undefined;
    const file=[
      ...(process.env.PLACEMENT_BANK_DIR?[resolve(process.env.PLACEMENT_BANK_DIR,source.file)]:[]),
      '/etc/secrets/'+source.file,
      new URL('./private-placement/'+source.file,import.meta.url),
    ].find(candidate=>existsSync(candidate));
    const payload=row?.payload??(file?readFileSync(file,'utf8'):undefined);
    if(payload)banks.set(mode,parseBank(mode,payload));
  }
  type Attempt=State&{id:string;startedAt:string;completedAt?:string;assignmentId:null};
  type Row={json:string;actor:string};
  function canRead(res:Response,row:Row){return row.actor===actor(res)||(actor(res)!=='student'&&row.actor==='student');}
  function find(res:Response,id:string){
    const row=db.prepare('SELECT json,actor FROM placement_v2 WHERE student_id=? AND id=?').get(res.locals.studentId,id) as Row|undefined;
    if(row&&!canRead(res,row))throw new AppError(404,'Попытка не найдена.');
    return row;
  }
  function availableBank(mode:Mode){
    let bank=banks.get(mode);
    if(!bank){
      const row=db.prepare('SELECT payload FROM placement_banks WHERE bank_id=? AND version=?')
        .get(sources[mode].id,version) as {payload:string}|undefined;
      if(row){bank=parseBank(mode,row.payload);banks.set(mode,bank);}
    }
    return bank;
  }
  function bankFor(mode:Mode){
    const bank=availableBank(mode);
    if(!bank)throw new AppError(409,'Банк заданий пока не загружен.');
    return bank;
  }
  function view(a:Attempt){
    return {id:a.id,mode:a.mode,target:a.target,bankVersion:a.bankVersion,policyVersion:a.policyVersion,
      question:current(bankFor(a.mode),a),result:report(a)};
  }
  router.get('/',(_req,res)=>res.json({banks:modes.filter(mode=>availableBank(mode))}));
  router.post('/bank',(req,res)=>{
    if(actor(res)!=='owner')throw new AppError(403,'Банки загружает владелец сайта.');
    const input=z.object({mode:z.enum(modes),payload:z.string().min(1).max(500000)}).strict().parse(req.body);
    const bank=parseBank(input.mode,input.payload);
    db.prepare('INSERT OR IGNORE INTO placement_banks VALUES (?,?,?)').run(bank.id,bank.version,input.payload);
    banks.set(input.mode,bank);
    res.json({ok:true});
  });
  router.get('/history',(_req,res)=>{
    const rows=db.prepare('SELECT json,actor FROM placement_v2 WHERE student_id=? ORDER BY rowid DESC').all(res.locals.studentId) as Row[];
    const old=db.prepare('SELECT json,actor FROM placement_v1 WHERE student_id=? ORDER BY rowid DESC').all(res.locals.studentId) as Row[];
    res.json([
      ...rows.filter(row=>canRead(res,row)).map(row=>{
        const a=JSON.parse(row.json) as Attempt;
        return {id:a.id,mode:a.mode,target:a.target,finished:a.status==='completed',startedAt:a.startedAt,
          bankVersion:a.bankVersion,readOnly:row.actor!==actor(res)};
      }),
      ...old.filter(row=>canRead(res,row)).map(row=>{
        const a=JSON.parse(row.json) as LegacyAttempt;
        return {id:a.id,mode:'general',target:null,finished:a.finished,bankVersion:'v1',readOnly:true};
      }),
    ]);
  });
  router.post('/attempts',(req,res)=>{
    const {mode,target}=z.object({mode:z.enum(modes).default('general'),target:z.enum(levels).nullable().default(null)}).strict().parse(req.body);
    if((mode==='general')!==(target===null))throw new AppError(400,'Выберите уровень для отдельного теста.');
    const a:Attempt={...start(bankFor(mode),target),id:randomUUID(),startedAt:new Date().toISOString(),assignmentId:null};
    db.prepare('INSERT INTO placement_v2 VALUES (?,?,?,?)').run(a.id,res.locals.studentId,actor(res),JSON.stringify(a));
    res.status(201).json(view(a));
  });
  router.get('/attempts/:id',(req,res)=>{
    const id=z.uuid().parse(req.params.id),row=find(res,id);
    if(row){
      const a=JSON.parse(row.json) as Attempt;
      res.json({...view(a),readOnly:row.actor!==actor(res)});
      return;
    }
    const legacy=db.prepare('SELECT json,actor FROM placement_v1 WHERE student_id=? AND id=?').get(res.locals.studentId,id) as Row|undefined;
    if(!legacy||!canRead(res,legacy))throw new AppError(404,'Попытка не найдена.');
    res.json({...legacyView(JSON.parse(legacy.json) as LegacyAttempt),bankVersion:'v1',mode:'general',readOnly:legacy.actor!==actor(res)});
  });
  router.post('/attempts/:id/responses',(req,res)=>{
    const id=z.uuid().parse(req.params.id);
    const input=z.object({itemId:z.string().min(1).max(120),optionId:z.string().min(1).max(120),bankVersion:z.string().max(20)}).strict().parse(req.body);
    db.exec('BEGIN IMMEDIATE');
    let next:Attempt;
    try{
      const row=find(res,id);
      if(!row||row.actor!==actor(res))throw new AppError(404,'Попытка не найдена.');
      const a=JSON.parse(row.json) as Attempt;
      if(input.bankVersion!==a.bankVersion)throw new AppError(409,'Версия теста изменилась.');
      let state:State;
      try{state=submit(bankFor(a.mode),a,input.itemId,input.optionId);}
      catch{throw new AppError(409,'Ответ не соответствует текущему вопросу или уже сохранён.');}
      next={...a,...state};
      if(state!==a){
        if(next.status==='completed')next.completedAt=new Date().toISOString();
        db.prepare('UPDATE placement_v2 SET json=? WHERE id=? AND student_id=? AND actor=?')
          .run(JSON.stringify(next),id,res.locals.studentId,actor(res));
      }
      db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error;}
    res.json(view(next));
  });
  return router;
}
