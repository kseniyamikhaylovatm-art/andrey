import {useEffect,useRef,useState} from 'react';
import {ArrowRight,Eye} from 'lucide-react';
import {shuffle} from './practice-choices';
import {intervalLabel} from './anki-schedule';
import {useApp} from './context';
import {phraseDeck,phraseQueue,phraseRatingNames,phraseRatings,phraseSchedule,type PhraseRating,type PhraseReview,type ReviewPhrase} from './phrase-review';
import type {Card} from './types';
import {Button,Empty,Panel,Sound} from './ui';

export function PhrasePractice({cards}:{cards:Card[]}){
  const {meta,state,api,run,notify,refresh}=useApp();
  const [session,setSession]=useState<ReviewPhrase[]>([]);
  const [index,setIndex]=useState(0);
  const [shown,setShown]=useState(false);
  const [saved,setSaved]=useState(false);
  const [busy,setBusy]=useState(false);
  const [failed,setFailed]=useState(false);
  const request=useRef<{requestId:string;seen:number;rating:PhraseRating}|null>(null);
  const saving=useRef(false);
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{
    const timer=setInterval(()=>setNow(Date.now()),30000);
    return ()=>clearInterval(timer);
  },[]);
  const reviews=state.phraseReviews??{};
  const deck=[...phraseDeck(cards,meta.student.level).values()];
  const queue=phraseQueue(deck,reviews,now);
  const phrase=session[index];

  function next(){
    request.current=null;
    setShown(false);
    setSaved(false);
    setFailed(false);
    setIndex(index+1);
  }

  async function rate(rating:PhraseRating){
    if(!phrase||!shown||saved||saving.current)return;
    saving.current=true;
    setBusy(true);
    request.current??={requestId:crypto.randomUUID(),seen:reviews[phrase.key]?.seen??0,rating};
    try{
      const result=await run(()=>api<PhraseReview>('/phrases/review',{key:phrase.key,...request.current}));
      if(result)setSaved(true);
      setFailed(!result);
    }finally{
      saving.current=false;
      setBusy(false);
    }
  }

  async function refreshQueue(){
    try{
      await refresh();
      request.current=null;
      setSession([]);
      setIndex(0);
      setShown(false);
      setSaved(false);
      setFailed(false);
      setNow(Date.now());
    }catch(error){notify((error as Error).message);}
  }
  if(!phrase)return <Panel className="practice-start">
    <h2>{session.length?'Практика завершена':'Практика целых фраз'}</h2>
    {session.length>0&&<p>Карточек оценено: {session.length}</p>}
    {queue.length>0&&<Button onClick={()=>{setSession(phraseQueue(shuffle(deck),reviews,Date.now()));setIndex(0);}}>
      {session.length?'Продолжить практику':'Начать практику'} <ArrowRight size={18}/>
    </Button>}
    {!queue.length&&<Empty>{deck.length?'Сейчас нет карточек к повторению. Карточки появятся снова, когда подойдёт срок повторения.':'В этой подборке нет фраз или примеров с русским переводом.'}</Empty>}
  </Panel>;

  return <div className="practice-layout memory-layout">
    <Panel className="practice-card anki-card">
      <div className="section-heading"><strong>Практика целых фраз</strong><span className="small muted">{index+1} / {session.length}</span></div>
      <div className="flashcard-word">
        <small>СКАЖИТЕ ПО-ИСПАНСКИ</small>
        <h2 lang="ru">{phrase.ru}</h2>
      </div>
      <div className="recall-hint">
        {shown?<div className="recall-reveal">
          <p className="recall-translation" lang="es" role="status">{phrase.es}</p>
          <Sound text={phrase.es} notify={notify}/>
          {!saved&&<><p>Насколько хорошо удалось вспомнить?</p>
            <div className="anki-ratings">
              {phraseRatings.map(rating=><button type="button" className={'anki-rating anki-'+rating} key={rating}
                disabled={busy||(request.current!==null&&request.current.rating!==rating)} onClick={()=>void rate(rating)}>
                <strong>{phraseRatingNames[rating]}</strong>
                <small>через {intervalLabel(phraseSchedule(reviews[phrase.key],rating).delay)}</small>
              </button>)}
            </div>
          </>}
          {failed&&<Button secondary disabled={busy} onClick={()=>{void refreshQueue();}}>Обновить подборку</Button>}
          {saved&&<p role="status">Оценка сохранена.</p>}
          <Button disabled={!saved} onClick={next}>
            {index+1===session.length?'Завершить':'Следующая фраза'} <ArrowRight size={18}/>
          </Button>
        </div>:<Button secondary onClick={()=>setShown(true)}><Eye size={19}/> Показать ответ</Button>}
      </div>
    </Panel>
  </div>;
}
