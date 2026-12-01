import {ankiSchedule} from './anki-schedule';
import type {Card,Example} from './types';

export const phraseRatings=['again','good','easy'] as const;
export type PhraseRating=typeof phraseRatings[number];
export const phraseRatingNames:Record<PhraseRating,string>={again:'Очень сложно',good:'Нормально',easy:'Легко'};
export interface PhraseReview{
  seen:number;
  stage:number;
  ankiLearning:boolean;
  ankiStep:number;
  due:string;
  rating:PhraseRating;
  requestId:string;
}
export interface ReviewPhrase extends Example{key:string}

export function phraseDeck(cards:Card[],level:string){
  const pairs=new Map<string,ReviewPhrase>();
  for(const card of cards){
    if(!card.enabled)continue;
    const examples=card.examples.filter(example=>!example.level||example.level===level);
    if(card.type==='chunk')examples.push(card);
    for(const {es,ru} of examples){
      if(es.trim()&&ru.trim()){
        const key=JSON.stringify([ru,es].map(text=>text.normalize('NFC').trim().toLowerCase().replace(/\s+/g,' ')));
        pairs.set(key,{key,es,ru});
      }
    }
  }
  return pairs;
}

export function phraseSchedule(previous:PhraseReview|undefined,rating:PhraseRating){
  return ankiSchedule(previous??{seen:0,stage:0},rating);
}

export function phraseQueue(deck:ReviewPhrase[],reviews:Record<string,PhraseReview>,now:number){
  const due=deck.filter(({key})=>reviews[key]&&Date.parse(reviews[key].due)<=now)
    .sort((a,b)=>Date.parse(reviews[a.key].due)-Date.parse(reviews[b.key].due));
  return [...due,...deck.filter(({key})=>!reviews[key])].slice(0,20);
}

export function phraseCategory(review?:PhraseReview){
  if(!review)return 'new';
  if(review.rating==='again')return 'difficult';
  return review.stage>=3?'learned':'learning';
}
