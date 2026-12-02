import {z} from 'zod';
import taxonomy from './taxonomy.json' with {type:'json'};

export const skills=['MON','DIA','REA','WRI','LIS','GRM','PHO','LEX'] as const;
export const levels=['A1','A2','B1','B2','C1','C2'] as const;
export const types=['single_choice','controlled_text','semantic_short','written_response','recorded_monologue','read_aloud','voice_dialogue'] as const;
const text=z.string().trim().min(1).max(24000);
const id=z.string().min(1).max(120);
export const itemSchema=z.object({
  id, version:z.number().int().positive(), skill:z.enum(skills), type:z.enum(types),
  target_level_hint:z.enum(levels), prompt_es:text, source:text, channel:z.enum(['recognition','elicited','spontaneous']),
  primary_micro_ids:z.array(id).min(1), topic_ids:z.array(id), dependence_group_id:id.optional(),
  stimulus:z.object({kind:z.enum(['text','audio']),text:text.optional(),private_script_es:text.optional(),
    replay_limit:z.number().int().positive().max(5).optional()}).optional(),
  options:z.array(z.object({id,label:text})).max(12).optional(),
  answer_key:z.object({accepted:z.array(text).optional(),semantic_propositions:z.array(text).optional()}).optional(),
  rubric:z.object({criterion_ids:z.array(id).min(1),task_anchor_3_es:text.optional(),requires_local_anchors:z.boolean().optional(),anchors:z.record(id,z.tuple([text,text,text,text])).optional()}).optional(),
  scenario:z.object({role_es:text,obstacle_es:text,options_es:text,goal_es:text,max_turns:z.number().int().min(1).max(12),
    turns:z.array(z.object({state:z.enum(['OPEN','GOAL','CONSTRAINT','OPTIONS','CONFIRM']),prompt_es:text})).max(8).optional()}).optional(),
}).superRefine((item,ctx)=>{
  const skill=taxonomy.competencies.find(x=>x.id===item.skill)!;
  const known=new Set(skill.microcompetencies.map(x=>x.id));
  const valid=item.primary_micro_ids.every(x=>known.has(x))&&item.topic_ids.every(x=>taxonomy.topics.some(t=>t.id===x))&&
    (item.rubric?.criterion_ids.every(x=>known.has(x))??true);
  if(!valid)ctx.addIssue({code:'custom',message:'Неизвестный навык, критерий или тема.'});
  if(item.type==='single_choice'&&(!item.options||item.options.length<2||new Set(item.options.map(o=>o.id)).size!==item.options.length||
    !item.answer_key?.accepted?.length||item.answer_key.accepted.some(key=>!item.options?.some(o=>o.id===key)))){
    ctx.addIssue({code:'custom',message:'Проверьте варианты и ключ.'});
  }
  if(item.rubric?.anchors&&(!item.rubric.criterion_ids.every(id=>Object.hasOwn(item.rubric!.anchors!,id))||
    Object.keys(item.rubric.anchors).length!==new Set(item.rubric.criterion_ids).size)){
    ctx.addIssue({code:'custom',message:'Для каждого критерия нужны четыре примера, от балла 0 до 3.'});
  }
  if(item.type==='controlled_text'&&!item.answer_key?.accepted?.length)ctx.addIssue({code:'custom',message:'Добавьте допустимые ответы.'});
  if(item.type==='semantic_short'&&!item.answer_key?.semantic_propositions?.length)ctx.addIssue({code:'custom',message:'Добавьте смысловые критерии.'});
});
export type Item=z.infer<typeof itemSchema>;
export const normalize=(text:string)=>text.normalize('NFC').trim().toLocaleLowerCase('es').replace(/\s+/g,' ');
export function scoreClosed(item:Item,answer:string){
  if(item.type==='single_choice')return Number(item.answer_key!.accepted!.includes(answer));
  if(item.type==='controlled_text')return Number(item.answer_key!.accepted!.some(key=>normalize(key)===normalize(answer)));
  return null;
}
export function publicItem(item:Item){
  return {
    id:item.id,version:item.version,skill:item.skill,type:item.type,prompt:item.prompt_es,
    text:item.stimulus?.kind==='text'?item.stimulus.text:undefined,
    options:item.options,hasAudio:item.stimulus?.kind==='audio',
    replayLimit:item.stimulus?.kind==='audio'?item.stimulus.replay_limit??2:undefined,
  };
}
