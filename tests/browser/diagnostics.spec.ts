import {existsSync,readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {test,expect,dismissBalanceReminder,dismissMonthlyPrompts} from './fixtures';

test.use({baseURL:'http://127.0.0.1:3101'});
const root='/api/diagnostics/reading';
const bankFile=fileURLToPath(new URL('../../server/diagnostics/rea-bank.json',import.meta.url));
const plan={mode:'fixed',levels:['B1'],variant:'A'};

test('closed REA pilot reviews, resumes, completes and repeats a 15-question form',async({page,browser})=>{
  test.skip(process.env.DIAGNOSTICS_PILOT_ENABLED!=='true'||!existsSync(bankFile),'Run with the diagnostic pilot flags and private REA bank.');
  expect((await page.request.post('/api/login',{data:{code:'teacher-browser-code-for-tests'}})).ok()).toBe(true);
  const created=await (await page.request.post('/api/students',{data:{name:'Пилот диагностики',level:'B1'}})).json();
  const other=await (await page.request.post('/api/students',{data:{name:'Другой ученик',level:'B1'}})).json();
  await page.goto('/');
  await page.locator('.student-card').filter({hasText:'Пилот диагностики'}).getByRole('button',{name:'Открыть кабинет'}).click();
  await page.getByRole('link',{name:'Диагностика'}).click();
  await page.getByRole('button',{name:'Открыть чтение'}).click();
  await page.getByLabel('Файл банка REA v0.2').setInputFiles(bankFile);
  await page.getByRole('button',{name:'Загрузить банк',exact:true}).click();
  await expect(page.getByRole('button',{name:'Пройти пробный тест'})).toBeDisabled();
  await page.getByLabel('Форма для проверки').selectOption('B1-A');
  await expect(page.getByRole('button',{name:'Утвердить для закрытого пилота'})).toBeDisabled();
  await page.getByRole('checkbox',{name:'Проверены все тексты, вопросы и ключи этой формы'}).check();
  await page.getByRole('button',{name:'Утвердить для закрытого пилота'}).click();
  await expect(page.getByRole('button',{name:'Пройти пробный тест'})).toBeEnabled();

  const context=await browser.newContext({baseURL:'http://127.0.0.1:3101',viewport:{width:390,height:844}});
  const otherContext=await browser.newContext({baseURL:'http://127.0.0.1:3101'});
  try{
    const learner=await context.newPage();
    await dismissBalanceReminder(learner);await dismissMonthlyPrompts(learner);
    expect((await learner.request.post('/api/login',{data:{code:created.code}})).ok()).toBe(true);
    expect((await learner.request.post(root+'/attempts',{data:plan})).status()).toBe(403);
    expect((await learner.request.get(root+'/forms/B1-A')).status()).toBe(403);
    expect((await learner.request.post(root+'/bank',{data:{bank:'{}'}})).status()).toBe(403);
    expect((await learner.request.get('/server/diagnostics/rea-bank.json')).status()).toBe(403);
    await page.getByRole('button',{name:'Открыть доступ этому ученику'}).click();
    await expect(page.getByRole('button',{name:'Закрыть доступ этому ученику'})).toBeVisible();
    expect((await learner.request.post(root+'/attempts',{data:{...plan,variant:'B'}})).status()).toBe(409);
    await learner.goto('/#diagnostics');
    await learner.getByRole('button',{name:'Открыть чтение'}).click();
    await learner.getByRole('button',{name:'Начать тест'}).click();
    await expect(learner.getByText('Блок 1 · B1 · вопрос 1 из 15')).toBeVisible();
    const id=new URLSearchParams(new URL(learner.url()).hash.split('?')[1]).get('id');
    const attempt=root+'/attempts/'+id;
    const running=await (await learner.request.get(attempt)).json();
    expect(JSON.stringify(running)).not.toMatch(/answer_key|accepted|"score"/);
    await otherContext.request.post('/api/login',{data:{code:other.code}});
    expect((await otherContext.request.get(attempt)).status()).toBe(404);
    await learner.getByRole('button',{name:'Технический сбой'}).click();
    await expect(learner.getByText('Блок 1 · B1 · вопрос 1 из 15')).toBeVisible();
    const bank=JSON.parse(readFileSync(bankFile,'utf8'));
    for(let i=1;i<=15;i++){
      if(i<=2){
        const {current}=await (await learner.request.get(attempt)).json();
        const key=bank.items.find((item:{id:string})=>item.id===current.id).answer_key.accepted[0];
        const chosen=current.options.find((item:{id:string})=>(item.id===key)===(i===2));
        await learner.getByRole('radio',{name:chosen.label,exact:true}).check();
        const response=learner.waitForResponse(r=>r.url().endsWith(attempt+'/actions')&&r.request().method()==='POST');
        await learner.getByRole('button',{name:'Ответить',exact:true}).click();
        const result=await (await response).json();
        expect(JSON.stringify(result)).not.toMatch(/answer_key|accepted|"score"|"correct"|"feedback"|"blocks"/);
        await expect(learner.getByText(/^(Правильно|Неправильно)$/)).toHaveCount(0);
      }else await learner.getByRole('button',{name:'Не знаю',exact:true}).click();
      if(i<15)await expect(learner.getByText(`Блок 1 · B1 · вопрос ${i+1} из 15`)).toBeVisible();
      if(i===1){
        await expect(learner.getByRole('heading',{name:running.current.title})).toBeVisible();
        await learner.getByRole('button',{name:'Пауза',exact:true}).click();
        await expect(learner.getByRole('heading',{name:'На паузе'})).toBeVisible();
        await learner.reload();
        await learner.getByRole('button',{name:'Возобновить'}).click();
        await expect(learner.getByText('Блок 1 · B1 · вопрос 2 из 15')).toBeVisible();
      }
      if(i===5)await expect(learner.getByRole('heading',{name:running.current.title})).toHaveCount(0);
    }
    await expect(learner.getByText('B1-A · 1 верных из 15 предъявленных · 15 ответов учтено')).toBeVisible();
    const report=await (await learner.request.get(attempt)).json();
    expect(report.cefr_level).toBeNull();
    expect(report.responses).toBeUndefined();
    const headers={'X-Student-Id':created.student.id};
    expect((await page.request.post(attempt+'/assessment',{headers,data:{level:'B1',reason:'Предварительное наблюдение по чтению.'}})).ok()).toBe(true);
    await learner.reload();
    await expect(learner.getByText('Предварительная оценка преподавателя: B1')).toBeVisible();
    expect((await page.request.post(root+'/forms/B1-B/approve',{headers,data:{reviewed:true}})).ok()).toBe(true);
    await learner.getByRole('button',{name:'Повторить на другой форме'}).click();
    await expect(learner.getByText('Блок 1 · B1 · вопрос 1 из 15')).toBeVisible();
    await expect(learner.getByRole('heading',{name:running.current.title})).toHaveCount(0);
    expect(await learner.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await learner.getByRole('button',{name:'Не знаю',exact:true}).click();
    await expect(learner.getByText('Блок 1 · B1 · вопрос 2 из 15')).toBeVisible();
    const repeatId=new URLSearchParams(new URL(learner.url()).hash.split('?')[1]).get('id');
    const finish=learner.waitForResponse(r=>r.url().endsWith('/attempts/'+repeatId+'/actions')&&r.request().method()==='POST');
    await learner.getByRole('button',{name:'Завершить досрочно'}).click();
    await expect(learner.getByRole('heading',{name:'Тест не завершён'})).toBeVisible();
    for(const response of [await finish,await learner.request.get(root+'/attempts/'+repeatId)]){
      const incomplete=await response.json();
      expect(incomplete.state).toBe('incomplete');
      expect(incomplete.blocks).toBeUndefined();
      expect(incomplete.micros).toBeUndefined();
    }
  }finally{await context.close();await otherContext.close();}
});

test('routing advances only after the fifteenth response to an approved next block',async({page})=>{
  test.skip(process.env.DIAGNOSTICS_PILOT_ENABLED!=='true'||!existsSync(bankFile),'Run with the diagnostic pilot flags and private REA bank.');
  expect((await page.request.post('/api/login',{data:{code:'teacher-browser-code-for-tests'}})).ok()).toBe(true);
  expect((await page.request.post(root+'/bank',{data:{bank:readFileSync(bankFile,'utf8')}})).ok()).toBe(true);
  for(const form of ['B1-A','A2-A']){
    expect((await page.request.post(root+'/forms/'+form+'/approve',{data:{reviewed:true}})).ok()).toBe(true);
  }
  let session=await (await page.request.post(root+'/attempts',{data:{...plan,mode:'routing'}})).json();
  const id=session.id;
  for(let i=0;i<14;i++){
    const response=await page.request.post(root+'/attempts/'+id+'/actions',{data:{
      action:'answer',status:'dont_know',itemId:session.current.id,requestId:crypto.randomUUID(),
    }});
    expect(response.ok()).toBe(true);
    session=await response.json();
    expect(session.block).toBe(1);
  }
  await page.addInitScript(()=>sessionStorage.setItem('mi:selected-student','legacy'));
  await page.goto('/#diagnostics?view=reading&id='+id);
  await expect(page.getByText('Блок 1 · B1 · вопрос 15 из 15')).toBeVisible();
  await page.getByRole('button',{name:'Не знаю',exact:true}).click();
  await expect(page.getByText('Блок 2 · A2 · вопрос 1 из 15')).toBeVisible();
});
