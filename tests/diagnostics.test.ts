import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {Store} from '../server/store.js';
import {createApp} from '../server/app.js';
import {DiagnosticsStore} from '../server/diagnostics/store.js';
import {pronunciationWav,validateTextRating} from '../server/diagnostics/providers.js';

test('pilot authorization, assignments, draft protection, idempotency, reports and restart',async()=>{
  const flags=['DIAGNOSTICS_ENABLED','DIAGNOSTICS_PILOT_ENABLED','TEACHER_ACCESS_CODE'] as const;
  const previous=flags.map(flag=>process.env[flag]);
  process.env.DIAGNOSTICS_ENABLED='true';process.env.DIAGNOSTICS_PILOT_ENABLED='true';process.env.TEACHER_ACCESS_CODE='diagnostics-fixture-code';
  const dir=mkdtempSync(join(tmpdir(),'diag-test-'));
  let store=new Store(dir);
  const a=store.createStudent('Ana','A1'),b=store.createStudent('Bea','A1');
  const app=createApp(store).listen(0,'127.0.0.1');
  await new Promise<void>(resolve=>app.once('listening',resolve));
  const port=(app.address() as {port:number}).port;
  async function send(path:string,cookie?:string,body?:unknown,student?:string,method?:string){
    const headers:Record<string,string>={};
    if(cookie)headers.cookie=cookie;
    if(student)headers['x-student-id']=student;
    if(body!==undefined)headers['content-type']='application/json';
    const response=await fetch('http://127.0.0.1:'+port+'/api'+path,{method:method??(body===undefined?'GET':'POST'),headers,
      body:body===undefined?undefined:JSON.stringify(body)});
    return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
  }
  try{
    const teacher=(await send('/login',undefined,{code:process.env.TEACHER_ACCESS_CODE})).cookie;
    const pupil=(await send('/login',undefined,{code:a.code})).cookie;
    const other=(await send('/login',undefined,{code:b.code})).cookie;
    const oldPlacement={id:randomUUID(),finished:true,blocks:[{levelIndex:0,answers:Array(8).fill(null)}]};
    const oldRow=JSON.stringify(oldPlacement);
    store.db.prepare('INSERT INTO placement_v1 VALUES (?,?,?,?)').run(oldPlacement.id,a.student.id,'student',oldRow);
    const placementRoot='/diagnostics/placement';
    assert.deepEqual((await send(placementRoot+'/history',pupil)).body,[{
      id:oldPlacement.id,mode:'general',target:null,finished:true,bankVersion:'v1',readOnly:true,
    }]);
    assert.deepEqual((await send(placementRoot+'/attempts/'+oldPlacement.id,pupil)).body.result.blocks,[{
      level:'A1',correct:0,total:8,passed:false,
    }]);
    assert.equal((await send(placementRoot+'/attempts/'+oldPlacement.id,other)).status,404);
    assert.deepEqual((await send(placementRoot+'/history',teacher,undefined,a.student.id)).body[0].readOnly,true);
    assert.equal((store.db.prepare('SELECT json FROM placement_v1 WHERE id=?').get(oldPlacement.id) as {json:string}).json,oldRow);
    assert.equal((await send('/diagnostics/bank',pupil)).status,403);
    const bank=await send('/diagnostics/bank',teacher);
    assert.equal(bank.body.length,72);
    assert.ok(bank.body.every((row:{status:string})=>row.status==='draft'));
    const options=(await send('/diagnostics/catalog',pupil)).body.options;
    assert.ok(!options.some((row:{skill:string})=>row.skill==='REA'));
    assert.equal((await send('/diagnostics/attempts',pupil,{modules:['REA'],level:'A1'})).status,409);
    assert.ok(!options.some((row:{skill:string})=>row.skill==='DIA'||row.skill==='LIS'));
    const form={modules:['GRM'],level:'A1'};
    const selfTest=await send('/diagnostics/attempts',pupil,form);
    assert.equal(selfTest.status,201);
    assert.equal(selfTest.body.preview,false);
    assert.equal((await send('/diagnostics/assignments',teacher,form,a.student.id)).status,409);
    await send('/diagnostics/attempts/'+selfTest.body.id,pupil,undefined,undefined,'DELETE');
    const preview=await send('/diagnostics/attempts',teacher,form,a.student.id);
    assert.equal(preview.status,201);
    assert.equal(preview.body.preview,true);
    const previewPath='/diagnostics/attempts/'+preview.body.id;
    assert.equal((await send(previewPath,pupil)).status,404);
    assert.equal((await send('/diagnostics/history',pupil)).body.length,0);
    assert.equal((await send(previewPath+'/responses',teacher,
      {slot:0,requestId:randomUUID(),status:'answered',text:'pequeñas'},a.student.id)).status,200);
    assert.equal((await send('/diagnostics/reports/'+preview.body.id,pupil)).status,404);

    const item=bank.body.find((row:{item:{id:string}})=>row.item.id==='GRM-A1-043').item;
    assert.equal((await send('/diagnostics/bank/'+item.id+'/1',teacher,{status:'pilot',reviewed:true},undefined,'PATCH')).status,200);
    const assigned=await send('/diagnostics/assignments',teacher,form,a.student.id);
    assert.equal(assigned.status,201);
    const base='/diagnostics/attempts/'+assigned.body.id;
    assert.equal((await send(base,other)).status,404);
    assert.equal((await send('/diagnostics/attempts',pupil,form,b.student.id)).status,403);
    const started=await send(base+'/transition',pupil,{action:'resume'});
    assert.equal(started.status,200);
    assert.ok(!JSON.stringify(started.body).includes('answer_key'));
    assert.equal(started.body.current.slot,0);
    await send(base+'/transition',pupil,{action:'pause'});
    assert.equal((await send(base,pupil)).body.current,null);
    assert.deepEqual((await send(base+'/transition',pupil,{action:'resume'})).body.current,started.body.current);
    const payload={slot:0,requestId:randomUUID(),status:'answered',text:'pequeñas'};
    assert.equal((await send(base+'/responses',pupil,payload)).status,200);
    assert.equal((await send(base+'/responses',pupil,payload)).status,200);
    const reportPath='/diagnostics/reports/'+assigned.body.id;
    assert.equal((await send(reportPath,other)).status,404);
    const report=await send(reportPath,pupil);
    assert.equal(report.body.measurementStatus,'uncalibrated');
    assert.equal(report.body.evidence.length,1);
    assert.equal(report.body.evidence[0].score,1);
    assert.equal(report.body.results.find((x:{skill:string})=>x.skill==='GRM').status,'insufficient');
    assert.ok(!JSON.stringify(report.body).includes('answer_key'));
    const lis=bank.body.find((row:{item:{id:string}})=>row.item.id==='LIS-A1-013').item;
    const lisPath='/diagnostics/bank/'+lis.id+'/1';
    assert.equal((await send(lisPath,teacher,{status:'pilot',reviewed:true},undefined,'PATCH')).status,400);
    const wav=Buffer.alloc(46);
    wav.write('RIFF',0);wav.writeUInt32LE(38,4);wav.write('WAVEfmt ',8);
    wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
    wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);
    wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(2,40);
    const audio={mime:'audio/wav',data:wav.toString('base64')};
    assert.throws(()=>pronunciationWav(audio));
    const testWav=Buffer.from(wav);testWav.writeUInt32LE(16000,24);testWav.writeUInt32LE(32000,28);
    assert.deepEqual(pronunciationWav({...audio,data:testWav.toString('base64')}),testWav);
    assert.equal((await send(lisPath,teacher,{audio},undefined,'PATCH')).status,200);
    assert.equal((await send(lisPath,teacher,{status:'pilot',reviewed:true},undefined,'PATCH')).status,200);
    const listening=await send('/diagnostics/attempts',pupil,{modules:['LIS'],level:'A1'});
    const listenPath='/diagnostics/attempts/'+listening.body.id;
    assert.ok(!JSON.stringify((await send(listenPath,pupil)).body).includes('private_script_es'));
    assert.equal((await send(listenPath+'/play',other,{slot:0})).status,404);
    assert.equal((await send(listenPath+'/play',pupil,{slot:0})).body.replayed,1);
    assert.equal((await send(listenPath,pupil)).body.current.replayed,1);
    assert.equal((await send(listenPath+'/play',pupil,{slot:0})).body.replayed,2);
    assert.equal((await send(listenPath+'/play',pupil,{slot:0})).status,409);

    const draft=bank.body.find((row:{item:{skill:string;target_level_hint:string}})=>row.item.skill==='DIA'&&row.item.target_level_hint==='A1').item;
    const states=['OPEN','GOAL','CONSTRAINT','OPTIONS','CONFIRM'];
    draft.scenario.turns=states.map(state=>({state,prompt_es:'Examinador '+state}));
    draft.rubric.requires_local_anchors=false;
    draft.rubric.anchors=Object.fromEntries(draft.rubric.criterion_ids.map((id:string)=>[id,['a','b','c','d']]));
    const edited=await send('/diagnostics/bank',teacher,draft);
    assert.equal(edited.status,201);
    const dialogueBank='/diagnostics/bank/'+draft.id+'/2';
    for(let turn=0;turn<states.length;turn++)assert.equal((await send(dialogueBank,teacher,{turn,audio},undefined,'PATCH')).status,200);
    assert.equal((await send(dialogueBank,teacher,{status:'pilot',reviewed:true},undefined,'PATCH')).status,200);
    const dialog=await send('/diagnostics/attempts',pupil,{modules:['DIA'],level:'A1'});
    const dialogPath='/diagnostics/attempts/'+dialog.body.id;
    assert.equal(dialog.body.total,5);
    assert.ok(!JSON.stringify((await send(dialogPath,pupil)).body).includes('Examinador'));
    for(let slot=0;slot<5;slot++){
      assert.equal((await send(dialogPath+'/play',pupil,{slot})).status,200);
      assert.equal((await send(dialogPath+'/responses',pupil,{slot,requestId:randomUUID(),status:'answered',audio,consent:true})).status,200);
    }
    const dialogueReport='/diagnostics/reports/'+dialog.body.id;
    assert.equal((await send(dialogueReport+'/recordings/0',other)).status,404);
    assert.equal((await send(dialogueReport+'/recordings/0',pupil)).status,200);
    for(let slot=0;slot<5;slot++){
      const review={slot,reason:'Criterio verificado.',criteria:Object.fromEntries(draft.rubric.criterion_ids.map((id:string)=>[id,2]))};
      assert.equal((await send(dialogueReport+'/reviews',teacher,review,a.student.id)).status,200);
    }
    const reviewed=await send(dialogueReport,pupil);
    assert.equal(reviewed.body.results.find((x:{skill:string})=>x.skill==='DIA').observed,1);
    await new Promise<void>(resolve=>app.close(()=>resolve()));
    store.close();
    store=new Store(dir);
    assert.equal(new DiagnosticsStore(store.db).attempt(a.student.id,assigned.body.id).answers.length,1);
  }finally{
    if(app.listening)await new Promise<void>(resolve=>app.close(()=>resolve()));
    store.close();rmSync(dir,{recursive:true});
    flags.forEach((flag,index)=>{if(previous[index]===undefined)delete process.env[flag];else process.env[flag]=previous[index];});
  }
});

test('rejects invented evidence and validates Unicode offsets',()=>{
  const result={status:'scored',criteria:[{id:'WRI.task',status:'observed',score:2,opportunity:true,
    evidence:[{start:1,end:3,quote:'Sí'}],reason:'Datos comprensibles.'}]};
  assert.equal(validateTextRating(result,['WRI.task'],'🙂Sí').criteria[0].score,2);
  assert.throws(()=>validateTextRating(result,['WRI.task'],'🙂No'));
  assert.throws(()=>validateTextRating({...result,level:'C2'},['WRI.task'],'🙂Sí'));
});
