import {test,expect,dismissBalanceReminder,dismissMonthlyPrompts} from './fixtures';

test.use({baseURL:'http://127.0.0.1:3101'});

test('teacher previews a draft; learner starts an approved test directly and resumes it',async({page,browser})=>{
  test.skip(process.env.DIAGNOSTICS_PILOT_ENABLED!=='true','Run with the diagnostic pilot flags.');
  expect((await page.request.post('/api/login',{data:{code:'teacher-browser-code-for-tests'}})).ok()).toBe(true);
  const created=await (await page.request.post('/api/students',{data:{name:'Пилот диагностики',level:'A1'}})).json();
  await page.goto('/');
  await page.locator('.student-card').filter({hasText:'Пилот диагностики'}).getByRole('button',{name:'Открыть кабинет'}).click();
  await page.getByRole('link',{name:'Диагностика'}).click();
  await page.getByLabel('Уровень для подбора заданий').selectOption('A1');
  const reading=page.locator('.diagnostic-test').filter({has:page.getByRole('heading',{name:'Чтение',exact:true})});
  await reading.getByRole('button',{name:'Попробовать тест'}).click();
  await expect(page.getByRole('heading',{name:'Проба преподавателя'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'¿A qué hora abre el sábado?'})).toBeVisible();
  const previewId=new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('id');
  await page.getByRole('button',{name:'К списку',exact:true}).click();
  await page.getByRole('button',{name:'Банк заданий'}).click();

  await page.getByLabel('Версия задания').selectOption('REA-A1-001:1');
  await page.getByText('Проверены формулировка', {exact:false}).click();
  await page.getByRole('button',{name:'Утвердить для пилота'}).click();
  await expect(page.getByRole('button',{name:'Убрать из новых попыток'})).toBeVisible();
  const context=await browser.newContext({baseURL:'http://127.0.0.1:3101',viewport:{width:390,height:844}});
  try{
    const learner=await context.newPage();
    await dismissBalanceReminder(learner);await dismissMonthlyPrompts(learner);
    expect((await learner.request.post('/api/login',{data:{code:created.code}})).ok()).toBe(true);
    await learner.goto('/#diagnostics');
    expect((await learner.request.get('/api/diagnostics/attempts/'+previewId)).status()).toBe(404);
    await expect(learner.getByText('Проба преподавателя')).toHaveCount(0);
    await expect(learner.getByLabel('Тема',{exact:true})).toHaveCount(0);
    await learner.getByLabel('Уровень для подбора заданий').selectOption('A1');
    await learner.locator('.diagnostic-test').filter({has:learner.getByRole('heading',{name:'Чтение',exact:true})})
      .getByRole('button',{name:'Пройти тест'}).click();
    const question=learner.getByRole('heading',{name:'¿A qué hora abre el sábado?'});
    await expect(question).toBeVisible();
    await learner.reload();
    await expect(question).toBeVisible();
    await learner.getByRole('radio',{name:'A las diez'}).check();
    await learner.getByRole('button',{name:'Сохранить ответ'}).click();
    await learner.getByRole('button',{name:'Открыть отчёт'}).click();
    await expect(learner.getByRole('heading',{name:'Отчёт по диагностике'})).toBeVisible();
    await expect(learner.getByRole('cell',{name:'Недостаточно данных'})).toBeVisible();
    expect(await learner.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }finally{await context.close();}
});
