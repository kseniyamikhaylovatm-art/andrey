import {existsSync,readFileSync} from 'node:fs';
import {test,expect,dismissBalanceReminder,dismissMonthlyPrompts} from './fixtures';
import type {Bank} from '../../server/diagnostics/placement-engine';

test.use({baseURL:'http://127.0.0.1:3101'});
const path=new URL('../../server/diagnostics/private-placement/PLACEMENT_BANK.json',import.meta.url);
const root='/api/diagnostics/placement';

test('placement v2 exposes seven routes, resumes and reports only after 24 responses',async({page,browser})=>{
  test.skip(process.env.DIAGNOSTICS_PILOT_ENABLED!=='true'||!existsSync(path),'Requires pilot and private banks.');
  const bank=JSON.parse(readFileSync(path,'utf8')) as Bank;
  expect((await page.request.post('/api/login',{data:{code:'teacher-browser-code-for-tests'}})).ok()).toBe(true);
  const a=await (await page.request.post('/api/students',{data:{name:'Тест уровня',level:'B1'}})).json();
  const b=await (await page.request.post('/api/students',{data:{name:'Другой ученик',level:'A1'}})).json();
  const context=await browser.newContext({baseURL:'http://127.0.0.1:3101'});
  const other=await browser.newContext({baseURL:'http://127.0.0.1:3101'});
  try{
    const learner=await context.newPage();
    await dismissBalanceReminder(learner);await dismissMonthlyPrompts(learner);
    expect((await learner.request.post('/api/login',{data:{code:a.code}})).ok()).toBe(true);
    expect((await other.request.post('/api/login',{data:{code:b.code}})).ok()).toBe(true);
    await learner.goto('/#diagnostics');
    await learner.getByRole('button',{name:'Открыть тест на уровень'}).click();
    await expect(learner.getByText(/7–72 минуты/)).toBeVisible();
    await learner.getByRole('button',{name:'Начать общий тест'}).click();
    await expect(learner.getByText('Блок A1 · вопрос 1 из 24')).toBeVisible();
    const id=new URLSearchParams(new URL(learner.url()).hash.split('?')[1]).get('id');
    const endpoint=root+'/attempts/'+id;
    expect((await other.request.get(endpoint)).status()).toBe(404);
    expect((await learner.request.get('/server/diagnostics/private-placement/PLACEMENT_BANK.json')).status()).toBe(403);
    for(const [index,item] of bank.items.filter(i=>i.level==='A1').entries()){
      const data={itemId:item.id,optionId:item.correct_option_id,bankVersion:bank.version};
      const response=await learner.request.post(endpoint+'/responses',{data});
      expect(response.ok()).toBe(true);
      const value=await response.json();
      expect(value.result).toBeNull();
      expect(JSON.stringify(value)).not.toMatch(/correct_option_id|correct_text/);
      if(index===0){
        expect((await (await learner.request.post(endpoint+'/responses',{data})).json()).question.index).toBe(1);
        await learner.reload();
        await expect(learner.getByText('Блок A1 · вопрос 2 из 24')).toBeVisible();
        await learner.getByRole('button',{name:'Пауза'}).click();
        await learner.getByRole('button',{name:'Продолжить',exact:true}).click();
        await expect(learner.getByText('Блок A1 · вопрос 2 из 24')).toBeVisible();
      }
      if(index===23)expect(value.question).toMatchObject({level:'A2',index:0});
    }
    await learner.goto('/#diagnostics?view=placement');
    for(const level of bank.levels){
      await learner.getByRole('button',{name:level,exact:true}).click();
      await expect(learner.getByText(/24 задания · примерно 7–12 минут/)).toBeVisible();
      await learner.getByRole('button',{name:'Начать тест '+level,exact:true}).click();
      await expect(learner.getByText(`Блок ${level} · вопрос 1 из 24`)).toBeVisible();
      if(level!=='C2')await learner.getByRole('button',{name:'Пауза'}).click();
    }
    const c2Id=new URLSearchParams(new URL(learner.url()).hash.split('?')[1]).get('id');
    for(let index=0;index<24;index++){
      await expect(learner.getByText(`Блок C2 · вопрос ${index+1} из 24`)).toBeVisible();
      await learner.getByRole('button',{name:'No sé',exact:true}).click();
    }
    await expect(learner.getByRole('heading',{name:'Проверка C2 · Критерии блока пока не выполнены'})).toBeVisible();
    const result=await (await learner.request.get(root+'/attempts/'+c2Id)).json();
    expect(result.result).toMatchObject({estimate:null,decision:'stop',ceiling:true});
    const history=await (await learner.request.get(root+'/history')).json();
    expect(history).toHaveLength(7);
    expect(history.find((row:{id:string})=>row.id===id)).toBeTruthy();
    const teacherHistory=await (await page.request.get(root+'/history',{headers:{'X-Student-Id':a.student.id}})).json();
    expect(teacherHistory).toHaveLength(7);
    expect(teacherHistory.every((row:{readOnly:boolean})=>row.readOnly)).toBe(true);
  }finally{await context.close();await other.close();}
});
