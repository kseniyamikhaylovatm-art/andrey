import {PlacementTest} from './placement-test';
import {DiagnosticsReading} from './diagnostics-reading';
import {useEffect,useRef,useState} from 'react';
import {useApp} from './context';
import {formatDate} from './api';
import {readRoute} from './navigation';
import {Badge,Button,Empty,Field,Panel,SectionTitle} from './ui';
import type {Audio,BankItem,DiagnosticsStore} from '../server/diagnostics/store';
import type {publicItem} from '../server/diagnostics/model';

type Summary=ReturnType<DiagnosticsStore['summary']>;
type Report=ReturnType<DiagnosticsStore['report']>;
type Session=Summary&{current:(ReturnType<typeof publicItem>&{slot:number;replayed:number;repeated:boolean})|null};
type Catalog={skills:{id:Summary['form']['modules'][number];ru:string;available:boolean}[];
  levels:Summary['form']['level'][];topics:{id:string;ru:string}[];
  options:{skill:string;level:string;topics:string[]}[]};
const statuses={not_tested:'Не проверено',provisional:'Предварительно',insufficient:'Недостаточно данных',needs_review:'Требуется проверка'};
const answerStatus={answered:'Записан ответ',skipped:'Пропущено',unknown:'Не знаю',technical:'Техническая проблема'};
const stateLabel={assigned:'Назначено',running:'В процессе',paused:'На паузе',finished:'Завершено'};

async function audioFile(file:Blob):Promise<Audio>{
  if(file.size>5_000_000)throw new Error('Запись должна быть не больше 5 МБ.');
  const url=await new Promise<string>((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result));
    reader.onerror=()=>reject(new Error('Не удалось прочитать запись.'));
    reader.readAsDataURL(file);
  });
  const mime=file.type.split(';')[0];
  return {mime,data:url.slice(url.indexOf(',')+1)};
}

