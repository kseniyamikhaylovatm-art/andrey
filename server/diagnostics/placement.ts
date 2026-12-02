import {randomUUID} from 'node:crypto';
import type {DatabaseSync} from 'node:sqlite';
import {Router,type Response} from 'express';
import {z} from 'zod';
import {AppError} from '../ai.js';
import type {Principal} from '../access.js';
import {levels} from './model.js';
import {placementBank} from './placement-bank.js';

type Block={levelIndex:number;answers:(number|null)[]};
type Attempt={id:string;blocks:Block[];finished:boolean};
const pass=6;

function result(attempt:Attempt){
  if(attempt.finished){
    const blocks=attempt.blocks.map(({levelIndex,answers})=>{
      const level=levels[levelIndex],questions=placementBank[level];
      const correct=answers.filter((answer,index)=>answer===questions[index].correct).length;
      return {level,correct,total:questions.length,passed:correct>=pass};
    });
    return {id:attempt.id,result:{level:blocks.filter(block=>block.passed).at(-1)?.level??null,blocks}};
  }
  const block=attempt.blocks.at(-1)!;
  const level=levels[block.levelIndex],questions=placementBank[level],index=block.answers.length;
  const {prompt,options}=questions[index];
  return {id:attempt.id,question:{level,index,total:questions.length,prompt,options}};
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
  function load(res:Response,id:string){
    const row=db.prepare('SELECT json FROM placement_v1 WHERE student_id=? AND actor=? AND id=?')
      .get(res.locals.studentId,actor(res),id) as {json:string}|undefined;
    if(!row)throw new AppError(404,'Попытка не найдена.');
    return JSON.parse(row.json) as Attempt;
  }
  router.post('/attempts',(_req,res)=>{
    const attempt:Attempt={id:randomUUID(),blocks:[{levelIndex:0,answers:[]}],finished:false};
    db.prepare('INSERT INTO placement_v1 VALUES (?,?,?,?)').run(attempt.id,res.locals.studentId,actor(res),JSON.stringify(attempt));
    res.status(201).json(result(attempt));
  });
  router.get('/attempts/:id',(req,res)=>res.json(result(load(res,z.uuid().parse(req.params.id)))));
  router.post('/attempts/:id/answer',(req,res)=>{
    const input=z.object({level:z.enum(levels),index:z.number().int().min(0),option:z.number().int().min(0).max(2).nullable()}).strict().parse(req.body);
    const attempt=load(res,z.uuid().parse(req.params.id));
    const block=attempt.blocks.at(-1)!;
    if(attempt.finished||input.level!==levels[block.levelIndex]||input.index!==block.answers.length){
      res.json(result(attempt));
      return;
    }
    block.answers.push(input.option);
    const questions=placementBank[input.level];
    if(block.answers.length===questions.length){
      const correct=block.answers.filter((answer,index)=>answer===questions[index].correct).length;
      if(correct>=pass&&block.levelIndex+1<levels.length)attempt.blocks.push({levelIndex:block.levelIndex+1,answers:[]});
      else attempt.finished=true;
    }
    db.prepare('UPDATE placement_v1 SET json=? WHERE id=? AND student_id=? AND actor=?')
      .run(JSON.stringify(attempt),attempt.id,res.locals.studentId,actor(res));
    res.json(result(attempt));
  });
  return router;
}
