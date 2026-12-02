import {createHash,randomUUID} from 'node:crypto';
import type {DatabaseSync} from 'node:sqlite';
import {AppError} from '../ai.js';
import {itemSchema,levels} from './model.js';
import inventory from './rea-forms.json' with {type:'json'};

export type Level=typeof levels[number];
export type Variant='A'|'B';
export type Plan={mode:'fixed'|'routing';levels:Level[];variant:Variant};
type Group={title_es:string;genre:string;stimulus:{kind:'text';text:string}};
type RawBank={version:string;groups:Record<string,Group>;items:RawItem[]};
type RawItem={id:string;status:string;difficulty_status:string;dependence_group_id:string;form_id:string;target_level_hint:string;
  options:{id:string;label:string}[];answer_key:{accepted:string[]}};
const version=inventory.version;
const bankDigest='ec819d9edadf2f4526d53674a843f3fd63ae2538a81f2bad1f313dfecf3be002';
const forms:Record<string,string[]>=inventory.forms;
function unpack(payload:string){
  if(createHash('sha256').update(payload).digest('hex')!==bankDigest){
    throw new AppError(400,'Выберите исходный файл банка REA v0.2 без изменений.');
  }
  const bank=JSON.parse(payload) as RawBank;
  const {groups}=bank;
  const items=bank.items.map(raw=>{
    const group=groups[raw.dependence_group_id];
    if(raw.status!=='review'||raw.difficulty_status!=='uncalibrated'||!group||
      !forms[raw.form_id]?.includes(raw.dependence_group_id)||!raw.form_id.startsWith(raw.target_level_hint+'-')||
      raw.options.length!==3||new Set(raw.options.map(o=>o.id)).size!==3||raw.answer_key.accepted.length!==1||
      !raw.options.some(option=>option.id===raw.answer_key.accepted[0]))throw Error('Invalid REA bank item '+raw.id);
    return {...itemSchema.parse({...raw,stimulus:group.stimulus}),group:raw.dependence_group_id,form:raw.form_id};
  });
  const byId=new Map(items.map(item=>[item.id,item]));
  if(bank.version!==inventory.version||Object.keys(groups).length!==36||byId.size!==180||
    Object.values(forms).flat().length!==36||new Set(Object.values(forms).flat()).size!==36||
    levels.some(level=>['A','B'].some(variant=>forms[level+'-'+variant]?.length!==3||
      !forms[level+'-'+variant].every(group=>items.filter(item=>item.group===group&&item.form===level+'-'+variant).length===5)))){
    throw Error('Invalid REA inventory');
  }
  return {groups,byId,formItems:(form:string)=>Object.hasOwn(forms,form)?forms[form].flatMap(group=>items.filter(item=>item.group===group)):[]};
}
type ReadingBank=ReturnType<typeof unpack>;
export const formCatalog=()=>Object.entries(forms).map(([id,groups])=>({id,texts:groups.length,questions:groups.length*5}));
function previewForm(bank:ReadingBank,id:string){
  const list=bank.formItems(id);
  if(!list.length)throw new AppError(404,'Форма не найдена.');
  return forms[id].map(group=>({...bank.groups[group],questions:list.filter(item=>item.group===group).map(item=>({
    prompt:item.prompt_es,options:item.options,accepted:item.answer_key?.accepted,micro:item.primary_micro_ids,
  }))}));
}
export type ResponseStatus='submitted'|'dont_know'|'skip'|'technical_invalid';
type Answer={id:string;version:number;requestId:string;option?:string;status:Exclude<ResponseStatus,'technical_invalid'>;score:number|null};
type Block={level:Level;form:string;presented:number;refs:{id:string;version:number}[];answers:Answer[]};
type Assessment={level:Level;reason:string;author:string;at:string};
type Attempt={id:string;bankVersion:string;plan:Plan;blocks:Block[];state:'running'|'paused'|'finished'|'incomplete';at:string;
  preview?:string;repeatOf?:string;reason?:string;assessment?:Assessment};
function makeBlock(bank:ReadingBank,level:Level,variant:Variant):Block{
  const form=level+'-'+variant;
  return {level,form,presented:1,refs:bank.formItems(form).map(({id,version})=>({id,version})),answers:[]};
}
function question(bank:ReadingBank,ref:Block['refs'][number]){
  const item=bank.byId.get(ref.id);
  if(!item||item.version!==ref.version)throw Error('Missing archived REA version');
  return item;
}