export function DiagnosticsPage(){
  const {meta,api,go}=useApp();
  const route=readRoute().params;
  const id=route.get('id');
  const view=route.get('view');
  const [catalog,setCatalog]=useState<Catalog>();
  const [history,setHistory]=useState<Summary[]>([]);
  const [pilot,setPilot]=useState(false);
  const [error,setError]=useState('');
  const [level,setLevel]=useState<Summary['form']['level']>('B1');
  const [busy,setBusy]=useState<Summary['form']['modules'][number]>();
  const teacher=meta.role==='teacher';
  useEffect(()=>{
    if(!meta.diagnostics||view==='placement'||view==='bank'||view==='attempt'||view==='reading')return;
    let active=true;
    Promise.all([api<Catalog>('/diagnostics/catalog'),api<Summary[]>('/diagnostics/history'),api<{pilot:boolean}>('/diagnostics/settings')])
      .then(([catalog,history,settings])=>{if(active){setCatalog(catalog);setHistory(history);setPilot(settings.pilot);}})
      .catch(error=>{if(active)setError((error as Error).message);});
    return ()=>{active=false;};
  },[api,meta.diagnostics,view]);
  if(!meta.diagnostics)return <Panel><Empty>Диагностика пока недоступна.</Empty></Panel>;
  const home=()=>go('diagnostics');
  if(view==='placement')return <PlacementTest key={id??'placement'} id={id} back={home}
    open={next=>go('diagnostics',{view:'placement',...(next?{id:next}:{})})}/>;
  if(view==='reading')return <DiagnosticsReading key={id??'reading'} id={id} back={home}
    open={next=>go('diagnostics',{view:'reading',...(next?{id:next}:{})})}/>;
  if(view==='bank'&&teacher&&!meta.colleague)return <DiagnosticBank back={home}/>;
  if(view==='report'&&id)return <DiagnosticReport id={id} back={home} catalog={catalog}/>;
  if(view==='attempt'&&id)return <DiagnosticSession id={id} back={home}/>;
  const available=catalog?.options.filter(item=>item.level===level)??[];
  async function start(skill:Summary['form']['modules'][number]){
    if(busy)return;
    setBusy(skill);setError('');
    try{
      const result=await api<Summary>('/diagnostics/attempts',{modules:[skill],level});
      go('diagnostics',{view:'attempt',id:result.id});
    }catch(error){setError((error as Error).message);}finally{setBusy(undefined);}
  }
  return <>
    <SectionTitle eyebrow="" title="Diagnóstico ELE" description="Пилотная проверка навыков испанского"
      action={teacher&&!meta.colleague?<Button secondary onClick={()=>go('diagnostics',{view:'bank'})}>Банк заданий</Button>:undefined}/>
    {error&&<p role="alert">{error}</p>}
    <Panel>
      <h2>Тест на уровень испанского</h2>
      <p>Грамматика, лексика, ситуации общения и чтение. Можно пройти общий тест A1–C2 или проверить один уровень.</p>
      <Button disabled={!pilot} onClick={()=>go('diagnostics',{view:'placement'})}>Открыть тест на уровень</Button>
    </Panel>
    <h2>Отдельные навыки</h2>
    <Panel>
      <p>Результаты показывают наблюдения по конкретным заданиям. Общий уровень A1–C2 в пилоте не выставляется.</p>
      {!pilot&&<Empty>Прохождение пилота пока выключено.</Empty>}
      {teacher?<p>Пробные попытки преподавателя видны только вам.</p>:<p>Выберите уровень и начните доступный тест самостоятельно.</p>}
      <Field label="Уровень для подбора заданий"><select value={level} onChange={event=>setLevel(event.target.value as typeof level)}>
        {catalog?.levels.map(item=><option key={item}>{item}</option>)}
      </select></Field>
      <div className="diagnostic-skills">
        {catalog?.skills.map(skill=>{
          if(skill.id==='REA')return <section className="diagnostic-test" key={skill.id}>
            <h2>Чтение A1–C2</h2><Button onClick={()=>go('diagnostics',{view:'reading'})}>Открыть чтение</Button>
          </section>;
          const ready=pilot&&available.some(item=>item.skill===skill.id);
          const unavailable=skill.id==='DIA'?'Нужны записи реплик для диалога.':skill.id==='LIS'?'Нужна запись для аудирования.':
            'Для этого уровня пока нет доступных заданий.';
          return <section className="diagnostic-test" key={skill.id}>
            <h2>{skill.ru}</h2>
            <Button disabled={!ready||!!busy} onClick={()=>void start(skill.id)}>
              {busy===skill.id?'Открываем…':teacher?'Попробовать тест':'Пройти тест'}
            </Button>
            {!ready&&pilot&&<small>{unavailable}</small>}
          </section>;
        })}
      </div>
    </Panel>
    <Panel><h2>История тестов</h2>
      {!history.length&&<Empty>Попыток пока нет.</Empty>}
      {history.map(attempt=><div className="list-row" key={attempt.id}>
        <div><strong>{formatDate(attempt.at,true)}</strong><small>{attempt.form.modules.map(id=>catalog?.skills.find(skill=>skill.id===id)?.ru??id).join(', ')}</small></div>
        <Badge>{stateLabel[attempt.state]} · {attempt.answered} / {attempt.total}</Badge>
        {attempt.preview&&<Badge>Проба преподавателя</Badge>}
        {attempt.reviewRequested&&<Badge>Запрошена проверка</Badge>}
        {(attempt.state==='finished'||!teacher||attempt.preview)&&<Button secondary onClick={()=>go('diagnostics',{view:attempt.state==='finished'?'report':'attempt',id:attempt.id})}>
          {attempt.state==='finished'?'Открыть отчёт':'Продолжить'}
        </Button>}
      </div>)}
    </Panel>
  </>;
}

