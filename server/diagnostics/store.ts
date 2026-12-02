import {randomUUID} from 'node:crypto';
import type {DatabaseSync} from 'node:sqlite';
import {AppError} from '../ai.js';
import {itemSchema,type Item,publicItem,scoreClosed,skills} from './model.js';
import type {assessPronunciation,rateText,transcribe} from './providers.js';
import seed from './seed.json' with {type:'json'};

export type Audio={mime:string;data:string};
export type BankItem={item:Item;status:'draft'|'pilot'|'retired';audio?:Audio;turnAudio?:Record<number,Audio>};
export type Answer={slot:number;requestId:string;status:'answered'|'skipped'|'unknown'|'technical';text?:string;
  audio?:Audio;providerConsent?:boolean;score:number|null;
  ai?:Awaited<ReturnType<typeof rateText>>;transcript?:Awaited<ReturnType<typeof transcribe>>;
  pronunciation?:Awaited<ReturnType<typeof assessPronunciation>>;
  providerJob?:{at:number;attempts:number;state:'running'|'failed'|'complete'};
  reviews?:{at:string;criteria:Record<string,number|null>;reason:string}[]};
export type Form={modules:Item['skill'][];level:Item['target_level_hint'];topic?:string};
export type Attempt={id:string;form:Form;items:{id:string;version:number;turn?:number}[];state:'assigned'|'running'|'paused'|'finished';
  at:string;preview?:string;finishedAt?:string;answers:Answer[];replays:Record<number,number>;reviewRequested?:boolean};

export function canPreview(row:BankItem){
  if(row.item.type==='voice_dialogue'){
    const turns=row.item.scenario?.turns;
    return turns?.length===5&&turns.length<=row.item.scenario!.max_turns&&turns.every((turn,index)=>
      turn.state===['OPEN','GOAL','CONSTRAINT','OPTIONS','CONFIRM'][index]&&row.turnAudio?.[index]);
  }
  return row.item.stimulus?.kind!=='audio'||!!row.audio;
}

const starterItems=new Set(seed.items.map(item=>item.id));

export function availableForSelfTest(row:BankItem,ownerPreview=false){
  return row.status==='pilot'||(row.status==='draft'&&(ownerPreview||
    (row.item.version===1&&starterItems.has(row.item.id)))&&canPreview(row));
}

