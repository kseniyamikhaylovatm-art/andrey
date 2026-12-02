import {useEffect,useState} from 'react';
import {useApp} from './context';
import {formatDate} from './api';
import {Button,Field,Panel,SectionTitle} from './ui';

const levels=['A1','A2','B1','B2','C1','C2'];
const root='/diagnostics/reading';
type Form={id:string;texts:number;questions:number;approved:boolean};
type Option={id:string;label:string};
type Preview={title_es:string;stimulus:{text:string};questions:{prompt:string;options:Option[];accepted:string[];micro:string[]}[]};
type Summary={id:string;at:string;state:'running'|'paused'|'finished'|'incomplete';preview:boolean;
  plan:{mode:'fixed'|'routing';levels:string[];variant:string};level:string;block:number;answered:number;total:number;repeatOf?:string;bankVersion:string};
type Session=Summary&{feedback?:{correct:boolean};current?:{id:string;title:string;text:string;prompt:string;options:Option[]}|null;reason?:string;
  assessment?:{level:string;reason:string;author:string;at:string};
  blocks?:{level:string;form:string;presented:number;planned:number;answered:number;correct:number}[];
  micros?:{level:string;micro:string;answered:number;correct:number;independentGroups:number}[];
  responses?:{level:string;form:string;prompt:string;status:string;answer?:string;score:number|null}[]};
type Overview={pilot:boolean;bankReady:boolean;allowed:boolean;forms:Form[];attempts:Summary[]};
const reasons:Record<string,string>={
  insufficient_evidence_skipped:'В блоке есть пропуски. Для перехода нужны ответы на все 15 вопросов.',
  fixed_plan_complete:'Все запланированные блоки пройдены.',
  budget_reached:'Пройдены четыре блока.',
  mixed_evidence_teacher_review:'Результат требует рассмотрения преподавателем.',
  scale_boundary_teacher_review:'Достигнута граница шкалы заданий.',
  neighbor_boundary_teacher_review:'Следующий блок уже пройден.',
  next_form_unapproved:'Следующая форма пока не утверждена.',
  manual_finish:'Попытка завершена досрочно.',
};
const statusLabel:Record<string,string>={submitted:'Выбран вариант',dont_know:'Не знаю',skip:'Пропущен'};
const attemptLabel={running:'В процессе',paused:'Пауза',finished:'Завершена',incomplete:'Не завершена'};
const microLabel:Record<string,string>={
  'REA.scan':'Поиск конкретной информации','REA.detail':'Понимание деталей','REA.gist':'Общий смысл',
  'REA.infer':'Вывод из текста','REA.cohesion':'Связь частей текста',
  'REA.intent':'Понимание намерения','REA.synth':'Объединение информации из текста',
};
const paragraphs=(text:string)=>text.split(/\n+/).map((part,i)=><p key={i}>{part}</p>);

