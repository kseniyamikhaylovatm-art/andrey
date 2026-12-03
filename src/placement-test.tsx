import {useEffect,useState} from 'react';
import {useApp} from './context';
import {formatDate} from './api';
import {Button,Field,Panel,SectionTitle} from './ui';

const levels=['A1','A2','B1','B2','C1','C2'] as const;
const domainNames={G:'Грамматика',L:'Лексика',P:'Ситуации общения',R:'Чтение'};
const decisions={pass:'Критерии блока выполнены',borderline:'Пограничный результат',stop:'Критерии блока пока не выполнены'};
type Level=typeof levels[number];
type Mode='general'|'level';
type Decision=keyof typeof decisions;
type Domain=keyof typeof domainNames;
type Question={id?:string;level:Level;index:number;total:number;prompt:string;options:{id:string;text:string}[];stimulus?:{id:string;text:string}};
type Result={estimate?:Level|null;level?:Level|null;decision?:Decision|null;range?:[Level|null,Level]|null;ceiling?:boolean;weakDomains?:Domain[];
  blocks:{level:Level;correct:number;total:number;decision?:Decision;passed?:boolean;scores?:Record<Domain,{correct:number;total:number}>}[]};
type Session={id:string;question?:Question|null;result?:Result|null;mode:Mode;target?:Level|null;bankVersion:string;readOnly?:boolean};
type History={id:string;mode:Mode;target:Level|null;bankVersion:string;startedAt?:string;finished:boolean;readOnly:boolean};
const root='/diagnostics/placement';
const path=root+'/attempts';