function DiagnosticSession({id,back}:{id:string;back:()=>void}){
  const {api,go}=useApp();
  const [session,setSession]=useState<Session>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    let active=true;
    void api<Session>('/diagnostics/attempts/'+id).then(value=>{if(active)setSession(value);})
      .catch(error=>{if(active)setError((error as Error).message);});
    return ()=>{active=false;};
  },[api,id]);
  async function update(path:string,body:unknown){
    setError('');setBusy(true);
    try{setSession(await api<Session>('/diagnostics/attempts/'+id+'/'+path,body));}
    catch(error){setError((error as Error).message);}finally{setBusy(false);}
  }
  return <>
    <SectionTitle eyebrow="" title="Диагностика" action={<Button secondary onClick={back}>К списку</Button>}/>
    {error&&<p role="alert">{error}</p>}
    {session&&<Panel>
      <div className="section-heading"><h2>{session.preview?'Проба преподавателя':stateLabel[session.state]}</h2><Badge>{session.answered} / {session.total}</Badge></div>
      {(session.state==='paused'||session.state==='assigned')&&<Button disabled={busy} onClick={()=>void update('transition',{action:'resume'})}>Продолжить</Button>}
      {session.state==='finished'&&<Button onClick={()=>go('diagnostics',{view:'report',id})}>Открыть отчёт</Button>}
      {session.current&&<DiagnosticTask key={session.current.slot} id={id} item={session.current} busy={busy} send={body=>update('responses',body)}
        pause={()=>update('transition',{action:'pause'})} finish={()=>update('transition',{action:'finish'})}/>}
    </Panel>}
  </>;
}

function DiagnosticTask({id,item,busy,send,pause,finish}:{id:string;item:NonNullable<Session['current']>;busy:boolean;
  send:(body:unknown)=>Promise<void>;pause:()=>Promise<void>;finish:()=>Promise<void>}){
  const {api}=useApp();
  const [answer,setAnswer]=useState('');
  const [audio,setAudio]=useState<Audio>();
  const [stimulus,setStimulus]=useState<Audio>();
  const [consent,setConsent]=useState(false);
  const [providerConsent,setProviderConsent]=useState(false);
  const [replayed,setReplayed]=useState(item.replayed);
  const [error,setError]=useState('');
  const [playing,setPlaying]=useState(false);
  const requestId=useRef(crypto.randomUUID());
  const recorded=['recorded_monologue','read_aloud','voice_dialogue'].includes(item.type);
  const ready=(recorded?!!audio&&consent:!!answer.trim())&&(!item.hasAudio||replayed>0);
  function submit(status:keyof typeof answerStatus){
    void send({slot:item.slot,requestId:requestId.current,status,
      ...status==='answered'?(recorded?{audio,consent,providerConsent}:{text:answer,providerConsent}):{}});
  }
  return <div className="form">
    {item.repeated&&<p className="muted small">Это задание уже встречалось в предыдущей попытке.</p>}
    {item.text&&<blockquote lang="es">{item.text}</blockquote>}
    <h3 lang="es">{item.prompt}</h3>
    {error&&<p role="alert">{error}</p>}
    {item.hasAudio&&<>
      <Button secondary disabled={playing||replayed>=(item.replayLimit??0)} onClick={async()=>{
        setPlaying(true);setError('');setStimulus(undefined);
        try{
          const result=await api<Audio&{replayed:number}>('/diagnostics/attempts/'+id+'/play',{slot:item.slot});
          setStimulus(result);setReplayed(result.replayed);
        }catch(error){setError((error as Error).message);}finally{setPlaying(false);}
      }}>Прослушать · {replayed} из {item.replayLimit}</Button>
      {stimulus&&<audio autoPlay src={'data:'+stimulus.mime+';base64,'+stimulus.data}/>}
    </>}
    {item.options?.length?<fieldset><legend>Выберите ответ</legend>{item.options.map(option=><label className="check-label" key={option.id}>
      <input type="radio" name="ele-answer" value={option.id} checked={answer===option.id} onChange={()=>setAnswer(option.id)}/><span lang="es">{option.label}</span>
    </label>)}</fieldset>:recorded?<Recording consent={consent} setConsent={setConsent} onAudio={setAudio}/>:
      <Field label="Ваш ответ"><textarea rows={5} value={answer} maxLength={12000} onChange={event=>setAnswer(event.target.value)}/></Field>}
    {(recorded||['semantic_short','written_response'].includes(item.type))&&<label className="check-label">
      <input type="checkbox" checked={providerConsent} onChange={event=>setProviderConsent(event.target.checked)}/>
      Разрешаю передать этот ответ настроенному ИИ-провайдеру для проверки или расшифровки. / Autorizo el procesamiento de esta respuesta.
    </label>}
    <div className="form-actions">
      <Button disabled={!ready||busy} onClick={()=>submit('answered')}>Сохранить ответ</Button>
      <Button secondary disabled={busy} onClick={()=>submit('unknown')}>Не знаю</Button>
      <Button secondary disabled={busy} onClick={()=>submit('skipped')}>Пропустить</Button>
      <Button secondary disabled={busy} onClick={()=>submit('technical')}>Техническая проблема</Button>
    </div>
    <div className="form-actions">
      <Button secondary disabled={busy} onClick={()=>void pause()}>Пауза</Button>
      <Button secondary disabled={busy} onClick={()=>void finish()}>Закончить</Button>
    </div>
  </div>;
}