export function nextBlock(plan:Plan,visited:Level[],correct:number,answered:number):Level|string{
  if(answered!==15)return 'insufficient_evidence_skipped';
  if(plan.mode==='fixed')return plan.levels[visited.length]??'fixed_plan_complete';
  if(visited.length>=4)return 'budget_reached';
  const index=levels.indexOf(visited.at(-1)!);
  const step=correct>=12?1:correct<=6?-1:visited.length===1&&index>0?-1:0;
  if(!step)return 'mixed_evidence_teacher_review';
  const target=levels[index+step];
  if(!target)return 'scale_boundary_teacher_review';
  return visited.includes(target)?'neighbor_boundary_teacher_review':target;
}
const isLevel=(value:string):value is Level=>(levels as readonly string[]).includes(value);
const active=(a:Attempt)=>a.blocks.at(-1)!;
export function readingSummary(a:Attempt){
  return {id:a.id,at:a.at,state:a.state,bankVersion:a.bankVersion,plan:a.plan,preview:!!a.preview,repeatOf:a.repeatOf,
    level:active(a).level,block:a.blocks.length,answered:active(a).answers.length,total:active(a).refs.length};
}
function readingView(bank:ReadingBank,a:Attempt){
  const block=active(a);
  const item=a.state==='running'?question(bank,block.refs[block.answers.length]):undefined;
  return {...readingSummary(a),current:item?{id:item.id,prompt:item.prompt_es,options:item.options,
    title:bank.groups[item.group].title_es,text:bank.groups[item.group].stimulus.text,group:item.group}:null};
}
function readingReport(bank:ReadingBank,a:Attempt,teacher:boolean){
  if(a.state!=='finished'&&a.state!=='incomplete')throw new AppError(409,'Отчёт будет доступен после завершения.');
  const micros=new Map<string,{level:Level;micro:string;answered:number;correct:number;groups:Set<string>}>();
  const responses=a.blocks.flatMap(block=>block.answers.map(answer=>{
    const item=question(bank,answer);
    if(answer.score!==null)for(const micro of item.primary_micro_ids){
      const key=block.level+':'+micro;
      const row=micros.get(key)??{level:block.level,micro,answered:0,correct:0,groups:new Set()};
      row.answered++;row.correct+=answer.score;row.groups.add(item.group);micros.set(key,row);
    }
    return {level:block.level,form:block.form,prompt:item.prompt_es,status:answer.status,
      answer:item.options?.find(option=>option.id===answer.option)?.label,score:answer.score};
  }));
  return {...readingSummary(a),status:a.state==='incomplete'?'incomplete':'provisional_pilot',cefr_level:null,
    reason:a.reason,assessment:a.assessment,comparison_eligible:false,
    blocks:a.blocks.map(b=>({level:b.level,form:b.form,presented:b.presented,planned:b.refs.length,
      answered:b.answers.filter(r=>r.score!==null).length,correct:b.answers.reduce((sum,r)=>sum+(r.score??0),0)})),
    micros:[...micros.values()].map(({groups,...row})=>({...row,independentGroups:groups.size})),
    responses:teacher?responses:undefined};
}