export class DiagnosticsStore{
  constructor(private db:DatabaseSync){
    db.exec(`CREATE TABLE IF NOT EXISTS ele_bank (
      id TEXT NOT NULL, version INTEGER NOT NULL, json TEXT NOT NULL, PRIMARY KEY(id, version));
      CREATE TABLE IF NOT EXISTS ele_attempts (
      id TEXT PRIMARY KEY, student_id TEXT NOT NULL REFERENCES students(id), json TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS ele_attempts_student ON ele_attempts(student_id);`);
    if(!db.prepare('SELECT 1 FROM ele_bank LIMIT 1').get()){
      const put=db.prepare('INSERT OR IGNORE INTO ele_bank VALUES (?,?,?)');
      this.transaction(()=>{
        for(const raw of seed.items){
          const item=itemSchema.parse(raw);
          put.run(item.id,item.version,JSON.stringify({item,status:'draft'} satisfies BankItem));
        }
      });
    }
  }
  private transaction<T>(work:()=>T):T{
    this.db.exec('BEGIN IMMEDIATE');
    try{const result=work();this.db.exec('COMMIT');return result;}
    catch(error){this.db.exec('ROLLBACK');throw error;}
  }
  bank():BankItem[]{return (this.db.prepare('SELECT json FROM ele_bank ORDER BY id,version DESC').all() as {json:string}[]).map(row=>JSON.parse(row.json));}
  itemStats(id:string,version:number){
    this.item(id,version);
    const rows=this.db.prepare(`SELECT a.student_id, a.json FROM ele_attempts a
      WHERE json_extract(a.json,'$.preview') IS NULL AND EXISTS (
        SELECT 1 FROM json_each(a.json,'$.items')
        WHERE json_extract(value,'$.id')=? AND json_extract(value,'$.version')=?
      ) ORDER BY a.rowid`).all(id,version) as {student_id:string;json:string}[];
    const seen=new Set<string>();
    const totals={opportunities:0,closedScored:0,closedAccepted:0,skipped:0,unknown:0,technical:0};
    for(const row of rows){
      const attempt:Attempt=JSON.parse(row.json);
      const answers=attempt.answers.filter(answer=>{
        const item=attempt.items[answer.slot];
        return item?.id===id&&item.version===version;
      });
      if(!answers.length||seen.has(row.student_id))continue;
      seen.add(row.student_id);totals.opportunities++;
      if(answers.some(answer=>answer.status==='technical'))totals.technical++;
      if(answers.some(answer=>answer.status==='unknown'))totals.unknown++;
      if(answers.some(answer=>answer.status==='skipped'))totals.skipped++;
      const score=answers.find(answer=>answer.score!==null)?.score;
      if(score!==undefined&&score!==null){totals.closedScored++;totals.closedAccepted+=score;}
    }
    return totals;
  }
  item(id:string,version:number):BankItem{
    const row=this.db.prepare('SELECT json FROM ele_bank WHERE id=? AND version=?').get(id,version) as {json:string}|undefined;
    if(!row)throw new AppError(404,'Задание не найдено.');
    return JSON.parse(row.json);
  }
  saveItems(items:Item[]){
    return this.transaction(()=>items.map(item=>{
      const latest=this.db.prepare('SELECT MAX(version) AS version FROM ele_bank WHERE id=?').get(item.id) as {version:number|null};
      item={...item,version:(latest.version??0)+1};
      const value:BankItem={item,status:'draft'};
      this.db.prepare('INSERT INTO ele_bank VALUES (?,?,?)').run(item.id,item.version,JSON.stringify(value));
      return value;
    }));
  }
  configureItem(id:string,version:number,change:{status?:'pilot'|'retired';audio?:Audio;turn?:number;reviewed?:boolean}){
    return this.transaction(()=>{
      const row=this.item(id,version);
      if(change.audio&&row.status!=='draft')throw new AppError(409,'Добавьте запись в новой версии черновика.');
      if(change.audio){
        if(change.turn!==undefined){
          if(!row.item.scenario?.turns?.[change.turn])throw new AppError(400,'Такой ход диалога не настроен.');
          (row.turnAudio??={})[change.turn]=change.audio;
        }else row.audio=change.audio;
      }
      if(change.status==='pilot'){
        if(row.status!=='draft'||!change.reviewed)throw new AppError(409,'Сначала проверьте черновик.');
        if(row.item.type==='voice_dialogue'){
          const allowed=['OPEN','GOAL','CONSTRAINT','OPTIONS','CONFIRM'];
          const turns=row.item.scenario?.turns;
          if(!turns||turns.length!==allowed.length||turns.length>row.item.scenario!.max_turns||
            turns.some((turn,index)=>turn.state!==allowed[index]||!row.turnAudio?.[index])){
            throw new AppError(400,'Добавьте пять утверждённых ходов диалога и запись для каждого.');
          }
        }
        if(row.item.stimulus?.kind==='audio'&&!row.audio)throw new AppError(400,'Добавьте и проверьте запись задания.');
        if(['written_response','recorded_monologue','read_aloud','voice_dialogue'].includes(row.item.type)&&
          (!row.item.rubric?.anchors||row.item.rubric.requires_local_anchors)){
          throw new AppError(400,'Добавьте проверенные критерии и локальные примеры для рубрики.');
        }
      }
      if(change.status==='retired'&&row.status!=='pilot')throw new AppError(409,'В архив можно перенести только пилотную версию.');
      if(change.status)row.status=change.status;
      this.db.prepare('UPDATE ele_bank SET json=? WHERE id=? AND version=?').run(JSON.stringify(row),id,version);
      return row;
    });
  }
  history(student:string):Attempt[]{
    return (this.db.prepare('SELECT json FROM ele_attempts WHERE student_id=? ORDER BY rowid DESC').all(student) as {json:string}[])
      .map(row=>JSON.parse(row.json));
  }
  attempt(student:string,id:string):Attempt{
    const row=this.db.prepare('SELECT json FROM ele_attempts WHERE student_id=? AND id=?').get(student,id) as {json:string}|undefined;
    if(!row)throw new AppError(404,'Попытка не найдена.');
    return JSON.parse(row.json);
  }
  create(student:string,form:Form,assigned:boolean,preview?:string){
    return this.transaction(()=>{
      if(form.modules.includes('REA'))throw new AppError(409,'Откройте отдельный тест «Чтение A1–C2».');
      const history=this.history(student).filter(attempt=>attempt.preview===preview);
      if(history.filter(a=>a.state!=='finished').length>=10)throw new AppError(409,'Завершите или удалите одну из открытых попыток.');
      const seen=new Set(history.flatMap(a=>a.answers.map(answer=>a.items[answer.slot]?.id)));
      const latest=new Set<string>();
      const candidates=this.bank().filter(row=>(assigned?row.status==='pilot':availableForSelfTest(row,preview==='owner'))&&row.item.target_level_hint===form.level&&
        (!form.topic||row.item.topic_ids.includes(form.topic))).filter(row=>{
        if(latest.has(row.item.id))return false;
        latest.add(row.item.id);return true;
      });
      if(form.modules.some(skill=>!candidates.some(row=>row.item.skill===skill))){
        throw new AppError(409,'Для одного из выбранных навыков пока нет доступных заданий.');
      }
      const items=form.modules.flatMap(skill=>{
        const pool=candidates.filter(row=>row.item.skill===skill).sort((a,b)=>Number(seen.has(a.item.id))-Number(seen.has(b.item.id)));
        const groups=new Set<string>();
        return pool.filter(({item})=>{
          const key=item.dependence_group_id??item.id;
          if(groups.has(key))return false;
          groups.add(key);return true;
        }).slice(0,12).flatMap(({item})=>item.type==='voice_dialogue'
          ?item.scenario!.turns!.map((_,turn)=>({id:item.id,version:item.version,turn}))
          :[{id:item.id,version:item.version}]);
      });
      if(!items.length)throw new AppError(409,'Для этой подборки пока нет проверенных заданий.');
      const value:Attempt={id:randomUUID(),form,items,preview,state:assigned?'assigned':'running',at:new Date().toISOString(),answers:[],replays:{}};
      this.db.prepare('INSERT INTO ele_attempts VALUES (?,?,?)').run(value.id,student,JSON.stringify(value));
      return value;
    });
  }
  update<T>(student:string,id:string,work:(attempt:Attempt)=>T){
    return this.transaction(()=>{
      const value=this.attempt(student,id);
      const result=work(value);
      this.db.prepare('UPDATE ele_attempts SET json=? WHERE student_id=? AND id=?').run(JSON.stringify(value),student,id);
      return result;
    });
  }
  delete(student:string,id:string){this.db.prepare('DELETE FROM ele_attempts WHERE student_id=? AND id=?').run(student,id);}
  current(attempt:Attempt){
    const slot=attempt.answers.length;
    const ref=attempt.items[slot];
    if(!ref)return null;
    const entry=this.item(ref.id,ref.version);
    const turn=ref.turn===undefined?undefined:entry.item.scenario?.turns?.[ref.turn];
    return {slot,entry,turn,audio:ref.turn===undefined?entry.audio:entry.turnAudio?.[ref.turn]};
  }
  present(attempt:Attempt){
    const current=this.current(attempt);
    return attempt.state==='running'&&current?{
      ...publicItem(current.entry.item),
      ...current.turn?{hasAudio:true,replayLimit:2}: {},
      slot:current.slot,replayed:attempt.replays[current.slot]??0,
      repeated:this.historyItemWasSeen(attempt,current.entry.item.id),
    }:null;
  }
  private historyItemWasSeen(attempt:Attempt,id:string){
    const rows=this.db.prepare(`SELECT a.json FROM ele_attempts a JOIN ele_attempts b ON b.student_id=a.student_id
      WHERE b.id=? AND a.id<>? AND a.rowid<b.rowid
      AND json_extract(a.json,'$.preview') IS json_extract(b.json,'$.preview')`).all(attempt.id,attempt.id) as {json:string}[];
    return rows.some(row=>{const previous:Attempt=JSON.parse(row.json);return previous.answers.some(answer=>previous.items[answer.slot]?.id===id);});
  }
  answer(student:string,id:string,answer:Omit<Answer,'score'>){
    return this.update(student,id,attempt=>{
      const duplicate=attempt.answers.find(previous=>previous.requestId===answer.requestId);
      if(duplicate)return;
      const current=this.current(attempt);
      if(attempt.state!=='running'||!current||current.slot!==answer.slot)throw new AppError(409,'Задание уже изменилось. Обновите попытку.');
      const {item}=current.entry;
      const recorded=['recorded_monologue','read_aloud','voice_dialogue'].includes(item.type);
      if(answer.status==='answered'&&(
        (recorded&&!answer.audio)||(!recorded&&(!answer.text||answer.audio))||
        (item.type==='single_choice'&&!item.options?.some(option=>option.id===answer.text))||
        ((item.stimulus?.kind==='audio'||current.turn)&&!attempt.replays[answer.slot])
      ))throw new AppError(400,'Ответ не соответствует заданию.');
      if(answer.status!=='answered'&&(answer.text||answer.audio))throw new AppError(400,'Для этого статуса не нужен ответ.');
      const score=answer.status==='answered'?scoreClosed(item,answer.text??''):null;
      attempt.answers.push({...answer,score});
      if(!this.current(attempt))this.finish(attempt);
    });
  }
  finish(attempt:Attempt){
    attempt.state='finished';
    attempt.finishedAt??=new Date().toISOString();
  }
  summary(attempt:Attempt){
    return {id:attempt.id,state:attempt.state,at:attempt.at,finishedAt:attempt.finishedAt,form:attempt.form,
      answered:attempt.answers.length,total:attempt.items.length,preview:!!attempt.preview,reviewRequested:attempt.reviewRequested};
  }
  report(attempt:Attempt,teacher:boolean){
    if(attempt.state!=='finished')throw new AppError(409,'Отчёт будет доступен после завершения.');
    const evidence=attempt.answers.map(answer=>{
      const ref=attempt.items[answer.slot],{item}=this.item(ref.id,ref.version);
      return {slot:answer.slot,skill:item.skill,channel:item.channel,topicIds:item.topic_ids,criteria:item.primary_micro_ids,
        group:item.dependence_group_id??item.id,repeated:this.historyItemWasSeen(attempt,item.id),
        prompt:ref.turn===undefined?item.prompt_es:item.scenario?.turns?.[ref.turn]?.prompt_es,status:answer.status,text:answer.text,score:answer.score,hasRecording:!!answer.audio,
        reviews:answer.reviews,ai:answer.ai,transcript:answer.transcript,pronunciation:answer.pronunciation,recordedFormat:answer.audio?.mime,readAloud:item.type==='read_aloud',providerJob:answer.providerJob,
        providerAvailable:!!answer.providerConsent&&(item.type==='semantic_short'||item.type==='written_response'||!!answer.audio),reviewCriteria:teacher?(item.rubric?.criterion_ids??(item.type==='semantic_short'?item.primary_micro_ids:[])):undefined,
        anchors:teacher?item.rubric?.anchors:undefined};
    });
    const results=skills.map(skill=>{
      const rows=evidence.filter(row=>row.skill===skill);
      const observed=new Set(rows.filter(row=>!row.repeated&&(row.score!==null||
        Object.values(row.reviews?.at(-1)?.criteria??{}).some(value=>value!==null))).map(row=>row.group)).size;
      return {skill,observed,status:!attempt.form.modules.includes(skill)?'not_tested':observed>=3?'provisional':
        rows.some(row=>row.status==='answered'&&row.score===null&&!row.reviews?.length)?'needs_review':'insufficient'};
    });
    const topics=[...new Set(evidence.flatMap(row=>row.topicIds))].map(id=>{
      const channels=['recognition','elicited','spontaneous'] as const;
      return {id,channels:channels.map(channel=>{
        const observations=evidence.filter(row=>row.topicIds.includes(id)&&row.channel===channel&&!row.repeated&&row.score!==null);
        const distinct=new Map(observations.map(row=>[row.group,row.score]));
        const scores=[...distinct.values()];
        return {channel,count:scores.length,status:scores.length===0?'not_assessed':scores.length<2?'insufficient':
          scores.every(score=>score===1)?'success':scores.every(score=>score===0)?'difficulty':'mixed'};
      })};
    });
    return {...this.summary(attempt),measurementStatus:'uncalibrated',results,evidence,topics};
  }
}
