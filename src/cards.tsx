import {phraseDeck} from './phrase-review';
import {useEffect,useState} from 'react';
import {Plus,Search,Sparkles,Star,PenLine,BookOpen,Upload,Volume2,VolumeX} from 'lucide-react';
import {useApp} from './context';
import {QuizletPractice} from './quizlet';
import {PhrasePractice} from './phrase-practice';
import {AnkiPractice} from './anki-practice';
import {MixedPractice} from './mixed-practice';
import {PracticeFormats,PracticeNavigation,type PracticeView} from './practice-formats';
import {Lingva} from './lingva';
import {CardImportModal} from './card-import';
import {usePracticeAudio} from './use-practice-audio';
import {readRoute} from './navigation';
import {lessonCards,lessonDate} from './lesson-vocabulary';
import {exampleTenseNames} from './types';
import type {Card} from './types';
import {Badge,Button,Empty,Field,Modal,Panel,SectionTitle} from './ui';
export function CardsPage(){
  const {api,state:s,meta,run,notify}=useApp();const audio=usePracticeAudio(notify);const [view,setView]=useState<PracticeView>(()=>{const {params}=readRoute(),v=params.get('view');return v&&['train','base','memory','lingva','quizlet','phrases'].includes(v)?v as PracticeView:params.has('mode')||params.has('topic')||params.has('lesson')?'train':'home';}),[mode,setMode]=useState(()=>{const m=readRoute().params.get('mode');return m&&['new','review','focus','all'].includes(m)?m:'new';}),[topic,setTopic]=useState(()=>readRoute().params.get('topic')||'Всё'),[search,setSearch]=useState(''),[editor,setEditor]=useState<Card|null|false>(false);
  const [mixedActive,setMixedActive]=useState(false);
  const [phrasePicker,setPhrasePicker]=useState(view==='phrases');
  const [busy,setBusy]=useState(false);
  const [importing,setImporting]=useState(false),[lessonId,setLessonId]=useState(()=>readRoute().params.get('lesson')||'');
  const lesson=s.lessons.find(item=>item.id===lessonId),lessonIds=new Set(lessonCards(s.cards,lesson).map(card=>card.id));
  const inLesson=(card:Card)=>!lessonId||lessonIds.has(card.id);
  const due=s.cards.filter(c=>inLesson(c)&&c.enabled&&c.seen>0&&Date.parse(c.due)<=Date.now());
  const available=s.cards.filter(c=>inLesson(c)&&c.enabled&&(topic==='Всё'||c.topic===topic)&&(mode==='new'?c.seen===0:mode==='review'?c.seen>0&&Date.parse(c.due)<=Date.now():mode==='focus'?c.focused:true));
  useEffect(()=>{if(!['train','memory'].includes(view)||editor!==false||importing)audio.stop();},[view,editor,importing,audio.stop]);
  function selectView(next:PracticeView){audio.stop();setMixedActive(false);setView(next);setPhrasePicker(next==='phrases');if(next==='memory')setMode(due.length?'review':'new');}
  const filtered=s.cards.filter(c=>inLesson(c)&&(topic==='Всё'||c.topic===topic)&&(c.es+' '+c.ru).toLowerCase().includes(search.toLowerCase()));
  const phraseTopics=view==='phrases'
    ?[...new Set(s.cards.filter(card=>inLesson(card)&&phraseDeck([card],meta.student.level).size).map(card=>card.topic))].sort((a,b)=>a.localeCompare(b,'ru'))
    :[];
  const topics=view==='phrases'?phraseTopics:[...new Set([...s.plan.topics,...s.cards.map(card=>card.topic)])];
  const vocabularyFilters=<>
    <select aria-label="Выберите тему" value={topic} disabled={mixedActive} onChange={event=>setTopic(event.target.value)}>
      <option value="Всё">{view==='phrases'?'Все темы':'Всё'}</option>
      {topic!=='Всё'&&!topics.includes(topic)&&<option value={topic}>{topic}</option>}
      {topics.map(item=><option key={item}>{item}</option>)}
    </select>
    <select aria-label="Слова какого урока" value={lessonId} disabled={mixedActive} onChange={event=>setLessonId(event.target.value)}>
      <option value="">Все уроки</option>
      {lessonId&&!lesson&&<option value={lessonId}>Урок не найден</option>}
      {s.lessons.filter(item=>lessonCards(s.cards,item).length).sort((a,b)=>b.date.localeCompare(a.date))
        .map(item=><option key={item.id} value={item.id}>{lessonDate(item.date)} · {item.title}</option>)}
    </select>
  </>;
  return <><SectionTitle eyebrow="" title={view==='phrases'?'Практика целых фраз':'Автоматизация'} action={<div className="form-actions"><Button secondary onClick={()=>setImporting(true)}><Upload size={17}/> Загрузить PDF карточек</Button>{meta.role==='teacher'&&<Button secondary onClick={()=>setEditor(null)}><Plus size={17}/> Добавить фразу</Button>}</div>}/>
  {lessonId&&<div className="lesson-practice-notice"><div><BookOpen size={21}/><span>{lesson?lessonDate(lesson.date)+' · '+lesson.title:'Урок не найден в этом кабинете'}</span></div><button className="text-link" disabled={mixedActive} onClick={()=>{setLessonId('');}}>Все слова</button></div>}
  <PracticeNavigation view={view} select={selectView} busy={busy}/>
  {view==='home'?<PracticeFormats select={selectView} due={due.length}/>:view==='lingva'?<Lingva/>:view==='quizlet'?<QuizletPractice paused={editor!==false||importing} onBusyChange={setBusy}/>:view==='phrases'?<>
    <div className="filter-row">{vocabularyFilters}</div>
    {phrasePicker?<Modal title="Какую тему ты хочешь потренировать сегодня?" close={()=>setPhrasePicker(false)}>
      <Field label="Тема для практики">
        <select value={topic} onChange={event=>setTopic(event.target.value)}>
          <option value="Всё">Все темы</option>
          {topic!=='Всё'&&!phraseTopics.includes(topic)&&<option value={topic}>{topic}</option>}
          {phraseTopics.map(item=><option key={item}>{item}</option>)}
        </select>
      </Field>
      <div className="form-actions"><Button onClick={()=>setPhrasePicker(false)}>Выбрать</Button></div>
    </Modal>:<PhrasePractice key={JSON.stringify([topic,lessonId])} cards={s.cards.filter(card=>inLesson(card)&&(topic==='Всё'||card.topic===topic))}/>}
  </>:
  <><div className="filter-row">{(view==='train'||view==='memory')&&<div className="pills">{[['new','Новые слова'],['review','Повторение'],['focus','В фокусе'],['all','Все фразы']].map(([id,label])=><button key={id} className={mode===id?'active':''} disabled={mixedActive} onClick={()=>{setMode(id);}}>{label}</button>)}</div>}{vocabularyFilters}{view==='base'&&<label className="search-box"><Search size={17}/><input aria-label="Поиск по базе" placeholder="Найти слово или перевод" value={search} onChange={e=>setSearch(e.target.value)}/></label>}</div>
  {(view==='train'||view==='memory')&&<div className="practice-audio-controls" aria-label="Звук тренировки"><button type="button" role="switch" aria-label="Автоозвучка слов" aria-checked={audio.preferences.autoSpeak} onClick={()=>audio.setAutoSpeak(!audio.preferences.autoSpeak)}><span className="audio-control-icon">{audio.preferences.autoSpeak?<Volume2 size={21}/>:<VolumeX size={21}/>}</span><span>Автоозвучка слов</span><span className={'audio-switch '+(audio.preferences.autoSpeak?'on':'')}>{audio.preferences.autoSpeak?'Вкл.':'Выкл.'}</span></button><button type="button" role="switch" aria-label="Звуки ответов" aria-checked={audio.preferences.feedback} onClick={()=>audio.setFeedback(!audio.preferences.feedback)}><span className="audio-control-icon">{audio.preferences.feedback?<Volume2 size={21}/>:<VolumeX size={21}/>}</span><span>Звуки ответов</span><span className={'audio-switch '+(audio.preferences.feedback?'on':'')}>{audio.preferences.feedback?'Вкл.':'Выкл.'}</span></button></div>}
  {view==='train'?<MixedPractice key={mode+':'+topic+':'+lessonId} mode={mode} topic={topic} lessonId={lessonId} audio={audio} availableCount={available.length} onSessionChange={setMixedActive} onBusyChange={setBusy} paused={editor!==false||importing}/>:view==='base'?<Panel><div className="section-heading"><h2>Ваш живой словарь</h2><Badge>{filtered.length} фраз</Badge></div><p className="small muted">Стартовая подборка — примеры для начала. Материалы ваших уроков добавляются отдельно, с указанием источника.</p>{filtered.length?filtered.map(c=><div className={'vocab-row '+(!c.enabled?'disabled-card':'')} key={c.id}><button className={'star-button '+(c.focused?'selected':'')} aria-label={'В фокус: '+c.es} onClick={()=>void run(()=>api('/cards/'+c.id,{focused:!c.focused},'PATCH'))}><Star size={18} fill={c.focused?'currentColor':'none'}/></button><div><strong lang="es">{c.es}</strong><small>{c.ru}</small><small className="source">{c.source}</small></div><div className="vocab-meta"><Badge>{c.topic}</Badge><span>{c.register==='vulgar'?'Грубое':c.register==='colloquial'?'Разговорное':'Нейтральное'}</span><span>Этап {c.stage} / 6</span></div><label className="check-label"><input type="checkbox" disabled={meta.role!=='teacher'} aria-label={'Практиковать '+c.es} checked={c.enabled} onChange={e=>void run(()=>api('/cards/'+c.id,{enabled:e.target.checked},'PATCH'))}/> Практиковать</label>{meta.role==='teacher'&&<button className="icon-btn" aria-label={'Редактировать '+c.es} onClick={()=>setEditor(c)}><PenLine size={17}/></button>}</div>):<Empty>Таких фраз пока нет. Попробуйте другой поиск.</Empty>}</Panel>:
  <AnkiPractice key={mode+':'+topic+':'+lessonId} mode={mode} topic={topic} lessonId={lessonId} audio={audio} availableCount={available.length} onSessionChange={setMixedActive} onBusyChange={setBusy} paused={editor!==false||importing}/>}</>}
  {editor!==false&&<CardEditor card={editor||undefined} close={()=>setEditor(false)}/>} {importing&&<CardImportModal close={()=>setImporting(false)}/>}</>;
}

