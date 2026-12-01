import {useState} from 'react';
import {useApp} from './context';
import {phraseCategory,phraseDeck,type ReviewPhrase} from './phrase-review';
import {Button,Panel} from './ui';

const categories={
  learned:'Хорошо запомнены',
  learning:'Ещё закрепляются',
  difficult:'Даются сложно',
  new:'Ещё не просмотрены'
} as const;

export function PhraseProgress(){
  const {state,meta,go}=useApp();
  const [open,setOpen]=useState<keyof typeof categories>();
  const deck=[...phraseDeck(state.cards,meta.student.level).values()];
  const reviews=state.phraseReviews??{};
  const groups:Record<keyof typeof categories,ReviewPhrase[]>={learned:[],learning:[],difficult:[],new:[]};
  for(const phrase of deck)groups[phraseCategory(reviews[phrase.key])].push(phrase);
  const learned=groups.learned.length;
  const reviewed=deck.length-groups.new.length;
  return <Panel className="phrase-progress">
    <div className="section-heading">
      <h2>Практика целых фраз</h2>
      <Button secondary onClick={()=>go('cards',{view:'phrases'})}>Потренировать фразы</Button>
    </div>
    <p>Оценено <strong>{reviewed} из {deck.length}</strong>. Ещё предстоит закрепить <strong>{deck.length-learned}</strong>.</p>
    <div className="phrase-progress-groups">
      {(Object.keys(categories) as (keyof typeof categories)[]).map(key=><section key={key}>
        <button type="button" className="text-link" aria-expanded={open===key}
          disabled={!groups[key].length} onClick={()=>setOpen(open===key?undefined:key)}>
          {categories[key]} <strong>{groups[key].length}</strong>
        </button>
        {open===key&&<ul>{groups[key].map(phrase=><li key={phrase.key}><span lang="es">{phrase.es}</span> — {phrase.ru}</li>)}</ul>}
      </section>)}
    </div>
  </Panel>;
}
