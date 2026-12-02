import {lazy,Suspense,useState} from 'react';
import {readRoute} from './navigation';
import {useApp} from './context';
import {Button,Empty,Field,Panel,SectionTitle} from './ui';

const CondicionalBoard=lazy(()=>import('./condicional-board').then(module=>({default:module.CondicionalBoard})));

const choices=[
  {label:'Совет',correct:false},
  {label:'Вежливая просьба',correct:true},
  {label:'Желание',correct:false},
];

const advice=[
  {id:'descanso',label:'Yo descansaría y apagaría las pantallas antes de acostarme.'},
  {id:'habla',label:'Yo practicaría con un compañero antes de hablar en público.'},
];

export function ReadyLessons(){
  const {meta,go}=useApp();
  if(meta.role!=='teacher')return <Panel><Empty>Этот раздел доступен преподавателям.</Empty></Panel>;
  return <ReadyLessonContent open={readRoute().params.get('lesson')==='condicional'}
    openLesson={()=>go('ready',{lesson:'condicional'})} back={()=>go('ready')}/>;
}

export function ReadyLessonContent({open,openLesson,back}:{open:boolean;openLesson:()=>void;back:()=>void}){
  const [board,setBoard]=useState(false);
  const [choice,setChoice]=useState<number>();
  const [word,setWord]=useState('');
  const [wordCorrect,setWordCorrect]=useState<boolean>();
  const [matches,setMatches]=useState({sleep:'',speech:''});
  const [checked,setChecked]=useState(false);
  return <>
    <SectionTitle eyebrow="" title="Готовые уроки" action={open&&!board?<Button secondary onClick={back}>К списку уроков</Button>:undefined}/>
    {board?<Suspense fallback={<p role="status">Открываем доску…</p>}><CondicionalBoard back={()=>{setBoard(false);if(open)back();}}/></Suspense>:!open?<Panel><h2 lang="es">Condicional simple</h2>
      <p>Интерактивная доска по уроку из Miro.</p>
      <div className="form-actions"><Button onClick={()=>setBoard(true)}>Открыть доску</Button>
      <Button secondary onClick={openLesson}>Открыть пробный урок</Button></div>
    </Panel>:<>
      <Panel><h2 lang="es">Condicional simple</h2>
        <p>Условное наклонение помогает вежливо попросить о чём-то, дать совет и описать воображаемую ситуацию.</p>
      </Panel>
      <Panel className="form"><h2>Выберите, зачем используется condicional</h2>
        <p lang="es">¿Podrías abrir la ventana, por favor?</p>
        <div className="form-actions">{choices.map((option,index)=><Button secondary key={option.label} onClick={()=>setChoice(index)}>{option.label}</Button>)}</div>
        {choice!==undefined&&<p role="status">{choices[choice].correct?'Верно. Это вежливая просьба.':'Пока неверно. Обратите внимание на «por favor».'}</p>}
      </Panel>
      <Panel><form className="form" onSubmit={event=>{
        event.preventDefault();setWordCorrect(word.trim().normalize('NFC').toLocaleLowerCase('es')==='viajaría');
      }}>
        <h2>Вставьте форму глагола</h2>
        <Field label="Si tuviera más tiempo, yo ___ (viajar) más."><input lang="es" value={word}
          onChange={event=>{setWord(event.target.value);setWordCorrect(undefined);}} autoComplete="off" maxLength={100}/></Field>
        <Button type="submit" disabled={!word.trim()}>Проверить форму</Button>
        {wordCorrect!==undefined&&<p role="status">{wordCorrect?'Верно.':'Пока неверно. Проверьте окончание и ударение.'}</p>}
      </form></Panel>
      <Panel><form className="form" onSubmit={event=>{event.preventDefault();setChecked(true);}}>
        <h2>Сопоставьте проблему с советом</h2>
        {([
          {key:'sleep',label:'No puedo dormir bien.',expected:'descanso'},
          {key:'speech',label:'Me da miedo hablar en público.',expected:'habla'},
        ] as const).map(item=><div key={item.key}>
          <Field label={item.label}><select lang="es" value={matches[item.key]} onChange={event=>{
            setMatches(current=>({...current,[item.key]:event.target.value}));setChecked(false);
          }}><option value="">Выберите совет</option>{advice.map(option=><option key={option.id} value={option.id}>{option.label}</option>)}</select></Field>
          {checked&&<p role="status">{matches[item.key]===item.expected?'Верно.':'Пока неверно.'}</p>}
        </div>)}
        <Button type="submit" disabled={!matches.sleep||!matches.speech}>Проверить пары</Button>
      </form></Panel>
    </>}
  </>;
}
