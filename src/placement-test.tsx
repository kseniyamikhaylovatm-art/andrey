import {useEffect,useState} from 'react';
import {useApp} from './context';
import {Button,Panel,SectionTitle} from './ui';

type Question={level:string;index:number;total:number;prompt:string;options:string[]};
type Result={level:string|null;blocks:{level:string;correct:number;total:number;passed:boolean}[]};
type Session={id:string;question?:Question;result?:Result};
const path='/diagnostics/placement/attempts';

export function PlacementTest({id,back,open}:{id:string|null;back:()=>void;open:(id?:string)=>void}){
  const {api}=useApp();
  const [session,setSession]=useState<Session>();
  const [option,setOption]=useState<number>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    if(!id)return;
    let active=true;
    void api<Session>(path+'/'+id).then(value=>{if(active)setSession(value);})
      .catch(error=>{if(active)setError((error as Error).message);});
    return()=>{active=false;};
  },[api,id]);
  async function work(task:()=>Promise<void>){
    setBusy(true);setError('');
    try{await task();}catch(error){setError((error as Error).message);}finally{setBusy(false);}
  }
  async function send(answer:number|null){
    const q=session?.question;
    if(!q||!id)return;
    await work(async()=>{
      setSession(await api<Session>(path+'/'+id+'/answer',{level:q.level,index:q.index,option:answer}));
      setOption(undefined);
    });
  }
  const q=session?.question,result=session?.result;
  return <>
    <SectionTitle eyebrow="" title="Тест на уровень испанского" description="Грамматика и лексика · A1–C2"
      action={<Button secondary onClick={back}>К диагностике</Button>}/>
    {error&&<p role="alert">{error}</p>}
    {!id&&<Panel className="form">
      <p>Начните с A1. В каждом блоке восемь вопросов. Если вы справитесь с блоком, тест перейдёт к более сложному.</p>
      <p>Выберите один вариант для каждой фразы. Итог появится после завершения теста.</p>
      <Button disabled={busy} onClick={()=>void work(async()=>open((await api<Session>(path,{})).id))}>
        {busy?'Открываем…':'Начать тест'}
      </Button>
    </Panel>}
    {id&&!session&&!error&&<p role="status">Загружаем тест…</p>}
    {q&&<Panel className="form">
      <div><strong>Блок {q.level}</strong> · вопрос {q.index+1} из {q.total}</div>
      <form className="form" onSubmit={event=>{event.preventDefault();if(option!==undefined&&!busy)void send(option);}}>
        <fieldset key={q.level+q.index} lang="es"><legend>{q.prompt}</legend>
          {q.options.map((label,index)=><label className="diagnostic-reading-option" key={label}>
            <input type="radio" name="placement-option" checked={option===index} disabled={busy}
              onChange={()=>setOption(index)}/> {label}
          </label>)}
        </fieldset>
        <div className="form-actions"><Button type="submit" disabled={option===undefined||busy}>Ответить</Button>
          <Button secondary disabled={busy} onClick={()=>void send(null)}>Не знаю</Button></div>
      </form>
    </Panel>}
    {result&&<Panel className="form">
      <h2>{result.level?'Ориентировочный уровень: '+result.level:'Пока ниже порога A1'}</h2>
      <p>Оценка по грамматике и лексике. Для общей оценки испанского нужны также чтение, аудирование, письмо и устная речь.</p>
      <ul>{result.blocks.map(block=><li key={block.level}>
        <strong>{block.level}</strong> · {block.correct} из {block.total} · {block.passed?'блок пройден':'блок не пройден'}
      </li>)}</ul>
      <p>Порог перехода в этой пробной версии — 6 из 8.</p>
      <Button secondary onClick={()=>open()}>Пройти заново</Button>
    </Panel>}
  </>;
}
