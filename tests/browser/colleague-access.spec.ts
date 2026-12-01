import {test,expect} from './fixtures';

test.use({baseURL:'http://127.0.0.1:3101'});

test('owner issues and revokes a colleague code with separate students and read-only payments',async({page,browser})=>{
  expect((await page.request.post('/api/login',{data:{code:'teacher-browser-code-for-tests'}})).ok()).toBe(true);
  const own=await (await page.request.post('/api/students',{data:{name:'Ученик владельца'}})).json();
  await page.goto('/');
  await page.getByRole('button',{name:'Доступ коллеги',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Доступ коллеги',exact:true});
  await dialog.getByLabel('Имя коллеги').fill('Коллега тест');
  await dialog.getByRole('button',{name:'Создать код'}).click();
  const code=await dialog.locator('code').innerText();
  await expect(dialog.getByRole('link')).toHaveAttribute('href','http://127.0.0.1:3101/');
  await dialog.getByRole('button',{name:'Готово'}).click();

  const context=await browser.newContext({baseURL:'http://127.0.0.1:3101'});
  try{
    const colleague=await context.newPage();
    await colleague.goto('/');
    await colleague.getByLabel('Личный код доступа',{exact:true}).fill(code);
    await colleague.getByRole('button',{name:'Войти',exact:true}).click();
    await expect(colleague.getByRole('button',{name:'Новый ученик',exact:true})).toBeVisible();
    await expect(colleague.getByRole('button',{name:'Доступ коллеги',exact:true})).toHaveCount(0);
    const list=await (await colleague.request.get('/api/students')).json();
    expect(list.students).toEqual([]);
    const forbidden={'X-Student-Id':own.student.id};
    expect((await colleague.request.get('/api/state',{headers:forbidden})).status()).toBe(404);
    expect((await colleague.request.get('/api/export',{headers:forbidden})).status()).toBe(404);
    expect((await colleague.request.patch('/api/students/'+own.student.id,{data:{name:'Подмена'}})).status()).toBe(404);
    expect((await colleague.request.delete('/api/students/'+own.student.id)).status()).toBe(404);
    expect((await colleague.request.patch('/API/STUDENTS/'+own.student.id,{data:{name:'Подмена'}})).status()).toBe(404);

    const created=await colleague.request.post('/api/students',{data:{name:'Ученик коллеги'}});
    expect(created.status()).toBe(201);
    const {student}=await created.json();
    const headers={'X-Student-Id':student.id};
    expect((await colleague.request.get('/api/state',{headers})).status()).toBe(200);
    expect((await colleague.request.post('/api/payments',{headers,data:{date:'2026-11-23',lessons:5}})).status()).toBe(403);
    expect((await colleague.request.patch('/api/payments/example',{headers,data:{date:'2026-11-23',lessons:5}})).status()).toBe(403);
    expect((await colleague.request.get('/api/colleagues')).status()).toBe(403);
    await colleague.reload();
    await colleague.getByRole('button',{name:'Открыть кабинет'}).click();
    await colleague.getByRole('link',{name:'Оплата',exact:true}).click();
    await expect(colleague.getByRole('heading',{name:'История оплат'})).toBeVisible();
    await expect(colleague.getByRole('button',{name:'Отметить оплату'})).toHaveCount(0);
    const ownerList=await (await page.request.get('/api/students')).json();
    expect(ownerList.students.some((item:{id:string})=>item.id===student.id)).toBe(false);
    const {colleagues}=await (await page.request.get('/api/colleagues')).json();
    const id=colleagues.find((item:{name:string})=>item.name==='Коллега тест').id;
    const separateList=await (await page.request.get('/api/students?colleague='+id)).json();
    expect(separateList.students.map((item:{id:string})=>item.id)).toEqual([student.id]);
    expect((await page.request.post('/api/payments',{headers,data:{date:'2026-11-23',lessons:5}})).ok()).toBe(true);
    await colleague.reload();
    await expect(colleague.getByText('Уроков: 5',{exact:true})).toBeVisible();


    await page.getByRole('button',{name:'Доступ коллеги',exact:true}).click();
    await dialog.getByRole('button',{name:'Отозвать доступ'}).click();
    await dialog.getByRole('button',{name:'Закрыть доступ'}).click();
    await expect(dialog.getByText('Коллега тест',{exact:true})).toHaveCount(0);
    expect((await colleague.request.get('/api/students')).status()).toBe(401);
    expect((await colleague.request.post('/api/login',{data:{code}})).status()).toBe(401);
  }finally{await context.close();}
});
