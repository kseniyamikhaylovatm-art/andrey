import {test,expect,dismissBalanceReminder,dismissMonthlyPrompts} from './fixtures';
import {placementBank} from '../../server/diagnostics/placement-bank';

test.use({baseURL:'http://127.0.0.1:3101'});

test('level test starts at A1, advances without feedback and gives the result at the end',async({page,browser},testInfo)=>{
  test.skip(process.env.DIAGNOSTICS_PILOT_ENABLED!=='true','Run with the diagnostic pilot flags.');
  expect((await page.request.post('/api/login',{data:{code:'teacher-browser-code-for-tests'}})).ok()).toBe(true);
  const created=await (await page.request.post('/api/students',{data:{name:'Тест уровня',level:'B1'}})).json();
  const context=await browser.newContext({baseURL:'http://127.0.0.1:3101',viewport:{width:1360,height:850}});
  try{
    const learner=await context.newPage();
    await dismissBalanceReminder(learner);await dismissMonthlyPrompts(learner);
    expect((await learner.request.post('/api/login',{data:{code:created.code}})).ok()).toBe(true);
    await learner.goto('/#diagnostics');
    await learner.getByRole('button',{name:'Открыть тест на уровень'}).click();
    await learner.getByRole('button',{name:'Начать тест',exact:true}).click();
    await expect(learner.getByText('Блок A1 · вопрос 1 из 8')).toBeVisible();
    const id=new URLSearchParams(new URL(learner.url()).hash.split('?')[1]).get('id');
    const endpoint='/api/diagnostics/placement/attempts/'+id;
    const start=await (await learner.request.get(endpoint)).json();
    expect(start.question).toMatchObject({level:'A1',index:0});
    expect(start.question.correct).toBeUndefined();
    expect(start.result).toBeUndefined();
    await learner.screenshot({path:testInfo.outputPath('placement-question.png'),animations:'disabled'});
    for(const [index,q] of placementBank.A1.entries()){
      await expect(learner.getByText(`Блок A1 · вопрос ${index+1} из 8`)).toBeVisible();
      await learner.getByRole('radio',{name:q.options[q.correct],exact:true}).check();
      const answered=learner.waitForResponse(r=>r.url().endsWith(endpoint+'/answer'));
      await learner.getByRole('button',{name:'Ответить',exact:true}).click();
      const response=await (await answered).json();
      expect(response.result).toBeUndefined();
      expect(response.question.correct).toBeUndefined();
      if(index===0){
        await learner.reload();
        await expect(learner.getByText('Блок A1 · вопрос 2 из 8')).toBeVisible();
      }
    }
    for(let index=0;index<8;index++){
      await expect(learner.getByText(`Блок A2 · вопрос ${index+1} из 8`)).toBeVisible();
      await learner.getByRole('button',{name:'Не знаю',exact:true}).click();
    }
    await expect(learner.getByRole('heading',{name:'Ориентировочный уровень: A1'})).toBeVisible();
    await expect(learner.getByText('A1 · 8 из 8 · блок пройден')).toBeVisible();
    await learner.screenshot({path:testInfo.outputPath('placement-result.png'),animations:'disabled'});
  }finally{await context.close();}
});
