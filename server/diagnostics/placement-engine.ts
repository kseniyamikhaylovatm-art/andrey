import {levels} from './model.js';

export const domains=['G','L','P','R'] as const;
export type Level=typeof levels[number];
export type Domain=typeof domains[number];
export type Mode='general'|'level';
export type Decision='pass'|'borderline'|'stop';
type Option={id:string;text:string};
type Stimulus={id:string;level:Level;genre:string;text:string};
type Item={id:string;level:Level;domain:Domain;prompt:string;options:Option[];correct_option_id:string;correct_text:string;stimulus_id:string|null};
export type Bank={id:string;version:string;mode:Mode;levels:Level[];items:Item[];stimuli:Stimulus[];forms:{id:string;level:Level;item_ids:string[]}[]};
const blueprint:Record<Domain,number>={G:12,L:6,P:2,R:4};
export const policyVersion='pilot-2';
export const blockSize=24;
export type Block={level:Level;correct:number;total:number;decision:Decision;scores:Record<Domain,{correct:number;total:number}>};
export type State={bankId:string;bankVersion:string;policyVersion:string;mode:Mode;target:Level|null;levelIndex:number;index:number;
  status:'in_progress'|'completed';answers:Record<string,string>;blocks:Block[]};
const byLevel=(bank:Bank,level:Level)=>bank.items.filter(item=>item.level===level);
export function validateBank(bank:Bank){
  if(bank.levels.join(',')!==levels.join(',')||bank.items.length!==144||bank.stimuli.length!==12||bank.forms.length!==6||
    new Set(bank.items.map(item=>item.id)).size!==144||new Set(bank.stimuli.map(s=>s.id)).size!==12)throw Error('Invalid placement inventory');
  for(const item of bank.items){
    if(!item.prompt.trim()||item.options.length!==4||new Set(item.options.map(o=>o.id)).size!==4||
      new Set(item.options.map(o=>o.text)).size!==4||!item.options.some(o=>o.id===item.correct_option_id&&o.text===item.correct_text)||
      (item.domain==='R'?!bank.stimuli.some(s=>s.id===item.stimulus_id&&s.level===item.level):item.stimulus_id!==null))throw Error('Invalid item '+item.id);
  }
  for(const level of levels){
    const block=byLevel(bank,level),forms=bank.forms.filter(f=>f.level===level);
    const reading=block.filter(i=>i.domain==='R');
    const textIds=new Set(reading.map(i=>i.stimulus_id));
    if(block.length!==blockSize||forms.length!==1||forms[0].item_ids.join(',')!==block.map(i=>i.id).join(',')||
      domains.some(d=>block.filter(i=>i.domain===d).length!==blueprint[d])||
      textIds.size!==2||[...textIds].some(id=>{
        const indexes=block.flatMap((item,i)=>item.stimulus_id===id?[i]:[]);
        return indexes.length!==2||indexes[1]!==indexes[0]+1;
      })||Array.from({length:4},(_,i)=>block.filter(item=>item.options[i].id===item.correct_option_id).length).some(n=>n!==6)){
      throw Error('Invalid block '+level);
    }
  }
  return bank;
}
export function start(bank:Bank,target:Level|null):State{
  if(bank.mode==='general'?target!==null:target===null||!levels.includes(target))throw Error('Invalid target');
  return {bankId:bank.id,bankVersion:bank.version,policyVersion,mode:bank.mode,target,levelIndex:target?levels.indexOf(target):0,
    index:0,status:'in_progress',answers:{},blocks:[]};
}
function verifyVersion(bank:Bank,state:State){
  if(bank.id!==state.bankId||bank.version!==state.bankVersion||bank.mode!==state.mode||state.policyVersion!==policyVersion)
    throw Error('Version mismatch');
}
export function current(bank:Bank,state:State){
  verifyVersion(bank,state);
  if(state.status!=='in_progress')return null;
  const item=byLevel(bank,levels[state.levelIndex])[state.index];
  return {id:item.id,level:item.level,index:state.index,total:blockSize,prompt:item.prompt,options:item.options,
    stimulus:item.stimulus_id?bank.stimuli.find(s=>s.id===item.stimulus_id):undefined};
}
function scoreBlock(bank:Bank,state:State):Block{
  const level=levels[state.levelIndex],items=byLevel(bank,level);
  if(items.some(item=>!Object.hasOwn(state.answers,item.id)))throw Error('Incomplete block');
  const scores=Object.fromEntries(domains.map(domain=>{
    const group=items.filter(item=>item.domain===domain);
    return [domain,{total:group.length,correct:group.filter(item=>state.answers[item.id]===item.correct_option_id).length}];
  })) as Block['scores'];
  const correct=domains.reduce((sum,d)=>sum+scores[d].correct,0);
  return {level,correct,total:blockSize,scores,
    decision:correct>=18&&domains.every(d=>scores[d].correct*2>=scores[d].total)?'pass':correct>=15?'borderline':'stop'};
}
export function submit(bank:Bank,state:State,itemId:string,optionId:string):State{
  verifyVersion(bank,state);
  if(Object.hasOwn(state.answers,itemId)){
    if(state.answers[itemId]===optionId)return state;
    throw Error('Answer already submitted');
  }
  const item=current(bank,state);
  if(item?.id!==itemId)throw Error('Wrong item or closed attempt');
  if(optionId!=='unknown'&&!item.options.some(o=>o.id===optionId))throw Error('Invalid option');
  const next={...state,answers:{...state.answers,[itemId]:optionId},index:state.index+1};
  if(next.index===blockSize){
    const block=scoreBlock(bank,next);
    next.blocks=[...state.blocks,block];
    if(next.mode==='general'&&block.decision==='pass'&&next.levelIndex<levels.length-1){
      next.levelIndex++;next.index=0;
    }else next.status='completed';
  }
  return next;
}
export function report(state:State){
  if(state.status!=='completed')return null;
  const last=state.blocks.at(-1)!;
  const highest=state.blocks.filter(b=>b.decision==='pass').at(-1)?.level??null;
  return {estimate:state.mode==='general'?highest:null,decision:state.mode==='level'?last.decision:null,
    range:state.mode==='general'&&last.decision==='borderline'?[highest,last.level] as const:null,
    blocks:state.blocks,ceiling:last.level==='C2',weakDomains:domains.filter(d=>last.scores[d].correct*2<last.scores[d].total)};
}