export class ReadingPilot{
  private bank?:ReadingBank;
  constructor(private db:DatabaseSync){
    db.exec('CREATE TABLE IF NOT EXISTS rea_bank (version TEXT PRIMARY KEY, payload TEXT NOT NULL);');
    const stored=db.prepare('SELECT payload FROM rea_bank WHERE version=?').get(version) as {payload:string}|undefined;
    if(stored)this.bank=unpack(stored.payload);
    db.exec(`CREATE TABLE IF NOT EXISTS rea_forms (version TEXT, id TEXT, author TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY(version,id));
      CREATE TABLE IF NOT EXISTS rea_access (student_id TEXT PRIMARY KEY REFERENCES students(id));
      CREATE TABLE IF NOT EXISTS rea_attempts (id TEXT PRIMARY KEY,student_id TEXT NOT NULL REFERENCES students(id),json TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS rea_attempts_student ON rea_attempts(student_id);`);
  }
  get ready(){return !!this.bank;}
  install(payload:string){
    const bank=unpack(payload);
    this.db.prepare('INSERT OR IGNORE INTO rea_bank VALUES (?,?)').run(version,payload);
    this.bank=bank;
  }
  private requireBank(){
    if(!this.bank)throw new AppError(409,'Банк чтения ещё не загружен.');
    return this.bank;
  }
  formItems(id:string){return this.requireBank().formItems(id);}
  previewForm(id:string){return previewForm(this.requireBank(),id);}
  view(a:Attempt){return readingView(this.requireBank(),a);}
  report(a:Attempt,teacher:boolean){return readingReport(this.requireBank(),a,teacher);}
  private atomic<T>(work:()=>T){
    this.db.exec('BEGIN IMMEDIATE');
    try{const result=work();this.db.exec('COMMIT');return result;}
    catch(error){this.db.exec('ROLLBACK');throw error;}
  }
  approved(id:string){
    return !!this.db.prepare('SELECT 1 FROM rea_forms WHERE version=? AND id=?').get(version,id);
  }
  approve(id:string,author:string){
    this.previewForm(id);
    this.db.prepare('INSERT OR IGNORE INTO rea_forms VALUES (?,?,?,?)').run(version,id,author,new Date().toISOString());
  }
  allowed(student:string){return !!this.db.prepare('SELECT 1 FROM rea_access WHERE student_id=?').get(student);}
  allow(student:string,enabled:boolean){
    if(enabled)this.db.prepare('INSERT OR IGNORE INTO rea_access VALUES (?)').run(student);
    else this.db.prepare('DELETE FROM rea_access WHERE student_id=?').run(student);
  }
  history(student:string,preview?:string){
    const rows=this.db.prepare('SELECT json FROM rea_attempts WHERE student_id=? ORDER BY rowid DESC').all(student) as {json:string}[];
    return rows.map(row=>JSON.parse(row.json) as Attempt).filter(a=>!a.preview||a.preview===preview);
  }
  attempt(student:string,id:string,preview?:string){
    const row=this.db.prepare('SELECT json FROM rea_attempts WHERE student_id=? AND id=?').get(student,id) as {json:string}|undefined;
    const a=row&&JSON.parse(row.json) as Attempt;
    if(!a||(a.preview&&a.preview!==preview))throw new AppError(404,'Попытка не найдена.');
    return a;
  }
  private ensureApproved(level:Level,variant:Variant){
    if(!this.approved(level+'-'+variant))throw new AppError(409,`Форма ${level}-${variant} ещё не утверждена полностью.`);
  }
  create(student:string,plan:Plan,preview?:string,repeatOf?:string){
    const bank=this.requireBank();
    return this.atomic(()=>{
      if(!preview&&!this.allowed(student))throw new AppError(403,'Преподаватель ещё не открыл закрытый пилот для этого кабинета.');
      if(repeatOf){
        const previous=this.attempt(student,repeatOf,preview);
        if(previous.preview!==preview||previous.plan.mode!=='fixed'||previous.state!=='finished'||previous.reason!=='fixed_plan_complete')
          throw new AppError(409,'Повтор A/B доступен после полного теста с фиксированными уровнями.');
        plan={...previous.plan,variant:previous.plan.variant==='A'?'B':'A'};
      }
      if(new Set(plan.levels).size!==plan.levels.length||!plan.levels.length||(plan.mode==='routing'&&plan.levels.length!==1))
        throw new AppError(400,'Выберите допустимые уровни теста.');
      for(const level of plan.levels)this.ensureApproved(level,plan.variant);
      const value:Attempt={id:randomUUID(),bankVersion:version,plan,blocks:[makeBlock(bank,plan.levels[0],plan.variant)],
        state:'running',at:new Date().toISOString(),preview,repeatOf};
      this.db.prepare('INSERT INTO rea_attempts VALUES (?,?,?)').run(value.id,student,JSON.stringify(value));
      return value;
    });
  }
  update(student:string,id:string,preview:string|undefined,work:(a:Attempt)=>void){
    return this.atomic(()=>{
      const a=this.attempt(student,id,preview);
      work(a);
      this.db.prepare('UPDATE rea_attempts SET json=? WHERE id=? AND student_id=?').run(JSON.stringify(a),id,student);
      return a;
    });
  }
  answer(a:Attempt,input:{itemId:string;option?:string;status:ResponseStatus;requestId:string}){
    if(a.blocks.some(b=>b.answers.some(r=>r.requestId===input.requestId)))return;
    if(a.state!=='running')throw new AppError(409,'Попытка приостановлена или завершена.');
    const bank=this.requireBank();
    const block=active(a),item=question(bank,block.refs[block.answers.length]);
    if(item.id!==input.itemId)throw new AppError(409,'Вопрос уже изменился. Обновите попытку.');
    const {status,option,requestId}=input;
    if(status==='submitted'?!item.options?.some(o=>o.id===option):option!==undefined)throw new AppError(400,'Ответ не соответствует вопросу.');
    if(status==='technical_invalid')return;
    const score=status==='skip'?null:status==='dont_know'?0:Number(item.answer_key?.accepted?.includes(option!));
    block.answers.push({id:item.id,version:item.version,option,status,score,requestId});
    if(block.answers.length<block.refs.length){block.presented=block.answers.length+1;return;}
    const scored=block.answers.filter(r=>r.score!==null);
    const next=nextBlock(a.plan,a.blocks.map(b=>b.level),scored.reduce((sum,r)=>sum+(r.score??0),0),scored.length);
    if(isLevel(next)&&this.approved(next+'-'+a.plan.variant))a.blocks.push(makeBlock(bank,next,a.plan.variant));
    else{
      a.reason=isLevel(next)?'next_form_unapproved':next;
      a.state=isLevel(next)||scored.length<15?'incomplete':'finished';
    }
  }
}