export function CardEditor({card,close,startWithList=false}:{card?:Card;close:()=>void;startWithList?:boolean}){
  const {api,meta,run,notify}=useApp();const [bulk,setBulk]=useState(startWithList);const [p,setP]=useState({es:card?.es||'',ru:card?.ru||'',topic:card?.topic||'Повседневное',type:card?.type||'word',register:card?.register||'neutral',source:card?.source||'Добавлено преподавателем',imageUrl:card?.imageUrl||'',examples:card?.examples||[{es:'',ru:'',tense:''}]});const [busy,setBusy]=useState(false),[generating,setGenerating]=useState(false);
  if(!card&&bulk)return <CardImportModal topicMode close={close} back={()=>setBulk(false)}/>;
  return <Modal title={card?'Редактировать карточку':'Новая фраза в вашем испанском'} close={close} wide>{!card&&<div className="pills"><button className="active" type="button">По одному</button><button type="button" onClick={()=>setBulk(true)}>Списком по теме</button></div>}<form className="form" onSubmit={async e=>{e.preventDefault();setBusy(true);const r=await run(()=>api('/cards'+(card?'/'+card.id:''),{...p,examples:p.examples.filter(e=>e.es.trim())},card?'PATCH':'POST'),card?'Карточка обновлена':'Фраза добавлена');setBusy(false);if(r)close();}}><Field label="Слово, фраза или конструкция на испанском"><div className="inline-input"><input lang="es" value={p.es} onChange={e=>setP({...p,es:e.target.value})} required/><Button secondary disabled={!p.es.trim()||generating||!meta.ai} onClick={async()=>{setGenerating(true);try{const c=await api<typeof p>('/ai/quick-card',{es:p.es});setP({...c,imageUrl:c.imageUrl||''});}catch(e){notify((e as Error).message);}setGenerating(false);}}><Sparkles size={16}/>{generating?'Готовим…':'Дополнить с ИИ'}</Button></div></Field>{!meta.ai&&<small className="muted">Пока Claude не подключён, заполните перевод и пример вручную.</small>}<Field label="Перевод на русский"><input value={p.ru} onChange={e=>setP({...p,ru:e.target.value})} required/></Field><div className="form-row"><Field label="Тема"><input value={p.topic} onChange={e=>setP({...p,topic:e.target.value})} required/></Field><Field label="Тип карточки"><select value={p.type} onChange={e=>setP({...p,type:e.target.value as typeof p.type})}><option value="word">Слово</option><option value="chunk">Готовая фраза</option><option value="construction">Конструкция с пропуском</option></select></Field><Field label="Регистр"><select value={p.register} onChange={e=>setP({...p,register:e.target.value as typeof p.register})}><option value="neutral">Нейтральное</option><option value="colloquial">Разговорное</option><option value="vulgar">Грубое</option></select></Field></div><Field label="Картинка · ссылка HTTPS, необязательно"><input type="url" value={p.imageUrl} onChange={e=>setP({...p,imageUrl:e.target.value})} placeholder="https://…"/></Field><Field label="Источник · урок, фрагмент, реплика"><input value={p.source} onChange={e=>setP({...p,source:e.target.value})}/></Field>{p.examples.map((ex,i)=><div className="example-editor" key={i}><Field label={'Время примера '+(i+1)}><select value={ex.tense||''} onChange={e=>setP({...p,examples:p.examples.map((v,j)=>j===i?{...v,tense:e.target.value}:v)})}><option value="">Из материалов · без указания времени</option>{ex.tense&&!(ex.tense in exampleTenseNames)&&<option value={ex.tense}>{ex.tense}</option>}{Object.entries(exampleTenseNames).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></Field><div className="form-row"><Field label={'Пример '+(i+1)+' · на испанском'}><textarea value={ex.es} onChange={e=>setP({...p,examples:p.examples.map((v,j)=>j===i?{...v,es:e.target.value}:v)})}/></Field><Field label="Перевод примера"><textarea value={ex.ru} onChange={e=>setP({...p,examples:p.examples.map((v,j)=>j===i?{...v,ru:e.target.value}:v)})}/></Field></div></div>)}<button type="button" className="text-link" onClick={()=>setP({...p,examples:[...p.examples,{es:'',ru:'',tense:''}]})}><Plus size={15}/> Ещё пример</button><div className="form-actions"><Button type="submit" disabled={busy}>{busy?'Сохраняем…':'Сохранить карточку'}</Button><Button secondary onClick={close}>Отмена</Button></div></form></Modal>;
}