export function DiagnosticsReading({id,back,open}:{id:string|null;back:()=>void;open:(id?:string)=>void}){
  const {api,meta}=useApp();
  const teacher=meta.role==='teacher';
  const [bankFile,setBankFile]=useState<File>();
  const [overview,setOverview]=useState<Overview>();
  const [session,setSession]=useState<Session>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [mode,setMode]=useState<'fixed'|'routing'>('fixed');
  const [selected,setSelected]=useState(['B1']);
  const [variant,setVariant]=useState('A');
  const [form,setForm]=useState('');
  const [preview,setPreview]=useState<Preview[]>();
  const [reviewed,setReviewed]=useState(false);
  const [option,setOption]=useState('');
  const [rating,setRating]=useState('B1');
  const [reason,setReason]=useState('');
  useEffect(()=>{
    let active=true;
    const load=id?api<Session>(root+'/attempts/'+id).then(data=>{if(active)setSession(data);}):
      api<Overview>(root).then(data=>{if(active)setOverview(data);});
    void load.catch(error=>{if(active)setError((error as Error).message);});
    return()=>{active=false;};
  },[api,id]);
  async function work(task:()=>Promise<void>){
    setBusy(true);setError('');
    try{await task();}catch(error){setError((error as Error).message);}finally{setBusy(false);}
  }
  async function refresh(){setOverview(await api<Overview>(root));}
  function start(repeat?:string){
    return work(async()=>{
      const next=await api<Session>(root+'/attempts'+(repeat?'/'+repeat+'/repeat':''),
        repeat?{}:{mode,levels:selected,variant});
      open(next.id);
    });
  }
  function action(body:Record<string,unknown>){
    return work(async()=>{
      const next=await api<Session>(root+'/attempts/'+id+'/actions',body);
      if(next.current?.id!==session?.current?.id)setOption('');
      setSession(next);
    });
  }
  function answer(status:string){
    return action({action:'answer',status,itemId:session?.current?.id,requestId:crypto.randomUUID(),
      ...(status==='submitted'?{option}:{})});
  }
  const unapproved=selected.filter(level=>!overview?.forms.some(f=>f.id===level+'-'+variant&&f.approved));
  const canStart=!!overview?.pilot&&overview.bankReady&&(teacher||overview.allowed);
  return <>
    <SectionTitle eyebrow="" title="Чтение A1–C2" description="Закрытый пилот · 3 текста и 15 вопросов в каждом блоке"
      action={<Button secondary onClick={id?()=>open():back}>{id?'К списку попыток':'К диагностике'}</Button>}/>
    {error&&<p role="alert">{error}</p>}
    {!id&&overview&&<>
      {teacher&&!meta.colleague&&!overview.bankReady&&<Panel className="form"><h2>Загрузить банк чтения</h2>
        <Field label="Файл банка REA v0.2"><input type="file" accept=".json,application/json" disabled={busy}
          onChange={event=>setBankFile(event.target.files?.[0])}/></Field>
        <Button disabled={!bankFile||busy} onClick={()=>void work(async()=>{
          await api(root+'/bank',{bank:await bankFile!.text()});await refresh();setBankFile(undefined);
        })}>Загрузить банк</Button>
      </Panel>}
      {teacher&&overview.bankReady&&<Panel className="form"><h2>Формы и доступ</h2>
        <p>Проверьте все тексты и ключи формы перед утверждением. Затем откройте доступ в кабинете выбранного ученика.</p>
        <Field label="Форма для проверки"><select value={form} onChange={event=>{
          const next=event.target.value;
          setForm(next);setReviewed(false);setPreview(undefined);
          if(next)void work(async()=>setPreview(await api<Preview[]>(root+'/forms/'+next)));
        }} disabled={busy}><option value="">Выберите форму</option>
          {overview.forms.map(f=><option key={f.id} value={f.id}>{f.id} · {f.texts} текста · {f.questions} вопросов · {f.approved?'утверждена':'на проверке'}</option>)}
        </select></Field>
        {preview&&<div>{preview.map(group=><details key={group.title_es} lang="es"><summary>{group.title_es}</summary>
          {paragraphs(group.stimulus.text)}<ol>{group.questions.map(q=><li key={q.prompt}>{q.prompt}
            <ul>{q.options.map(o=><li key={o.id}>{o.label} {q.accepted.includes(o.id)?'✓':''}</li>)}</ul>
          </li>)}</ol></details>)}</div>}
        {preview&&!meta.colleague&&!overview.forms.find(f=>f.id===form)?.approved&&<>
          <label><input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)}/> Проверены все тексты, вопросы и ключи этой формы</label>
          <Button disabled={!reviewed||busy} onClick={()=>void work(async()=>{
            await api(root+'/forms/'+form+'/approve',{reviewed:true});await refresh();
          })}>Утвердить для закрытого пилота</Button>
        </>}
        {meta.student.id!=='legacy'&&<Button secondary disabled={busy} onClick={()=>void work(async()=>{
          await api(root+'/access',{allowed:!overview.allowed});await refresh();
        })}>{overview.allowed?'Закрыть доступ этому ученику':'Открыть доступ этому ученику'}</Button>}
      </Panel>}
      <Panel className="form"><h2>Начать тест</h2>
        {!canStart&&<p>{!overview.bankReady?'Банк чтения ещё не загружен.':overview.pilot?'Преподаватель ещё не открыл закрытый пилот для этого кабинета.':'Закрытый пилот пока выключен.'}</p>}
        {canStart&&<>
          <Field label="Режим"><select value={mode} onChange={event=>{
            const next=event.target.value as typeof mode;
            setMode(next);if(next==='routing')setSelected([selected[0]??'B1']);
          }}><option value="fixed">Фиксированные уровни</option><option value="routing">Подбор следующего блока</option></select></Field>
          {mode==='fixed'?<fieldset><legend>Уровни сложности</legend>{levels.map(level=><label key={level} className="diagnostic-reading-option">
            <input type="checkbox" checked={selected.includes(level)} onChange={event=>setSelected(
              event.target.checked?levels.filter(value=>value===level||selected.includes(value)):selected.filter(value=>value!==level)
            )}/> {level}</label>)}</fieldset>:
            <Field label="Стартовый уровень по самооценке"><select value={selected[0]} onChange={event=>setSelected([event.target.value])}>
              {levels.map(level=><option key={level}>{level}</option>)}</select></Field>}
          <Field label="Форма"><select value={variant} onChange={e=>setVariant(e.target.value)}><option>A</option><option>B</option></select></Field>
          {unapproved.length>0&&<p>Запуск недоступен. Ещё не утверждены формы {unapproved.map(level=>level+'-'+variant).join(', ')}.</p>}
          <Button disabled={busy||!selected.length||!!unapproved.length} onClick={()=>void start()}>{teacher?'Пройти пробный тест':'Начать тест'}</Button>
        </>}
      </Panel>
      <Panel><h2>История чтения</h2><p>Формы A/B ещё не уравнены. Результаты приводятся раздельно.</p>
        {!overview.attempts.length&&<p>Попыток пока нет.</p>}
        {overview.attempts.map(a=><div className="list-row" key={a.id}>
          <div>{formatDate(a.at,true)} · {a.plan.levels.join(', ')} · {a.plan.variant}
            <small>{attemptLabel[a.state]}{a.preview?' · проба преподавателя':''}{a.repeatOf?' · повторный замер':''}</small></div>
          {(!teacher||a.preview||['finished','incomplete'].includes(a.state))&&
            <Button secondary onClick={()=>open(a.id)}>{['finished','incomplete'].includes(a.state)?'Открыть отчёт':'Продолжить'}</Button>}
        </div>)}
      </Panel>
    </>}
    {session?.feedback&&<Panel className="form">
      <strong role="status">{session.feedback.correct?'Правильно':'Неправильно'}</strong>
      <Button onClick={()=>setSession({...session,feedback:undefined})}>{session.current?'Следующий вопрос':'Посмотреть результаты'}</Button>
    </Panel>}
    {session?.current&&!session.feedback&&<Panel className="form">
      <strong>Блок {session.block} · {session.level} · вопрос {session.answered+1} из {session.total}</strong>
      <section lang="es"><h2>{session.current.title}</h2>{paragraphs(session.current.text)}</section>
      <fieldset lang="es" key={session.current.id}><legend>{session.current.prompt}</legend>
        {session.current.options.map(o=><label className="diagnostic-reading-option" key={o.id}>
          <input type="radio" name="reading-choice" checked={option===o.id} onChange={()=>setOption(o.id)}/> {o.label}
        </label>)}
      </fieldset>
      <div className="form-actions">
        <Button disabled={busy||!option} onClick={()=>void answer('submitted')}>Ответить</Button>
        <Button secondary disabled={busy} onClick={()=>void answer('dont_know')}>Не знаю</Button>
        <Button secondary disabled={busy} onClick={()=>void answer('skip')}>Пропустить</Button>
        <Button secondary disabled={busy} onClick={()=>void answer('technical_invalid')}>Технический сбой</Button>
        <Button secondary disabled={busy} onClick={()=>void action({action:'pause'})}>Пауза</Button>
        <Button secondary disabled={busy} onClick={()=>void action({action:'finish'})}>Завершить досрочно</Button>
      </div>
    </Panel>}
    {session?.state==='running'&&!session.current&&<Panel><p>Доступ к прохождению сейчас закрыт.</p></Panel>}
    {session?.state==='paused'&&(!teacher||session.preview)&&<Panel>
      <h2>На паузе</h2><Button disabled={busy} onClick={()=>void action({action:'resume'})}>Возобновить</Button>
    </Panel>}
    {session?.blocks&&!session.feedback&&<Panel className="form">
      <h2>Результаты чтения · {attemptLabel[session.state]}</h2>
      <p>{reasons[session.reason??'']} Уровень CEFR автоматически не выставлен.</p>
      <p><strong>{session.blocks.reduce((sum,b)=>sum+b.correct,0)} правильных</strong> · {session.blocks.reduce((sum,b)=>sum+b.answered-b.correct,0)} неправильных</p>
      {session.blocks.map(b=><div key={b.form}>{b.form} · {b.correct} верных из {b.presented} предъявленных · {b.answered} ответов учтено</div>)}
      {!!session.micros?.length&&<details><summary>Микронавыки чтения</summary><ul>
        {session.micros.map(m=><li key={m.level+m.micro}>{m.level} · {microLabel[m.micro]??m.micro} · {m.correct} / {m.answered} · независимых групп: {m.independentGroups}{m.independentGroups<2?' · мало данных':''}</li>)}
      </ul></details>}
      {session.responses&&<details><summary>Ответы ученика</summary><ol>
        {session.responses.map((r,index)=><li key={index}><span lang="es">{r.prompt} {r.answer}</span> · {statusLabel[r.status]}{r.score===null?'':r.score?' · верно':' · неверно'}</li>)}
      </ol></details>}
      {session.assessment&&<p><strong>Предварительная оценка преподавателя: {session.assessment.level}</strong> · {session.assessment.reason} · {formatDate(session.assessment.at,true)}</p>}
      {teacher&&session.blocks.some(block=>block.answered>0)&&<>
        <Field label="Предварительная оценка преподавателя"><select value={rating} onChange={e=>setRating(e.target.value)}>
          {levels.map(level=><option key={level}>{level}</option>)}</select></Field>
        <Field label="Обоснование"><textarea value={reason} maxLength={2000} onChange={e=>setReason(e.target.value)}/></Field>
        <Button secondary disabled={busy||!reason.trim()} onClick={()=>void work(async()=>{
          setSession(await api<Session>(root+'/attempts/'+id+'/assessment',{level:rating,reason}));setReason('');
        })}>Сохранить предварительную оценку</Button>
      </>}
      <p>Версия банка {session.bankVersion}. Формы A/B ещё не уравнены.</p>
      {session.reason==='fixed_plan_complete'&&(!teacher||session.preview)&&
        <Button secondary disabled={busy} onClick={()=>void start(session.id)}>Повторить на другой форме</Button>}
    </Panel>}
  </>;
}
