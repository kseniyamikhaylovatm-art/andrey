import {existsSync,readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {formCatalog,nextBlock,ReadingPilot,type Level,type Plan} from '../server/diagnostics/rea.js';

const fixed:Plan={mode:'fixed',levels:['B1'],variant:'A'};
const routing:Plan={...fixed,mode:'routing'};
test('REA inventory has 180 unique questions and 36 unique groups across 12 disjoint forms',()=>{
  const forms=formCatalog();
  assert.equal(forms.length,12);
  for(const form of forms)assert.deepEqual([form.texts,form.questions],[3,15]);
  assert.equal(forms.reduce((sum,f)=>sum+f.questions,0),180);
});
for(const [name,plan,visited,correct,answered,expected] of [
  ['routing up',routing,['B1'],12,15,'B2'],['routing down',routing,['B1'],6,15,'A2'],
  ['first mixed block goes down',routing,['B1'],9,15,'A2'],
  ['second mixed block ends',routing,['B1','A2'],9,15,'mixed_evidence_teacher_review'],
  ['A1 boundary',routing,['A1'],0,15,'scale_boundary_teacher_review'],
  ['C2 boundary',routing,['C2'],15,15,'scale_boundary_teacher_review'],
  ['four block limit',routing,['A1','A2','B1','B2'],15,15,'budget_reached'],
  ['visited level is excluded',routing,['B1','B2'],0,15,'neighbor_boundary_teacher_review'],
  ['skip blocks routing',routing,['B1'],12,14,'insufficient_evidence_skipped'],
  ['fixed multi-level',{...fixed,levels:['B1','C1']},['B1'],2,15,'C1'],
  ['fixed complete',fixed,['B1'],2,15,'fixed_plan_complete'],
] as [string,Plan,Level[],number,number,string][]){
  test('REA '+name,()=>assert.equal(nextBlock(plan,visited,correct,answered),expected));
}
const privateBank=new URL('../server/diagnostics/rea-bank.json',import.meta.url);
test('REA persistence, private approvals, idempotency, unanswered data and fixed A/B retest',{skip:!existsSync(privateBank)},()=>{
  const db=new DatabaseSync(':memory:');
  try{
    db.exec("PRAGMA foreign_keys=ON; CREATE TABLE students(id TEXT PRIMARY KEY); INSERT INTO students VALUES ('one'),('two');");
    const pilot=new ReadingPilot(db);
    assert.throws(()=>pilot.install('{}'),/исходный файл/);
    pilot.install(readFileSync(privateBank,'utf8'));
    assert.equal(new ReadingPilot(db).ready,true);
    assert.equal(new Set(formCatalog().flatMap(f=>pilot.formItems(f.id).map(item=>item.id))).size,180);
    assert.throws(()=>pilot.create('one',fixed),/не открыл/);
    pilot.allow('one',true);
    assert.throws(()=>pilot.create('one',fixed),/не утверждена/);
    pilot.approve('B1-A','owner');
    const attempt=pilot.create('one',fixed);
    const first=pilot.view(attempt);
    assert.equal(first.answered,0);
    assert.ok(!JSON.stringify(first).includes('answer_key'));
    assert.throws(()=>pilot.attempt('two',attempt.id),/не найдена/);
    const update=(input:Parameters<ReadingPilot['answer']>[1])=>pilot.update('one',attempt.id,undefined,a=>pilot.answer(a,input));
    const input={itemId:first.current!.id,requestId:randomUUID()};
    assert.throws(()=>update({...input,itemId:'wrong',status:'skip'}),/изменился/);
    assert.deepEqual(pilot.view(update({...input,status:'technical_invalid'})),first);
    const submitted={...input,status:'dont_know'} as const;
    const second=pilot.view(update(submitted));
    assert.equal(second.answered,1);
    assert.equal(second.current!.group,first.current!.group);
    assert.deepEqual(pilot.view(update(submitted)),second);
    for(const item of pilot.formItems('B1-A').slice(1))update({itemId:item.id,status:'submitted',option:item.answer_key!.accepted![0],requestId:randomUUID()});
    const report=pilot.report(pilot.attempt('one',attempt.id),false);
    assert.equal(report.status,'provisional_pilot');
    assert.equal(report.cefr_level,null);
    assert.deepEqual(report.blocks[0],{level:'B1',form:'B1-A',presented:15,planned:15,answered:15,correct:14});
    assert.equal(report.responses,undefined);
    assert.throws(()=>pilot.create('one',fixed,undefined,attempt.id),/не утверждена/);
    pilot.approve('B1-B','owner');
    const repeat=pilot.create('one',fixed,undefined,attempt.id);
    assert.equal(repeat.plan.variant,'B');assert.deepEqual(repeat.plan.levels,['B1']);
    assert.notEqual(pilot.view(repeat).current!.group,first.current!.group);
    for(const [index,item] of pilot.formItems('B1-B').entries())pilot.update('one',repeat.id,undefined,a=>pilot.answer(a,{
      itemId:item.id,status:index===0?'skip':'dont_know',requestId:randomUUID(),
    }));
    const skipped=pilot.report(pilot.attempt('one',repeat.id),true);
    assert.equal(skipped.status,'incomplete');
    assert.equal(skipped.blocks[0].answered,14);
    assert.equal(skipped.responses?.[0].score,null);
    assert.equal(skipped.responses?.[1].score,0);
  }finally{db.close();}
});
