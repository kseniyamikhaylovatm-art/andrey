import {test,expect,dismissBalanceReminder,dismissMonthlyPrompts} from './fixtures';

test.use({baseURL:'http://127.0.0.1:3101'});

test('approve a draft, assign a pilot, and resume the same task as the learner',async({page,browser})=>{
  test.skip(process.env.DIAGNOSTICS_PILOT_ENABLED!=='true','Run with the diagnostic pilot flags.');
  expect((await page.request.post('/api/login',{data:{code:'teacher-browser-code-for-tests'}})).ok()).toBe(true);
  const created=await (await page.request.post('/api/students',{data:{name:'Пилот диагностики',level:'A1'}})).json();
  await page.goto('/');
  await page.locator('.student-card').filter({hasText:'Пилот диагностики'}).getByRole('button',{name:'Открыть кабинет'}).click();
  await page.getByRole('link',{name:'Диагностика'}).click();
  await page.getByRole('button',{name:'Банк заданий'}).click();
  await page.getByLabel('Версия задания').selectOption('REA-A1-001:1');
  await page.getByText('Проверены формулировка', {exact:false}).click();
  await page.getByRole('button',{name:'Утвердить для пилота'}).click();
  await expect(page.getByRole('button',{name:'Убрать из новых попыток'})).toBeVisible();
  await page.getByRole('button',{name:'К диагностике'}).click();
  await page.getByLabel('Уровень для подбора заданий').selectOption('A1');
  await page.getByRole('checkbox',{name:'Чтение',exact:true}).check();
  await page.getByRole('button',{name:'Назначить ученику'}).click();
  await expect(page.getByText('Назначено · 0 / 1',{exact:true})).toBeVisible();

  const context=await browser.newContext({baseURL:'http://127.0.0.1:3101',viewport:{width:390,height:844}});
  try{
    const learner=await context.newPage();
    await dismissBalanceReminder(learner);await dismissMonthlyPrompts(learner);
    expect((await learner.request.post('/api/login',{data:{code:created.code}})).ok()).toBe(true);
    await learner.goto('/#diagnostics');
    await learner.getByRole('button',{name:'Продолжить',exact:true}).click();
    await learner.getByRole('button',{name:'Продолжить',exact:true}).click();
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
