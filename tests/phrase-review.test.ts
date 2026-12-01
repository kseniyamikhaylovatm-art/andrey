import {test} from 'node:test';
import assert from 'node:assert/strict';
import {phraseCategory,phraseQueue,phraseSchedule,type PhraseReview} from '../src/phrase-review.js';

test('phrase ratings produce independent repeat times and queue due phrases before unseen ones',()=>{
  const now=Date.parse('2026-12-01T10:00:00Z');
  const deck=['easy','new','difficult'].map(key=>({key,es:key,ru:key}));
  const reviews:Record<string,PhraseReview>={};
  for(const [key,rating] of [['easy','easy'],['difficult','again']] as const){
    const schedule=phraseSchedule(undefined,rating);
    reviews[key]={seen:1,stage:schedule.stage,ankiLearning:schedule.learning,ankiStep:schedule.step,
      rating,requestId:key,due:new Date(now+schedule.delay).toISOString()};
  }
  assert.equal(phraseCategory(reviews.easy),'learned');
  assert.equal(phraseCategory(reviews.difficult),'difficult');
  assert.equal(phraseCategory(),'new');
  assert.equal(phraseSchedule(undefined,'good').delay,600000);
  assert.deepEqual(phraseQueue(deck,reviews,now).map(card=>card.key),['new']);
  assert.deepEqual(phraseQueue(deck,reviews,now+60000).map(card=>card.key),['difficult','new']);
  assert.equal(phraseQueue(Array.from({length:162},(_,i)=>({key:String(i),es:'es',ru:'ru'})),{},now).length,20);
});