function Recording({consent,setConsent,onAudio}:{consent:boolean;setConsent:(value:boolean)=>void;onAudio:(value:Audio|undefined)=>void}){
  const recorder=useRef<MediaRecorder>(undefined);
  const mounted=useRef(true);
  const [recording,setRecording]=useState(false);
  const [requesting,setRequesting]=useState(false);
  const cutoff=useRef<ReturnType<typeof setTimeout>>(undefined);
  const [file,setFile]=useState<Audio>();
  const [error,setError]=useState('');
  useEffect(()=>{
    mounted.current=true;
    return ()=>{mounted.current=false;clearTimeout(cutoff.current);const active=recorder.current;if(active?.state==='recording')active.stop();active?.stream.getTracks().forEach(track=>track.stop());};
  },[]);
  async function select(blob:Blob){
    try{const audio=await audioFile(blob);if(mounted.current){setFile(audio);onAudio(audio);}}
    catch(error){if(mounted.current)setError((error as Error).message);}
  }
  async function start(){
    setError('');setRequesting(true);
    try{
      const stream=await navigator.mediaDevices.getUserMedia({audio:true});
      if(!mounted.current){stream.getTracks().forEach(track=>track.stop());return;}
      try{
        const active=new MediaRecorder(stream);
        const chunks:Blob[]=[];
        recorder.current=active;
        active.ondataavailable=event=>{if(event.data.size)chunks.push(event.data);};
        active.onstop=()=>{
          clearTimeout(cutoff.current);stream.getTracks().forEach(track=>track.stop());if(!mounted.current)return;
          setRecording(false);
          void select(new Blob(chunks,{type:active.mimeType}));
        };
        onAudio(undefined);setFile(undefined);active.start();setRecording(true);
        cutoff.current=setTimeout(()=>{if(active.state==='recording')active.stop();},120000);
      }catch(error){stream.getTracks().forEach(track=>track.stop());throw error;}
    }catch{if(mounted.current)setError('Микрофон недоступен. Можно загрузить готовую запись.');}
    finally{if(mounted.current)setRequesting(false);}
  }
  return <div className="form">
    <label className="check-label"><input type="checkbox" checked={consent} disabled={recording||requesting}
      onChange={event=>setConsent(event.target.checked)}/> Согласен сохранить запись для проверки преподавателем. / Acepto guardar la grabación para la revisión docente.</label>
    {error&&<p role="alert">{error}</p>}
    {consent&&<>
      <div className="form-actions">
        {recording?<Button onClick={()=>recorder.current?.stop()}>Остановить запись</Button>:
          <Button secondary disabled={requesting||!globalThis.MediaRecorder} onClick={()=>void start()}>Записать ответ</Button>}
      </div>
      <Field label="Загрузить аудио"><input type="file" accept="audio/webm,audio/ogg,audio/mpeg,audio/mp4,audio/wav"
        disabled={recording||requesting} onChange={event=>{const file=event.target.files?.[0];if(file)void select(file);}}/></Field>
      {file&&<audio controls src={'data:'+file.mime+';base64,'+file.data}/>}
    </>}
  </div>;
}