export function PlacementTest({id,back,open}:{id:string|null;back:()=>void;open:(id?:string)=>void}){
  const {api,meta}=useApp();
  const [session,setSession]=useState<Session>();
  const [history,setHistory]=useState<History[]>([]);
  const [banks,setBanks]=useState<Mode[]>();
  const [target,setTarget]=useState<Level>();
  const [option,setOption]=useState<string>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    let active=true;
    const task=id?api<Session>(path+'/'+id).then(value=>{if(active)setSession(value);}):
      Promise.all([api<{banks:Mode[]}>(root),api<History[]>(root+'/history')]).then(([catalog,rows])=>{
        if(active){setBanks(catalog.banks);setHistory(rows);}
      });
    void task.catch(error=>{if(active)setError((error as Error).message);});
    return()=>{active=false;};
  },[api,id]);
  async function work(task:()=>Promise<void>){
    setBusy(true);setError('');
    try{await task();}catch(error){setError((error as Error).message);}finally{setBusy(false);}
  }
  async function begin(mode:Mode,level:Level|null){
    await work(async()=>open((await api<Session>(path,{mode,target:level})).id));
  }
  async function send(answer:string){
    const q=session?.question;
    if(!q||!id||session.readOnly)return;
    await work(async()=>{
      const next=await api<Session>(path+'/'+id+'/responses',{itemId:q.id,optionId:answer,bankVersion:session.bankVersion});
      setSession({...session,...next});setOption(undefined);
    });
  }
  const q=session?.question,result=session?.result;
  const legacy=session?.bankVersion==='v1';
  return <>
    <SectionTitle eyebrow="" title="Test de nivel de español A1–C2" description="Грамматика, лексика, ситуации общения и чтение"
      action={<Button secondary onClick={id?()=>open():back}>{id?'К списку тестов':'К диагностике'}</Button>}/>
    {error&&<p role="alert">{error}</p>}
    {!id&&banks&&<>
      {meta.role==='teacher'&&!meta.colleague&&(['general','level'] as const).filter(mode=>!banks.includes(mode)).map(mode=><Panel key={mode}>
        <Field label={mode==='general'?'Загрузить PLACEMENT_BANK.json':'Загрузить LEVEL_BANK.json'}><input type="file" accept=".json,application/json" disabled={busy}
          onChange={event=>{
            const file=event.target.files?.[0];
            event.target.value='';
            if(file)void work(async()=>{
              await api(root+'/bank',{mode,payload:await file.text()});
              setBanks((await api<{banks:Mode[]}>(root)).banks);
            });
          }}/></Field>
      </Panel>)}
      <p>Выберите один вариант или «No sé». Работайте без словаря и переводчика. Указанное время — ориентир.</p>
      <Panel className="form"><h2>Общий тест A1–C2</h2>
        <p>Старт с A1. В каждом блоке 24 задания, примерно 7–12 минут. Весь тест — до 144 заданий, примерно 7–72 минуты.</p>
        <Button disabled={busy||!banks.includes('general')} onClick={()=>void begin('general',null)}>Начать общий тест</Button>
        {!banks.includes('general')&&<p>Банк общего теста пока недоступен.</p>}
      </Panel>
      <Panel className="form"><h2>Проверить конкретный уровень</h2>
        <div className="form-actions">{levels.map(level=><Button secondary key={level} disabled={busy||!banks.includes('level')}
          onClick={()=>setTarget(level)}>{level}</Button>)}</div>
        {target&&<><p><strong>{target}</strong> · 24 задания · примерно 7–12 минут. Тест начинается сразу с этого уровня.</p>
          <Button disabled={busy} onClick={()=>void begin('level',target)}>Начать тест {target}</Button></>}
        {!banks.includes('level')&&<p>Банк отдельных тестов пока недоступен.</p>}
      </Panel>
      <Panel><h2>История тестов на уровень</h2>
        <p>Общий тест, отдельные тесты и версии v1/v2 пока не сопоставлены по сложности. На повтор той же формы может влиять память.</p>
        {!history.length&&<p>Попыток пока нет.</p>}
        {[null,...levels].map(level=>{
          const rows=history.filter(a=>a.target===level);
          return rows.length>0&&<section key={level??'general'}>
            <h3>{level?'Отдельный тест '+level:'Общий тест'}</h3>
            {rows.map(a=><div key={a.id} className="list-row">
              <span>{a.startedAt?formatDate(a.startedAt,true)+' · ':''}{a.bankVersion==='v1'?'v1':'v'+a.bankVersion} · {a.finished?'Завершён':'В процессе'}</span>
              <Button secondary onClick={()=>open(a.id)}>{a.finished?'Открыть результат':a.readOnly?'Открыть':'Продолжить'}</Button>
            </div>)}
          </section>;
        })}
      </Panel>
    </>}
    {id&&!session&&!error&&<p role="status">Загружаем тест…</p>}
    {q&&!session.readOnly&&<Panel className="form">
      <div><strong>Блок {q.level}</strong> · вопрос {q.index+1} из {q.total}</div>
      {q.stimulus&&<section lang="es" aria-label="Текст для чтения">{q.stimulus.text.split(/\n+/).map((text,index)=><p key={index}>{text}</p>)}</section>}
      <form className="form" onSubmit={event=>{event.preventDefault();if(option!==undefined&&!busy)void send(option);}}>
        <fieldset key={q.level+q.index} lang="es"><legend>{q.prompt}</legend>
          {q.options.map(o=><label className="diagnostic-reading-option" key={o.id}>
              <input type="radio" name="placement-option" checked={option===o.id} disabled={busy}
                onChange={()=>setOption(o.id)}/> {o.text}
            </label>)}
        </fieldset>
        <div className="form-actions"><Button type="submit" disabled={option===undefined||busy}>Ответить</Button>
          <Button secondary disabled={busy} onClick={()=>void send('unknown')}>No sé</Button>
          <Button secondary disabled={busy} onClick={()=>open()}>Пауза</Button></div>
      </form>
    </Panel>}
    {legacy&&!result&&<Panel><p>Незавершённая попытка из предыдущей версии. Новый тест доступен в списке.</p></Panel>}
    {q&&session.readOnly&&<Panel><p>Попытка продолжается в кабинете ученика. Пройдено {q.index} из {q.total} заданий блока {q.level}.</p></Panel>}
    {result&&<Panel className="form">
      <h2>{session.mode==='level'?
        `Проверка ${session.target} · ${decisions[result.decision!]}`:
        (legacy?result.level:result.estimate)?'Ориентировочный результат: '+(legacy?result.level:result.estimate):'A1 не подтверждён'}</h2>
      <p>{legacy?'Результат сохранён по правилам версии v1.':'Предварительный результат пилота.'} Для общей оценки испанского также нужны аудирование, письменная и устная речь, диалог и проверка произношения.</p>
      {result.range&&<p>Пограничная зона: {result.range[0]??'ниже A1'} — {result.range[1]}. Нужна дополнительная проверка.</p>}
      {result.decision==='borderline'&&<p>Для вывода по этому уровню нужна дополнительная проверка.</p>}
      {result.ceiling&&<p>C2 — верхний блок этого теста. Результат отражает только проверенные навыки.</p>}
      {!!result.weakDomains?.length&&<p>Стоит проверить отдельно: {result.weakDomains.map(d=>domainNames[d]).join(', ')}.</p>}
      {result.blocks.map(block=><section key={block.level}>
        <h3>{block.level} · {block.correct} из {block.total}</h3>
        <p>{block.decision?decisions[block.decision]:block.passed?'Блок пройден':'Блок не пройден'}</p>
        {block.scores&&<ul>{Object.entries(block.scores).map(([domain,score])=><li key={domain}>
          {domainNames[domain as Domain]} · {score.correct} из {score.total}
        </li>)}</ul>}
      </section>)}
      {!legacy&&<p>Версия банка {session.bankVersion}. Порог пилота — 18 из 24 и не менее половины баллов в каждой области.</p>}
      <Button secondary onClick={()=>open()}>К истории и тестам</Button>
    </Panel>}
  </>;
}