function DiagnosticReport({id,back,catalog}:{id:string;back:()=>void;catalog?:Catalog}){
  const {api,meta,notify}=useApp();
  const [report,setReport]=useState<Report>();
  const [recording,setRecording]=useState<{slot:number;audio:Audio}>();
  const [error,setError]=useState('');
  const [deleting,setDeleting]=useState(false);
  const [busy,setBusy]=useState(false);
  const [providers,setProviders]=useState<{rater:boolean;transcription:boolean;pronunciation:boolean}>();
  useEffect(()=>{
    let active=true;
    void api<Report>('/diagnostics/reports/'+id).then(value=>{if(active)setReport(value);})
      .catch(error=>{if(active)setError((error as Error).message);});
    void api<{providers?:{rater:boolean;transcription:boolean;pronunciation:boolean}}>('/diagnostics/settings').then(value=>{if(active)setProviders(value.providers);}).catch(()=>{});
    return ()=>{active=false;};
  },[api,id]);
  const pending=report?.evidence.some(row=>row.providerJob?.state==='running'&&Date.now()-row.providerJob.at<60000);
  useEffect(()=>{
    if(!pending)return;
    const timer=setInterval(()=>void api<Report>('/diagnostics/reports/'+id).then(setReport).catch(()=>{}),3000);
    return ()=>clearInterval(timer);
  },[api,id,pending]);
  function download(format:'json'|'csv'){
    if(!report)return;
    const escape=(value:unknown)=>'"'+String(value??'').replace(/"/g,'""')+'"';
    const csv=[['skill','observed','status'],...report.results.map(row=>[row.skill,row.observed,row.status])]
      .map(row=>row.map(escape).join(',')).join('\n');
    const blob=new Blob([format==='json'?JSON.stringify(report,null,2):csv],{type:format==='json'?'application/json':'text/csv'});
    const url=URL.createObjectURL(blob);
    const link=document.createElement('a');link.href=url;link.download='diagnostico-ele.'+format;link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  async function action(work:()=>Promise<unknown>){
    setError('');setBusy(true);
    try{await work();}catch(error){setError((error as Error).message);}finally{setBusy(false);}
  }
  return <>
    <SectionTitle eyebrow="" title="Отчёт по диагностике" action={<Button secondary onClick={back}>К списку</Button>}/>
    {error&&<p role="alert">{error}</p>}
    {report&&<>
      <Panel><p>Пилот · {formatDate(report.at,true)}. Отчёт отражает ответы в этой попытке. Результаты разных форм пока не сопоставляются.</p>
        <div className="table-wrap"><table><thead><tr><th>Навык</th><th>Наблюдения</th><th>Статус</th></tr></thead>
          <tbody>{report.results.map(row=><tr key={row.skill}>
            <td>{catalog?.skills.find(x=>x.id===row.skill)?.ru??row.skill}</td>
            <td>{row.observed||'—'}</td><td>{statuses[row.status as keyof typeof statuses]}</td>
          </tr>)}</tbody></table></div>
        <div className="form-actions">
          <Button secondary onClick={()=>download('json')}>Экспорт JSON</Button>
          <Button secondary onClick={()=>download('csv')}>Экспорт CSV</Button>
          <Button secondary onClick={()=>window.print()}>Печать / PDF</Button>
          {meta.role==='student'&&!report.reviewRequested&&<Button disabled={busy} onClick={()=>void action(async()=>{
            await api('/diagnostics/reports/'+id+'/review-request',{});setReport({...report,reviewRequested:true});notify('Преподавателю доступен запрос.');
          })}>Попросить проверку</Button>}
        </div>
        {report.reviewRequested&&<p>Запрошена проверка преподавателем.</p>}
      </Panel>
      {!!report.topics.length&&<Panel><h2>Темы по каналам</h2>
        <div className="table-wrap"><table><thead><tr><th>Тема</th><th>Узнавание</th><th>Ответ на стимул</th><th>Свободное использование</th></tr></thead>
          <tbody>{report.topics.map(topic=><tr key={topic.id}><td>{catalog?.topics.find(item=>item.id===topic.id)?.ru??topic.id}</td>
            {topic.channels.map(channel=><td key={channel.channel}>{({
              not_assessed:'Не проверено',insufficient:'Недостаточно данных',success:'Наблюдаемый успех',
              difficulty:'Наблюдаемая трудность',mixed:'Разные результаты',
            })[channel.status]}{channel.count>0?' · '+channel.count:''}</td>)}
          </tr>)}</tbody>
        </table></div>
      </Panel>}
      <Panel><h2>Ответы</h2>
        {report.evidence.map(row=><details key={row.slot} className="diagnostic-evidence">
          <summary>{catalog?.skills.find(item=>item.id===row.skill)?.ru??row.skill} · {answerStatus[row.status]}</summary>
          <p lang="es">{row.prompt}</p>
          {row.repeated&&<p>Повторное задание. Ответ не считается независимым наблюдением.</p>}
          <p className="small muted">{row.criteria.join(', ')}</p>
          {row.text&&<blockquote>{row.text}</blockquote>}
          {row.score!==null&&<p>{row.score?'Ответ принят':'Ответ не совпал с ключом'}</p>}
          {row.score===null&&row.status==='answered'&&!row.reviews?.length&&<p>Ожидает проверки преподавателем.</p>}
          {row.hasRecording&&<Button secondary disabled={busy} onClick={()=>void action(async()=>setRecording({slot:row.slot,
            audio:await api<Audio>('/diagnostics/reports/'+id+'/recordings/'+row.slot)}))}>Открыть запись</Button>}
          {recording?.slot===row.slot&&<audio controls src={'data:'+recording.audio.mime+';base64,'+recording.audio.data}/>}
          {row.pronunciation&&<div><p>Показатели Azure Speech для чтения вслух (0–100).</p>
            <p>Точность {row.pronunciation.accuracy} · Беглость {row.pronunciation.fluency??'—'} · Полнота {row.pronunciation.completeness??'—'}</p>
          </div>}
          {row.transcript&&<p>Черновая расшифровка · {row.transcript.text}</p>}
          {row.ai&&<div><p>Предварительная проверка ИИ · {row.ai.model}</p>
            <ul>{row.ai.criteria.map(criterion=><li key={criterion.id}>{criterion.id} · {criterion.score??'нужна проверка'} · {criterion.reason}</li>)}</ul>
          </div>}
          {row.providerJob?.state==='running'&&Date.now()-row.providerJob.at<60000&&<p role="status">Обработка…</p>}
          {row.providerJob?.state==='failed'&&<p>Провайдер не обработал ответ. Доступна ручная проверка.</p>}
          {meta.role==='teacher'&&row.providerAvailable&&(row.hasRecording?(providers?.transcription||(row.readAloud&&row.recordedFormat==='audio/wav'&&providers?.pronunciation)):providers?.rater)&&
            row.providerJob?.state!=='complete'&&(row.providerJob?.attempts??0)<3&&
            !(row.providerJob?.state==='running'&&Date.now()-row.providerJob.at<60000)&&
            <Button secondary disabled={busy} onClick={()=>void action(async()=>{
              await api('/diagnostics/reports/'+id+'/provider',{slot:row.slot});
              setReport(await api<Report>('/diagnostics/reports/'+id));
            })}>{row.readAloud&&row.recordedFormat==='audio/wav'&&providers?.pronunciation?'Запросить показатели произношения':row.hasRecording?'Расшифровать запись':'Запросить предварительную проверку ИИ'}</Button>}
          {row.reviews?.map((review,index)=><div key={index}><p>Проверка преподавателя · {review.reason}</p>
            <ul>{Object.entries(review.criteria).map(([key,score])=><li key={key}>{key}: {score??'не наблюдалось'}</li>)}</ul></div>)}
          {!!row.reviewCriteria?.length&&row.status==='answered'&&<ManualReview criteria={row.reviewCriteria} anchors={row.anchors} busy={busy} save={(criteria,reason)=>action(async()=>{
            setReport(await api<Report>('/diagnostics/reports/'+id+'/reviews',{slot:row.slot,criteria,reason}));
          })}/>}
        </details>)}
        {deleting?<div className="form-actions">
          <p>Удалить попытку и её записи?</p>
          <Button disabled={busy} onClick={()=>void action(async()=>{await api('/diagnostics/attempts/'+id,undefined,'DELETE');back();})}>Подтвердить удаление</Button>
          <Button secondary onClick={()=>setDeleting(false)}>Отмена</Button>
        </div>:<Button secondary onClick={()=>setDeleting(true)}>Удалить попытку</Button>}
      </Panel>
    </>}
  </>;
}

function ManualReview({criteria,anchors,busy,save}:{criteria:string[];anchors?:Record<string,[string,string,string,string]>;busy:boolean;save:(criteria:Record<string,number|null>,reason:string)=>Promise<void>}){
  const [scores,setScores]=useState<Record<string,number|null>>({});
  const [reason,setReason]=useState('');
  return <form className="form" onSubmit={event=>{
    event.preventDefault();
    void save(Object.fromEntries(criteria.map(key=>[key,scores[key]??null])),reason);
  }}>
    {criteria.map(key=><Field key={key} label={key}><select value={scores[key]??''} onChange={event=>setScores(current=>({
      ...current,[key]:event.target.value===''?null:Number(event.target.value),
    }))}><option value="">Не наблюдалось</option>{[0,1,2,3].map(score=><option key={score} value={score}>{score}{anchors?.[key]?.[score]?' · '+anchors[key][score]:''}</option>)}</select></Field>)}
    <Field label="Обоснование"><textarea value={reason} onChange={event=>setReason(event.target.value)} required maxLength={2000}/></Field>
    <Button type="submit" disabled={busy||!reason.trim()}>Сохранить проверку</Button>
  </form>;
}

type BankRow=Pick<BankItem,'item'|'status'>&{hasAudio:boolean;recordedTurns?:number[]};
function DiagnosticBank({back}:{back:()=>void}){
  const {api,go}=useApp();
  const [rows,setRows]=useState<BankRow[]>([]);
  const [selected,setSelected]=useState('');
  const [draft,setDraft]=useState('');
  const [reviewed,setReviewed]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [audio,setAudio]=useState<Audio>();
  const [stats,setStats]=useState<ReturnType<DiagnosticsStore['itemStats']>>();
  const key=(row:BankRow)=>row.item.id+':'+row.item.version;
  const row=rows.find(item=>key(item)===selected);
  const path=row?'/diagnostics/bank/'+encodeURIComponent(row.item.id)+'/'+row.item.version:'';
  useEffect(()=>{
    let active=true;
    void api<BankRow[]>('/diagnostics/bank').then(result=>{if(active)setRows(result);})
      .catch(error=>{if(active)setError((error as Error).message);});
    return ()=>{active=false;};
  },[api]);
  async function work(task:()=>Promise<void>){
    setBusy(true);setError('');
    try{await task();}catch(error){setError((error as Error).message);}finally{setBusy(false);}
  }
  async function change(body:unknown){
    const changed=await api<BankRow>(path,body,'PATCH');
    setRows(current=>current.map(item=>key(item)===key(changed)?changed:item));
    setReviewed(false);
  }
  return <>
    <SectionTitle eyebrow="" title="Банк Diagnóstico ELE" action={<div className="form-actions"><Button secondary onClick={()=>go('diagnostics',{view:'reading'})}>Формы чтения A1–C2</Button><Button secondary onClick={back}>К диагностике</Button></div>}/>
    {error&&<p role="alert">{error}</p>}
    <Panel className="form">
      <Field label="Версия задания"><select value={selected} onChange={event=>{
        const item=rows.find(item=>key(item)===event.target.value);
        setSelected(event.target.value);setReviewed(false);setAudio(undefined);setStats(undefined);
        setDraft(item?JSON.stringify(item.item,null,2):'');
      }}><option value="">Новое задание или импорт</option>{rows.map(item=><option key={key(item)} value={key(item)}>
        {item.item.id} · v{item.item.version} · {item.status==='draft'?'Черновик':item.status==='pilot'?'Пилот':'Архив'}
      </option>)}</select></Field>
      {row&&<details><summary>Предпросмотр задания</summary>
        {row.item.stimulus?.text&&<blockquote lang="es">{row.item.stimulus.text}</blockquote>}
        <p lang="es">{row.item.prompt_es}</p>
        {row.item.options&&<ul>{row.item.options.map(option=><li lang="es" key={option.id}>{option.label}</li>)}</ul>}
      </details>}
      <Field label="Черновик JSON"><textarea value={draft} onChange={event=>setDraft(event.target.value)} rows={13} spellCheck={false}/></Field>
      <Button secondary disabled={busy||!draft.trim()} onClick={()=>void work(async()=>{
        const saved=await api<BankRow[]>('/diagnostics/bank',JSON.parse(draft));
        const latest=saved.at(-1)!;
        setRows(current=>[...saved,...current]);setSelected(key(latest));setDraft(JSON.stringify(latest.item,null,2));setReviewed(false);setAudio(undefined);setStats(undefined);
      })}>Сохранить новой версией</Button>
      {row?.item.stimulus?.kind==='audio'&&<>
        {row.status==='draft'&&<Field label="Запись для задания"><input type="file" accept="audio/*" disabled={busy}
          onChange={event=>{const file=event.target.files?.[0];if(file)void work(async()=>change({audio:await audioFile(file)}));}}/></Field>}
        {row.hasAudio&&<Button secondary disabled={busy} onClick={()=>void work(async()=>setAudio(await api<Audio>(path+'/audio')))}>Проверить запись</Button>}
        {audio&&<audio controls src={'data:'+audio.mime+';base64,'+audio.data}/>}
      </>}
      {row?.item.scenario?.turns?.map((turn,index)=><div className="form" key={turn.state}>
        <strong>{turn.state}</strong><p lang="es">{turn.prompt_es}</p>
        {row.status==='draft'&&<Field label={'Запись хода '+turn.state}><input type="file" accept="audio/*" disabled={busy}
          onChange={event=>{const file=event.target.files?.[0];if(file)void work(async()=>change({turn:index,audio:await audioFile(file)}));}}/></Field>}
        {row.recordedTurns?.includes(index)&&<Button secondary disabled={busy} onClick={()=>void work(async()=>
          setAudio(await api<Audio>(path+'/audio?turn='+index)))}>Проверить запись {turn.state}</Button>}
      </div>)}
      {row?.item.type==='voice_dialogue'&&audio&&<audio controls src={'data:'+audio.mime+';base64,'+audio.data}/>}
      {row?.status==='draft'&&<>
        <label className="check-label"><input type="checkbox" checked={reviewed} onChange={event=>setReviewed(event.target.checked)}/>
          Проверены формулировка, ключ или рубрика, права на материалы и доступность.</label>
        <Button disabled={!reviewed||busy} onClick={()=>void work(()=>change({status:'pilot',reviewed:true}))}>Утвердить для пилота</Button>
      </>}
      {row&&row.status!=='draft'&&<Button secondary disabled={busy} onClick={()=>void work(async()=>
        setStats(await api<ReturnType<DiagnosticsStore['itemStats']>>(path+'/stats')))}>Показатели пилота</Button>}
      {stats&&<div>
        <p>Первые ответы учеников на эту версию: {stats.opportunities}. Принято закрытых ответов: {stats.closedAccepted} из {stats.closedScored}.</p>
        <p>Пропусков: {stats.skipped}. «Не знаю»: {stats.unknown}. Технических проблем: {stats.technical}.</p>
      </div>}
      {row?.status==='pilot'&&<Button secondary disabled={busy} onClick={()=>void work(()=>change({status:'retired'}))}>Убрать из новых попыток</Button>}
    </Panel>
  </>;
}
