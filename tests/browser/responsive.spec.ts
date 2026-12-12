import { test, expect, type Page } from '@playwright/test';

const uid = '11111111-1111-4111-8111-111111111111';
const ticketId = '22222222-2222-4222-8222-222222222222';
const orderId = '33333333-3333-4333-8333-333333333333';
const projectId = '44444444-4444-4444-8444-444444444444';
const project = { id: projectId, name: 'Service Delivery', code: 'SERVICE_ASSURANCE', display_order: 1, is_active: true };
const profile = { id: uid, full_name: 'Test Technician', email: 'test@example.invalid', employee_code: 'TEST-01', is_active: true, created_at: new Date().toISOString() };

async function fixtures(page: Page, role: string, theme: string) {
  const user = { id: uid, email: profile.email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: profile.created_at };
  await page.addInitScript(({ user, theme }) => {
    localStorage.setItem('theme', theme);
    const token = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' })) + '.' + btoa(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now()/1000)+3600 })) + '.test';
    localStorage.setItem('sb-dmgchmokpdcahbdfrulu-auth-token', JSON.stringify({ access_token: token, refresh_token: 'test', expires_at: Math.floor(Date.now()/1000)+3600, expires_in: 3600, token_type: 'bearer', user }));
    Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true });
  }, { user, theme });
  const order = { id: orderId, order_number: 'DEL-1001', technician_id: uid, action: 'Delivered', exchange: 'North Exchange', project_id: projectId, work_date: '2026-09-26' };
  const ticket = { id: ticketId, ticket_number: 'SA-1001', circuit: 'CIRCUIT-1001', work_date: '2026-09-26', exchange: 'North Exchange', service_type: 'Broadband', technician_id: uid, status: 'Resolved', technician_name: profile.full_name, active_assignment: true, completed: false, can_edit: true, submitted_at: null, edit_deadline: null };
  await page.route('https://*.supabase.co/**', async route => {
    const url = new URL(route.request().url());
    const table = url.pathname.split('/').pop();
    let data: unknown = [];
    if (url.pathname.includes('/auth/')) data = user;
    else if (table === 'profiles') data = url.searchParams.has('id') ? { ...profile, role } : [{ ...profile, role: 'technician' }];
    else if (table === 'projects') data = [project];
    else if (table === 'orders') data = url.searchParams.has('id') ? order : [order];
    else if (table === 'delivery_submissions') data = [];
    await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'content-range': '0-0/1' }, body: JSON.stringify(data) });
  });
  await page.route('**/api/**', async route => {
    const requestUrl = new URL(route.request().url());
    const path = requestUrl.pathname;
    let data: unknown = [];
    if (path === '/api/projects') data = [project];
    else if(path==='/api/assurance-tickets/grid'&&route.request().method()==='POST'){
      const b=route.request().postDataJSON();data={draft:{user_id:uid,id:b.id,project_id:b.project_id,raw_values:b.values,errors:{},version:b.draft_version+1,record_version:b.base_version,state:'draft',mutation_id:b.mutation_id},record:null};
    }
    else if (path.includes('/material-inventory/')) data = {rows:[],history:[]};
    else if (/\/equipment\/.*\/meta$/.test(path)) data = {categories:[{category:'Delivery Assurance',count:1},{category:'Huawei',count:1}],years:['2026','2023']};
    else if (path.includes('/equipment/')) data = {rows:[{id:ticketId,category:path.includes('/ont')?'Huawei':'Delivery Assurance',version:1,source_sheet:'2026 Delivery Assurance',source_row:3,source_year:'2026',data:{serial_number:'485754431E9962B3',model:'Huawei',quantity:1,order_number:'2708459'}}],total:1};
    else if (/assurance-submissions\/(tasks|audit)$/.test(path)&&requestUrl.searchParams.get('mode')==='months') data = ['2026-09'];
    else if (/assurance-submissions\/(tasks|audit)$/.test(path)) data = { rows: [ticket, { ...ticket, id: orderId, ticket_number: 'SA-1002', completed: true, submitted_at: new Date().toISOString(), edit_deadline: new Date(Date.now()+86400000).toISOString(), submission_technician_id: uid }], counts: { completed: 1, pending: 1 }, server_time: new Date().toISOString() };
    else if (path.endsWith('/save')) data = { id: ticketId, technician_id: uid, version: 1, submitted_at: new Date().toISOString(), status: 'submitted' };
    else if (path.includes('/assurance-submissions/')) data = { ticket, submission: null, can_edit: true, server_time: new Date().toISOString(), options: { root_cause: ['Cable'], resolution: ['Repaired'] } };
    else if (path.endsWith('/metadata')) data = { fields: [{ key: 'ticket_number', label: 'Ticket number', excelColumn: 'A', storage: 'ticket_number', type: 'text' }], technicians: [{ id: uid, full_name: profile.full_name }] };
    else if (path === '/api/staff') data = { data: [], total: 0, page: 1, limit: 100 };
    else if (path === '/api/staff/stats') data = { total: 0, totalStaff: 0, statuses: [], nationalities: [], categories: [], byStatus: [], byNationality: [] };
    else if (path === '/api/logistics') data = {success:true,data:[],allDates:[],selectedDate:''};
    else if (path === '/api/service-delivery/status') data = {success:true,data:{wbsLoaded:true,responseLoaded:true,wbsRecordCount:1,responseRecordCount:1,selectedDate:'2026-01-01',allDates:['2026-01-01']}};
    else if (path.endsWith('/status')) data = { ready: true };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
  });
}

async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),page.url()).toBe(true);
}

for(const width of [768,1366])test(`shortcuts guide preserves grid focus ${width}`,async({page})=>{
 await fixtures(page,'controller','light');await page.setViewportSize({width,height:900});
 await page.addInitScript(()=>{window.print=()=>{document.body.dataset.printRequested='true';};});
 await page.goto('/controller/projects');
 await page.getByRole('button',{name:'Add row',exact:true}).click();
 const cell=page.getByRole('textbox',{name:'Ticket number, row 1',exact:true});
 await cell.press('F2');await cell.fill('001234');await cell.press('ArrowLeft');
 const cursor=await cell.evaluate((el:HTMLInputElement)=>el.selectionStart);
 await cell.press('Control+/');
 const guide=page.getByRole('dialog',{name:'Shortcuts Guide'});
 await expect(guide).toBeVisible();
 await page.getByLabel('Search shortcuts').fill('Alt+Arrow');
 await expect(guide.getByText('Move left / right between grid cells while editing',{exact:true})).toBeVisible();
 await expect(guide.getByText('Move down / up',{exact:true})).toHaveCount(0);
 await page.keyboard.press('Control+/');await expect(guide).toHaveCount(0);await expect(cell).toBeFocused();
 expect(await cell.evaluate((el:HTMLInputElement)=>el.selectionStart)).toBe(cursor);
 await cell.press('Control+/');await expect(guide).toBeVisible();await page.keyboard.press('Escape');await expect(cell).toBeFocused();
 await page.getByRole('button',{name:'Shortcuts',exact:true}).click();await expect(guide).toBeVisible();
 await page.keyboard.press('Escape');await expect(cell).toBeFocused();
 await page.getByRole('menuitem',{name:'Help',exact:true}).click();await page.getByRole('menuitem',{name:'Keyboard shortcuts'}).click();
 await expect(guide.getByText('Things that work differently here',{exact:true})).toBeVisible();
 await expect(guide.getByText('Not implemented',{exact:true})).toBeVisible();
 await expect(guide.getByRole('button',{name:'Print / Save as PDF'})).toBeVisible();
 await guide.getByRole('button',{name:'Print / Save as PDF'}).click();
 await expect(page.frameLocator('iframe[title="Printable shortcuts guide"]').locator('body')).toHaveAttribute('data-print-requested','true');
 await expect(page.frameLocator('iframe[title="Printable shortcuts guide"]').getByRole('heading',{name:'Quick start, 5 steps'})).toBeAttached();
 await page.getByLabel('Search shortcuts').focus();
 await noOverflow(page);await page.screenshot({path:`test-results/shortcuts-guide-${width}.png`,fullPage:true});
 await page.keyboard.press('Escape');await expect(cell).toBeFocused();await expect(cell).toHaveValue('001234');
 await cell.press('Meta+/');await expect(guide).toBeVisible();await page.keyboard.press('Meta+/');await expect(cell).toBeFocused();
 await expect(page.getByRole('note')).toContainText('Press Ctrl+/');
 await page.getByRole('button',{name:'Dismiss shortcuts tip'}).click();await page.reload();await expect(page.getByRole('note')).toHaveCount(0);
});

for(const theme of ['light','dark'])test(`inventory receipts and project tabs ${theme}`,async({page})=>{
 await fixtures(page,'controller',theme);await page.setViewportSize({width:375,height:850});
 await page.route('**/api/projects',r=>r.fulfill({json:[project,{...project,id:orderId,code:'SERVICE_DELIVERY',name:'Service Assurance'}]}));
 let received=0;
 await page.route('**/api/material-inventory/*',async route=>{
  if(route.request().method()==='POST'){
   const data=route.request().postDataJSON();expect(data.kind).toBe('received');expect(data.quantity).toBe(25.5);expect(data.mutation_id).toBeTruthy();received+=data.quantity;
   await route.fulfill({status:201,json:{id:ticketId}});return;
  }
  await route.fulfill({json:{rows:[{id:ticketId,item_code:'10000276',name:'Outdoor fiber cable',unit:'Meter',opening:100,received,used:0,faulty:0,remaining:100+received}],history:[]}});
 });
 await page.goto('/controller/inventory');
 await expect(page.getByRole('cell',{name:'Outdoor fiber cable',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Add stock',exact:true}).click();
 await page.getByLabel('Quantity (Meter)').fill('25.5');
 await page.getByRole('button',{name:'Save',exact:true}).click();
 await expect(page.getByRole('status')).toHaveText('Stock entry saved.');
 await expect(page.getByRole('cell',{name:'125.5',exact:true})).toBeVisible();
 await page.getByLabel('Search materials').fill('unknown');await expect(page.getByText('No materials match your search.')).toBeVisible();
 await page.getByLabel('Search materials').fill('');await noOverflow(page);
 await page.screenshot({path:`test-results/inventory-${theme}-mobile.png`,fullPage:true});
 await page.setViewportSize({width:1366,height:900});await noOverflow(page);
 await page.screenshot({path:`test-results/inventory-${theme}-desktop.png`,fullPage:true});
 await page.getByRole('tab',{name:'Service Assurance',exact:true}).click();await expect(page.getByRole('button',{name:'Add stock',exact:true})).toHaveCount(0);
 await page.getByRole('tab',{name:'Service Delivery',exact:true}).click();await expect(page.getByRole('cell',{name:'125.5',exact:true})).toBeVisible();
});

for(const theme of ['light','dark'])test(`project audit workflow ${theme}`,async({page})=>{
 await fixtures(page,'controller',theme);await page.setViewportSize({width:375,height:850});
 const delivery={...project,id:orderId,code:'SERVICE_DELIVERY',name:'Service Assurance'};
 await page.route('**/api/projects',r=>r.fulfill({json:[project,delivery]}));
 await page.route('**/api/project-audit/*',r=>r.fulfill({json:{
  verification:Array.from({length:51},(_,i)=>({date:'2026-09-28',wbsOrder:`ORDER-${i+1}`,wbsType:'New',responseFttrOrderType:'New',wbsConnectionType:'Home Pass',responseConnectionType:'Home Pass',orderMatch:i!==0,typeMatch:i!==0,connectionMatch:true})),
  crossVerification:[{date:'2026-09-28',orderNumber:'ORDER-2',scenario:'A',foundInOnt:true,status:'Investigate',notes:'Order not found in CPE Database'},{date:'2026-09-28',orderNumber:'ORDER-3',foundInOnt:false,status:'OK',notes:''}],
  finalOutput:[{date:'2026-09-28',orderNumber:'ORDER-2',wbsType:'New',labourCharge:20,cpeCharge:15,warnings:[]},{date:'2026-09-28',orderNumber:'ORDER-3',wbsType:'New',labourCharge:0,cpeCharge:0,warnings:['Missing PO mapping']}]
 }}));
 await page.goto('/controller/audit');
 await expect(page.getByRole('tablist',{name:'Audit projects'}).getByRole('tab').first()).toHaveText('Service Delivery');
 await expect(page.getByText('Showing 1–50 of 51 records · 50 per page')).toBeVisible();
 await page.getByRole('button',{name:'Next',exact:true}).click();await expect(page.getByText('ORDER-51', {exact:true})).toBeVisible();
 const counts=page.getByRole('group',{name:'Audit count filters'});
 await counts.getByRole('button',{name:'Not filled 1',exact:true}).click();await expect(page.getByText('ORDER-1',{exact:true})).toBeVisible();
 await expect(counts.getByRole('button',{name:'Not filled 1',exact:true})).toHaveAttribute('aria-pressed','true');
 await counts.getByRole('button',{name:'Filled 50',exact:true}).click();await expect(page.getByRole('cell',{name:'ORDER-1',exact:true})).toHaveCount(0);
 await counts.getByRole('button',{name:'Total 51',exact:true}).click();await expect(page.getByText('Showing 1–50 of 51 records · 50 per page')).toBeVisible();
 await page.getByRole('tab',{name:'Cross Verification & ONT Check',exact:true}).click();await expect(page.getByRole('cell',{name:'Investigate',exact:true})).toBeVisible();
 await counts.getByRole('button',{name:'Found in ONT 1',exact:true}).click();await expect(page.getByRole('cell',{name:'ORDER-3',exact:true})).toHaveCount(0);
 await counts.getByRole('button',{name:'OK 1',exact:true}).click();await expect(page.getByRole('cell',{name:'ORDER-2',exact:true})).toHaveCount(0);
 await counts.getByRole('button',{name:'Investigate 1',exact:true}).click();await expect(page.getByRole('cell',{name:'ORDER-2',exact:true})).toBeVisible();
 await counts.getByRole('button',{name:'Total 2',exact:true}).click();await expect(page.getByRole('cell',{name:'ORDER-3',exact:true})).toBeVisible();
 await page.getByRole('tab',{name:'Final Output',exact:true}).click();await expect(page.getByText('Labour total: 20.00 · CPE total: 15.00')).toBeVisible();
 await counts.getByRole('button',{name:'Clean 1',exact:true}).click();await expect(page.getByRole('cell',{name:'ORDER-3',exact:true})).toHaveCount(0);
 await counts.getByRole('button',{name:'Warning 1',exact:true}).click();await expect(page.getByRole('cell',{name:'Missing PO mapping',exact:true})).toBeVisible();await expect(page.getByRole('cell',{name:'ORDER-2',exact:true})).toHaveCount(0);
 await counts.getByRole('button',{name:'Total 2',exact:true}).click();await expect(page.getByRole('cell',{name:'ORDER-2',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Export customer template'})).toBeDisabled();await noOverflow(page);
 await page.getByRole('tab',{name:'Service Assurance',exact:true}).click();await expect(page.getByRole('tablist',{name:'Audit stages'})).toHaveCount(0);
 await page.goto('/controller/inventory');await expect(page.getByRole('heading',{name:'Inventory',exact:true})).toBeVisible();await noOverflow(page);
});

for (const theme of ['light', 'dark']) {
  for (const width of [320, 375, 768, 1366]) {
    test(`technician pages ${theme} ${width}px`, async ({ page }) => {
      const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
      await page.setViewportSize({ width, height: 850 }); await fixtures(page, 'technician', theme);
      for (const path of ['/technician/todo', '/technician/submitted', `/technician/assurance-form/${ticketId}`, `/technician/delivery-form/${orderId}`]) {
        await page.goto(path); await expect(page.locator('main')).toBeVisible();
        await expect(page.getByRole('button', { name: 'Account: Test Technician' })).toBeVisible();
        await expect(page.locator('main').getByText(/Loading/)).toHaveCount(0);
        await noOverflow(page);
        if (path.endsWith('/todo') && width < 768) {
          const card = page.locator('.task-card').first();
          const action = card.getByRole('link', { name: 'Edit SA-1001' });
          await expect(action).toBeVisible();
          const box = await action.boundingBox(); const cardBox = await card.boundingBox();
          expect(box!.height).toBeGreaterThanOrEqual(44); expect(box!.x - cardBox!.x).toBeLessThan(25);
          expect(box!.y - cardBox!.y).toBeLessThan(25);
          await expect(page.getByRole('navigation', { name: 'Technician pages' })).toBeVisible();
        }
        if (path.includes('assurance-form')) {
          const font = await page.getByLabel('Resolution Description', { exact: true }).evaluate(el => parseFloat(getComputedStyle(el).fontSize));
          expect(font).toBeGreaterThanOrEqual(16);
        }
      }
      expect(errors).toEqual([]);
      if (width === 375) { await page.goto('/technician/todo'); await expect(page.locator('.task-card')).toHaveCount(1); await page.screenshot({ path: `test-results/technician-${theme}.png`, fullPage: true }); }
    });
  }
  for (const role of ['admin', 'controller']) {
    test(`${role} screens ${theme}`, async ({ page }) => {
      const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
      await fixtures(page, role, theme);
      const routes = role === 'admin' ? ['dashboard', 'profiles', 'projects', 'profile/me', 'operations-data', 'legacy-operations'] : ['projects', 'audit', 'ont-db', 'cpe-db', 'legacy-operations'];
      for (const width of [375, 1024]) {
        await page.setViewportSize({ width, height: 850 });
        for (const route of routes) {
          await page.goto(`/${role}/${route}`); await expect(page.locator('main')).toBeVisible();
          await expect(page.getByRole('button', { name: 'Account: Test Technician' })).toBeVisible();
          await expect(page.locator('main').getByText(/^Loading/)).toHaveCount(0);
          await noOverflow(page);
          if(route==='legacy-operations') {
            await page.getByRole('button',{name:'Service assurance',exact:true}).click();
            await noOverflow(page);
          }
        }
      }
      expect(errors).toEqual([]);
    });
  }
}

test('mobile submission returns to To-Do and works without randomUUID', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 }); await fixtures(page, 'technician', 'dark');
  await page.goto(`/technician/assurance-form/${ticketId}`);
  await page.getByLabel('Root Cause', { exact: true }).selectOption('Cable');
  await page.getByLabel('Resolution', { exact: true }).selectOption('Repaired');
  await page.getByLabel('Resolution Description', { exact: true }).fill('Connection restored.');
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(page).toHaveURL(/\/technician\/todo$/);
});

test('manual theme overrides system preference and mobile modal fits', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' }); await page.setViewportSize({ width: 320, height: 640 });
  await fixtures(page, 'admin', 'light'); await page.goto('/admin/profiles');
  await page.getByRole('button', { name: 'Add User' }).click();
  const dialog = page.getByRole('dialog'); await expect(dialog).toBeVisible();
  expect(await dialog.locator('input').first().evaluate(el => getComputedStyle(el).color)).toBe('rgb(17, 36, 58)');
  await page.getByRole('button', { name: 'Close modal' }).click();
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.getByRole('button', { name: 'Add User' }).click();
  const input = dialog.locator('input').first();
  expect(await input.evaluate(el => getComputedStyle(el).color)).toBe('rgb(243, 248, 252)');
  await noOverflow(page);
});

test('controller equipment filters, editing and save errors on mobile',async({page})=>{
 await fixtures(page,'controller','dark');await page.setViewportSize({width:375,height:850});
 await page.goto('/controller/cpe-db');
 await page.getByRole('button',{name:'Delivery Assurance (1)',exact:true}).click();
 await page.getByRole('combobox',{name:'Source year',exact:true}).selectOption('2023');
 const request=page.waitForRequest(r=>r.url().includes('/equipment/cpe?')&&r.url().includes('search=SN'));
 await page.getByPlaceholder('Serial, order, PO or any field').fill('SN');await request;
 await page.getByRole('button',{name:'Edit',exact:true}).click();
 await page.getByLabel('Quantity',{exact:true}).fill('2');
 await noOverflow(page);
 await page.route('**/api/equipment/cpe/*',async route=>{
  if(route.request().method()==='PATCH')await route.fulfill({status:409,contentType:'application/json',body:JSON.stringify({message:'Record changed. Close and refresh before editing again.'})});else await route.fallback();
 });
 await page.getByRole('button',{name:'Save record',exact:true}).click();
 await expect(page.getByRole('alert').filter({hasText:'Record changed'})).toContainText('Record changed');
 await expect(page.getByLabel('Quantity',{exact:true})).toHaveValue('2');
 await page.getByRole('button',{name:'Cancel',exact:true}).click();
 await page.getByRole('button',{name:'Add record',exact:true}).click();
 await page.getByLabel('Serial Number',{exact:true}).fill('NEW-SERIAL');
 const saved=page.waitForRequest(r=>r.url().endsWith('/equipment/cpe')&&r.method()==='POST');
 await page.getByRole('button',{name:'Save record',exact:true}).click();
 expect((await saved).postDataJSON().category).toBe('Delivery Assurance');
 await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('Operations Center loads database records without Excel upload controls',async({page})=>{
 await fixtures(page,'admin','light');
 await page.goto('/admin/legacy-operations');
 await expect(page.getByRole('button',{name:'Refresh records',exact:true})).toBeVisible();
 await expect(page.locator('input[type=file]')).toHaveCount(0);
 await page.getByRole('button',{name:'Logistics',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Logistics Management'})).toBeVisible();
 await expect(page.locator('input[type=file]')).toHaveCount(0);
 await page.getByRole('button',{name:'Service assurance',exact:true}).click();
 await expect(page.getByText('Delivery orders',{exact:false}).last()).toBeVisible();
 await expect(page.getByRole('button',{name:'▶ Verify Data',exact:true})).toBeVisible();
 await expect(page.locator('input[type=file]')).toHaveCount(0);
});

for(const mod of ['Control','Meta'])test(`Phase 1 typing autosave and all shortcuts ${mod}`,async({page})=>{
 await fixtures(page,'controller','light');await page.setViewportSize({width:1366,height:900});
 await page.clock.setFixedTime(new Date('2026-10-02T09:34:56Z'));
 const fields=[
  {key:'work_date',label:'Date',type:'date'},
  {key:'ticket_number',label:'Ticket No',type:'text'},
  {key:'mobile',label:'Mobile',type:'text'},
  {key:'controller_id',label:'Controller',type:'controller'},
  {key:'status',label:'Status',type:'select',options:['Open','Resolved']},
  {key:'resolution_description',label:'Description',type:'text'},
  {key:'sla_from_creation',label:'SLA',type:'computed'},
 ].map((f,i)=>({...f,storage:f.key,excelColumn:String.fromCharCode(65+i)}));
 await page.route('**/api/assurance-tickets/metadata',r=>r.fulfill({json:{fields,technicians:[]}}));
 const db=new Map<string,any>(),posts:any[]=[];
 let fail=false;
 await page.route('**/api/assurance-tickets/grid*',async route=>{
  if(route.request().method()==='GET'){await route.fulfill({json:[...db.values()]});return;}
  const b=route.request().postDataJSON();posts.push(b);
  if(fail){await route.fulfill({status:503,json:{message:'Test offline'}});return;}
  await new Promise(resolve=>setTimeout(resolve,100));
  const old=db.get(b.id);
  if(old?.mutation_id===b.mutation_id){await route.fulfill({json:{draft:old,record:null}});return;}
  const errors:any={};for(const field of ['work_date','ticket_number','status'])if(!b.values[field])errors[field]='Required';
  const valid=!Object.keys(errors).length;
  const draft={id:b.id,user_id:uid,project_id:projectId,raw_values:b.values,errors,version:(old?.version||0)+1,record_version:valid?(b.base_version||0)+1:b.base_version,state:valid?'record':'draft',mutation_id:b.mutation_id};db.set(b.id,draft);
  await route.fulfill({json:{draft,record:valid?{id:b.id,project_id:projectId,version:draft.record_version,controller_id:uid,controller_name:'Test Controller',...b.values}:null}});
 });
 await page.goto('/controller/projects');await page.getByRole('button',{name:'Add row',exact:true}).click();
 const cell=(label:string,row=1)=>page.getByRole('textbox',{name:`${label}, row ${row}`,exact:true});
 const grid=page.getByRole('table',{name:'Service Delivery spreadsheet'});
 await expect(grid.locator('select,input[type=date],input[type=datetime-local]')).toHaveCount(0);
 await expect(page.getByRole('button',{name:/^Save .*rows/})).toHaveCount(0);
 // Type to replace, raw leading zeros and whitespace, then the Tab chain returns to column A.
 await cell('Date').pressSequentially('02/10/2026');await cell('Date').press('Tab');await expect(cell('Ticket No')).toBeFocused();
 await cell('Ticket No').pressSequentially('000123');await cell('Ticket No').press('Tab');await expect(cell('Mobile')).toBeFocused();
 await cell('Mobile').pressSequentially('001122');await cell('Mobile').press('Tab');await expect(cell('Controller')).toBeFocused();
 await cell('Controller').press('Enter');await expect(cell('Date',2)).toBeFocused();
 await cell('Date',2).press('Shift+Enter');await expect(cell('Date')).toBeFocused();
 await cell('Ticket No').click();await cell('Ticket No').press('Shift+Tab');await expect(cell('Date')).toBeFocused();
 // Protected values cannot be typed, cleared, or changed using date insertion.
 await cell('Controller').click();const protectedText=await cell('Controller').inputValue();
 await cell('Controller').press('F2');await cell('Controller').pressSequentially('BAD');await cell('Controller').press('Delete');await cell('Controller').press(`${mod}+;`);await expect(cell('Controller')).toHaveValue(protectedText);
 // Complete a valid record, without disabling the next cell or moving its focus when the response arrives.
 await cell('Status').click();await cell('Status').pressSequentially('Open');await cell('Status').press('Tab');
 await expect(cell('Description')).toBeFocused();await expect.poll(()=>[...db.values()][0]?.state).toBe('record');await expect(cell('Description')).toBeFocused();
 // F2 edits existing text and Escape restores without saving the cancelled value.
 await cell('Ticket No').click();await cell('Ticket No').press('F2');await cell('Ticket No').pressSequentially('9');await expect(cell('Ticket No')).toHaveValue('0001239');
 await cell('Ticket No').press('Escape');await expect(cell('Ticket No')).toHaveValue('000123');
 expect(posts.some(p=>p.values.ticket_number==='0001239')).toBe(false);
 await cell('Mobile').dblclick();await cell('Mobile').pressSequentially('7');await cell('Mobile').press('Tab');
 await expect.poll(()=>[...db.values()][0]?.raw_values.mobile).toBe('0011227');
 // Date, time and both, using Control or Meta. Inserted text is committed unchanged.
 await cell('Description').click();await cell('Description').press(`${mod}+;`);await expect(cell('Description')).toHaveValue('2026-10-02');await cell('Description').press('Tab');
 await cell('Description').click();await cell('Description').press(`${mod}+Shift+;`);await expect(cell('Description')).toHaveValue('12:34:56');await cell('Description').press('Tab');
 await cell('Description').click();await cell('Description').press(`${mod}+Alt+Shift+;`);await expect(cell('Description')).toHaveValue('2026-10-02 12:34:56');await cell('Description').press('Tab');
 // Alt/Option+Enter adds a newline while editing. Spaces and newlines survive saving and reload.
 await cell('Description').click();await cell('Description').pressSequentially('  first');await cell('Description').press('Alt+Enter');await cell('Description').pressSequentially('second  ');await cell('Description').press('Tab');
 await expect.poll(()=>[...db.values()][0]?.raw_values.resolution_description).toBe('  first\nsecond  ');
 // Clear the selected cell with each key; no range selection is introduced in Phase 1.
 await cell('Mobile').click();await cell('Mobile').press('Delete');await expect.poll(()=>[...db.values()][0]?.raw_values.mobile).toBe('');
 await cell('Mobile').pressSequentially('0009');await cell('Mobile').press('Tab');await cell('Mobile').click();await cell('Mobile').press('Backspace');await expect.poll(()=>[...db.values()][0]?.raw_values.mobile).toBe('');
 await cell('Mobile').pressSequentially('0077');await cell('Mobile').press('Tab');await expect.poll(()=>[...db.values()][0]?.raw_values.mobile).toBe('0077');
 // A failed request keeps the text, focus and retryable mutation, and subsequent typing still works.
 fail=true;await cell('Ticket No').click();await cell('Ticket No').pressSequentially('000999');await cell('Ticket No').press('Tab');await expect(cell('Mobile')).toBeFocused();
 await expect(page.getByText('Test offline',{exact:false})).toBeVisible();await expect(cell('Mobile')).toBeFocused();
 fail=false;await page.getByRole('button',{name:'Refresh',exact:true}).click();await expect.poll(()=>[...db.values()][0]?.raw_values.ticket_number).toBe('000999');
 await page.screenshot({path:`test-results/phase1-${mod}.png`,fullPage:true});
 await cell('Description').press(`${mod}+/`);await expect(page.getByRole('dialog',{name:'Shortcuts Guide'}).getByText('Ctrl+Alt+Shift+;',{exact:true})).toBeVisible();await page.keyboard.press('Escape');
 await page.reload();await expect(cell('Ticket No')).toHaveValue('000999');await expect(cell('Date')).toHaveValue('02/10/2026');await expect(cell('Description')).toHaveValue('  first\nsecond  ');
 await expect(cell('Mobile')).toHaveValue('0077');
});

test('Inventory loads balances first and fetches history only when opened',async({page})=>{
 await fixtures(page,'controller','light');
 const modes:Array<string|null>=[];
 await page.route('**/api/material-inventory/*',route=>{
  const mode=new URL(route.request().url()).searchParams.get('mode');
  modes.push(mode);
  if(mode==='balances')return route.fulfill({json:{rows:[{
   id:ticketId,item_code:'10000276',name:'Outdoor fiber cable',unit:'Meter',
   opening:100,received:0,used:20,faulty:0,remaining:80
  }]}});
  return route.fulfill({json:[]});
 });
 await page.goto('/controller/inventory');
 await expect(page.getByRole('cell',{name:'10000276 - Outdoor fiber cable',exact:true})).toBeVisible();
 expect(modes).toEqual(['balances']);
 await page.getByText(/^Stock history for /).click();
 await expect.poll(()=>modes).toEqual(['balances','stock-history']);
 await expect(page.getByText('No stock entries for this month.')).toBeVisible();
 await page.getByRole('button',{name:'Request history',exact:true}).click();
 await expect.poll(()=>modes).toEqual(['balances','stock-history','request-history']);
 await expect(page.getByText('No inventory requests for this month.')).toBeVisible();
});

test('Inventory configuration saves and syncs a sheet for the selected project and month',async({page})=>{
 await fixtures(page,'controller','light');
 await page.setViewportSize({width:375,height:850});
 const delivery={...project,name:'Service Delivery'};
 const assurance={...project,id:orderId,name:'Service Assurance',code:'SERVICE_DELIVERY'};
 await page.route('**/api/projects',route=>route.fulfill({json:[delivery,assurance]}));
 await page.route('**/api/delivery-response-sync',route=>route.fulfill({json:{sync_status:'not_started'}}));
 let configuration:Record<string,unknown>|null=null;
 await page.route('**/api/inventory-sheet-configurations**',async route=>{
  if(route.request().method()==='GET')return route.fulfill({json:configuration?[configuration]:[]});
  if(new URL(route.request().url()).searchParams.get('mode')==='sync'){
   expect(route.request().postDataJSON()).toEqual({id:ticketId});
   return route.fulfill({json:{imported:12,withReceived:0,withFaulty:2}});
  }
  const saved=route.request().postDataJSON();
  expect(saved).toMatchObject({project_id:assurance.id,month:'2026-12',tab_name:'Dashboard 2026'});
  configuration={...saved,id:ticketId,version:1};
  return route.fulfill({json:{id:ticketId}});
 });
 await page.goto('/controller/configuration');
 await page.getByRole('button',{name:'Response Sync',exact:true}).click();
 const responseDialog=page.getByRole('dialog',{name:'Technician Response Sync'});
 await expect(responseDialog.getByRole('link')).toHaveAttribute('href',/^https:\/\/docs\.google\.com\/spreadsheets\/d\//);
 await responseDialog.getByRole('button',{name:'Close modal'}).click();
 await page.getByRole('tab',{name:'Inventory',exact:true}).click();
 const inventoryTabs=page.getByRole('tablist',{name:'Inventory projects'});
 await inventoryTabs.getByRole('tab',{name:'Service Assurance'}).click();
 const panel=page.getByRole('tabpanel',{name:'Service Assurance',exact:true});
 await panel.getByLabel('Month',{exact:true}).fill('2026-12');
 await panel.getByLabel('Google Sheet URL').fill('https://docs.google.com/spreadsheets/d/test123/edit');
 await panel.getByLabel('Sheet/Tab Name').fill('Dashboard 2026');
 await panel.getByRole('button',{name:'Save inventory sheet'}).click();
 await expect(panel.getByText('2026-12 · Dashboard 2026')).toBeVisible();
 await panel.getByRole('button',{name:'Sync now'}).click();
 await expect(panel.getByRole('status')).toHaveText('Synced 12 materials for 2026-12. 0 with received stock and 2 with faulty stock.');
 await inventoryTabs.getByRole('tab',{name:'Service Delivery'}).click();
 await expect(page.getByText('2026-12 · Dashboard 2026')).toHaveCount(0);
});

test('Service Delivery Audit corrects serials and retries a failed material export',async({page})=>{
 await fixtures(page,'controller','light');
 const order={ticket_number:'2908498',work_date:'2026-12-07',actioned:'Delivered',order_type:'New',
  connection_type:'Home Connect',nce_sn:'old-ont',ap3_sn:'old-ap'};
 let serialIssues=['nce_sn','ap3_sn'];
 let inventoryFails=true;
 await page.route('**/api/material-inventory/*',route=>inventoryFails
  ?route.fulfill({status:500,json:{message:'Internal server error'}})
  :route.fulfill({json:{rows:[]}}));
 await page.route('**/api/service-delivery/workflow?*',route=>route.fulfill({json:new URL(route.request().url()).searchParams.get('mode')==='audit-months'?['2026-12']:[{
  id:ticketId,order,technician:profile.full_name,submitted:true,submission:{id:orderId},response:{E:'New',G:'Home Connect'},
  orderType:'Correct',closeType:'Correct',ontStatus:'Serial not found',poNumber:'',extenders:[],
  issues:serialIssues.includes('nce_sn')?['ONT Lookup Issue: Serial not found']:[],
  mappingIssues:serialIssues.includes('ap3_sn')?['FTTR AP-3: Serial not found']:[],
  serialIssues,ready:!serialIssues.length
 }]}));
 await page.route(`**/api/service-delivery/workflow/${ticketId}`,route=>{
  const correction=route.request().postDataJSON();
  const field=correction.field as 'nce_sn'|'ap3_sn';
  expect(correction).toMatchObject({source:'controller',previous:order[field]});
  order[field]=correction.value;
  serialIssues=serialIssues.filter(key=>key!==field);
  return route.fulfill({json:{id:ticketId}});
 });
 await page.goto('/controller/audit');
 const issues=page.getByRole('region',{name:'Export Issues'});
 await issues.getByRole('button',{name:'ONT serial not found in inventory: 1'}).click();
 for(const [label,previous,corrected] of [
  ['ONT serial number','old-ont','48575443FBBB68B6'],['AP-3 serial number','old-ap','485754434B1C32BA']
 ]){
  const edit=page.getByRole('button',{name:`Edit ${label}`,exact:true});
  await edit.click();
  const dialog=page.getByRole('dialog',{name:'Correct order 2908498'});
  const value=dialog.getByLabel('Corrected value');
  await expect(value).toHaveValue(previous);
  await value.fill(corrected);
  await dialog.getByRole('button',{name:'Save correction'}).click();
  await expect(edit).toHaveCount(0);
 }
 const exportButton=page.getByRole('button',{name:'Export ready records (1)',exact:true});
 await exportButton.click();
 await expect(page.getByRole('alert').filter({hasText:'Could not load inventory for 2026-12'})).toBeVisible();
 inventoryFails=false;
 const pendingDownload=page.waitForEvent('download');
 await exportButton.click();
 const download=await pendingDownload;
 const filename='Delivery Material Consumption Report (White Pearls) December 2026.xlsx';
 expect(download.suggestedFilename()).toBe(filename);
 expect(await download.failure()).toBeNull();
 await expect(page.getByRole('link',{name:filename})).toHaveAttribute('download',filename);
});

test('Service Delivery opens a technician response filtered by date and order number',async({page})=>{
 await fixtures(page,'controller','light');
 await page.setViewportSize({width:375,height:850});
 await page.route('**/api/service-delivery/workflow?*',route=>{
  const params=new URL(route.request().url()).searchParams;
  if(params.get('mode')==='months')return route.fulfill({json:['2026-09']});
  if(params.get('mode')==='metadata')return route.fulfill({json:{technicians:[]}});
  if(params.get('mode')!=='responses')return route.fulfill({json:[]});
  const matches=params.get('date')==='2026-12-01'&&params.get('order')==='2910881';
  return route.fulfill({json:{hasMore:false,rows:matches?[{
   id:ticketId,orderNumber:'2910881',workDate:'2026-11-30',status:'locked',technician:profile.full_name,
   responseAt:'2026-11-30T21:30:00Z',values:{BG:'Technician’s saved notes'}
  }]:[]}});
 });
 await page.goto('/controller/projects');
 const button=page.getByRole('button',{name:'Technicians response'});
 await button.click();
 const dialog=page.getByRole('dialog',{name:'Technicians response'});
 await expect(dialog.getByRole('status')).toContainText('No saved technician responses match');
 await dialog.getByLabel('Response date (Bahrain)').fill('2026-12-01');
 await dialog.getByLabel('Order number').fill('2910881');
 await dialog.getByRole('button',{name:'Search'}).click();
 await dialog.getByText('Order 2910881',{exact:true}).click();
 await expect(dialog.getByText('Technician’s saved notes')).toBeVisible();
 await expect(dialog.getByText('2026-11-30',{exact:true})).toBeVisible();
 await expect(dialog.getByText('Submitted (locked)',{exact:false})).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(dialog).toHaveCount(0);
 await expect(button).toBeFocused();
});

test('Delivery grid shows one save status and contains wide cells on mobile',async({page})=>{
 await fixtures(page,'controller','light');
 await page.setViewportSize({width:375,height:850});
 let finishLoad!:()=>void;
 const responseReady=new Promise<void>(resolve=>{finishLoad=resolve;});
 await page.route('**/api/service-delivery/workflow?*',async route=>{
  const params=new URL(route.request().url()).searchParams;
  if(params.get('mode')==='months')return route.fulfill({json:['2026-09']});
  if(!params.has('mode'))await responseReady;
  return route.fulfill({json:params.has('mode')?{technicians:[]}:[{
   id:ticketId,version:1,work_date:'2026-09-26',ticket_number:'DEL-1001',
   spreadsheet_fields:{delivery:{work_date:'2026-09-26',ticket_number:'DEL-1001',technician_id:'Unmatched team',actioned:'Delivered'}}
  }]});
 });
 await page.goto('/controller/projects');
 const loading=page.getByRole('status').filter({hasText:'Loading records'});
 try {
  await expect(loading).toBeVisible();
  await expect(page.getByRole('table',{name:'Service Delivery spreadsheet'})).toHaveCount(0);
 } finally { finishLoad(); }
 await expect(loading).toHaveCount(0);
 const section=page.getByRole('region',{name:'Service Delivery',exact:true});
 await expect(section.getByRole('status')).toHaveText('All changes saved');
 await expect(section.getByText('0 unsaved')).toHaveCount(0);
 await expect(section.getByRole('columnheader',{name:'Save status'})).toHaveCount(0);
 await expect(section.getByRole('button',{name:'Technicians not found: 1'})).toBeVisible();
 await expect(section.getByText('Type to replace a cell.',{exact:false})).toBeHidden();
 await section.getByText('Editing tips',{exact:true}).click();
 await expect(section.getByText('Type to replace a cell.',{exact:false})).toBeVisible();
 await noOverflow(page);
 const column=section.getByRole('button',{name:'Resize Date column',exact:true});
 const header=section.getByRole('columnheader').filter({has:page.getByRole('button',{name:'Resize Date column',exact:true})});
 const beforeWidth=(await header.boundingBox())!.width;
 expect(beforeWidth).toBeLessThan(95);
 const exchange=section.getByRole('columnheader').filter({has:page.getByRole('button',{name:'Resize Exc column',exact:true})});
 expect((await exchange.boundingBox())!.width).toBeLessThan(beforeWidth);
 await column.press('ArrowRight');
 await expect.poll(async()=>(await header.boundingBox())!.width).toBeGreaterThan(beforeWidth);
 const handle=section.getByRole('button',{name:'Resize row 1',exact:true});
 const row=section.getByRole('row').filter({has:page.getByRole('button',{name:'Resize row 1',exact:true})});
 const beforeHeight=(await row.boundingBox())!.height;
 await handle.scrollIntoViewIfNeeded();
 const box=(await handle.boundingBox())!;
 await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
 await page.mouse.down();
 await page.mouse.move(box.x+box.width/2,box.y+box.height/2+24);
 await page.mouse.up();
 await expect.poll(async()=>(await row.boundingBox())!.height).toBeGreaterThan(beforeHeight);
 await column.press('ArrowLeft');
 await column.press('ArrowLeft');
 await expect.poll(async()=>(await header.boundingBox())!.width).toBeLessThan(beforeWidth);
 const expandedHeight=(await row.boundingBox())!.height;
 await handle.press('ArrowUp');
 await handle.press('ArrowUp');
 await handle.press('ArrowUp');
 await expect.poll(async()=>(await row.boundingBox())!.height).toBeLessThan(expandedHeight);
});

test('slow access keeps the shell visible and reuses permission across routes',async({page})=>{
 await fixtures(page,'controller','light');
 let checks=0,release!:()=>void;
 const permissionReady=new Promise<void>(resolve=>{release=resolve;});
 await page.route(url=>url.pathname==='/rest/v1/profiles'&&url.searchParams.get('select')==='role,is_active',async route=>{
  checks++;await permissionReady;
  await route.fulfill({json:{role:'controller',is_active:true},headers:{'access-control-allow-origin':'*'}});
 });
 await page.goto('/controller/configuration');
 const main=page.getByRole('main');
 try {
  await expect(page.getByRole('navigation',{name:'Main navigation'})).toBeVisible();
  await expect(main.locator('[data-page-skeleton]')).toBeVisible();
  await expect(page.getByText(/checking access/i)).toHaveCount(0);
  await expect(main.getByRole('heading',{name:'Configuration'})).toHaveCount(0);
 } finally { release(); }
 await expect(main.locator('[data-page-skeleton]')).toHaveCount(0);
 await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Inventory'}).click();
 await expect(page).toHaveURL(/controller\/inventory/);
 await expect(main.getByRole('heading',{name:'Inventory'})).toBeVisible();
 expect(checks).toBe(1);
});

test('a valid session cannot mount a page for a different role',async({page})=>{
 await fixtures(page,'technician','light');
 let requests=0;
 await page.route('**/api/profiles',route=>{requests++;return route.fulfill({json:[]});});
 await page.goto('/admin/profiles');
 await expect(page).toHaveURL(/\/login$/);
 expect(requests).toBe(0);
});

test('forgot password requests a recovery link without exposing account membership',async({page})=>{
 await page.route('https://*.supabase.co/auth/v1/recover?*',async route=>{
  expect(route.request().postDataJSON().email).toBe('technician@example.invalid');
  expect(new URL(route.request().url()).searchParams.get('redirect_to')).toBe('http://127.0.0.1:4173/reset-password');
  await route.fulfill({status:200,json:{},headers:{'access-control-allow-origin':'*'}});
 });
 await page.goto('/login');
 await page.getByRole('link',{name:'Forgot password?'}).click();
 await page.getByLabel('Email address').fill('technician@example.invalid');
 await page.getByRole('button',{name:'Send reset link'}).click();
 await expect(page.getByRole('status')).toContainText('If the address is registered');
});

test('ordinary sign-in cannot unlock the recovery form',async({page})=>{
 await fixtures(page,'technician','light');
 await page.goto('/reset-password');
 await expect(page.getByRole('alert').filter({hasText:'invalid or expired'})).toBeVisible();
 await expect(page.getByLabel('New password',{exact:true})).toHaveCount(0);
});

test('change password rejects an incorrect current password before updating',async({page})=>{
 await fixtures(page,'technician','light');
 let updates=0;
 await page.route('https://*.supabase.co/auth/v1/**',async route=>{
  const url=new URL(route.request().url());
  if(url.pathname.endsWith('/token')&&url.searchParams.get('grant_type')==='password'){
   expect(route.request().postDataJSON().password).toBe('incorrect-test-password');
   await route.fulfill({status:400,json:{code:'invalid_credentials',msg:'Invalid credentials'},headers:{'access-control-allow-origin':'*'}});return;
  }
  if(route.request().method()==='PUT')updates++;
  await route.fallback();
 });
 await page.goto('/technician/change-password');
 await page.getByLabel('Current password').fill('incorrect-test-password');
 await page.getByLabel('New password',{exact:true}).fill('replacement-test-123');
 await page.getByLabel('Confirm new password').fill('replacement-test-123');
 await page.getByRole('button',{name:'Change password',exact:true}).click();
 await expect(page.getByRole('alert').filter({hasText:'Could not verify your current password'})).toBeVisible();
 expect(updates).toBe(0);
});

test('a recovery link can set a new password and clears its credentials from the URL',async({page})=>{
 const token=Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url')+'.'+Buffer.from(JSON.stringify({sub:uid,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.test';
 const user={id:uid,email:profile.email,aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},created_at:profile.created_at};
 let updates=0;
 await page.route('https://*.supabase.co/auth/v1/**',async route=>{
  if(route.request().method()==='PUT'){
   expect(route.request().postDataJSON()).toMatchObject({password:'replacement-test-123'});
   expect(route.request().headers().authorization).toBe('Bearer '+token);updates++;
  }
  await route.fulfill({status:200,json:user,headers:{'access-control-allow-origin':'*'}});
 });
 await page.goto('/reset-password#type=recovery&access_token='+token+'&refresh_token=test');
 await page.getByLabel('New password',{exact:true}).fill('replacement-test-123');
 await expect(page).toHaveURL(/\/reset-password$/);
 await page.getByLabel('Confirm new password').fill('replacement-test-123');
 await page.getByRole('button',{name:'Reset password',exact:true}).click();
 await expect(page.getByRole('status')).toContainText('Password updated');
 expect(updates).toBe(1);
});

test('Projects and Audit default to the latest month with records and allow older months',async({page})=>{
 await fixtures(page,'controller','light');
 const orders=[
  {id:ticketId,version:1,work_date:'2026-01-15T00:00:00.000Z',ticket_number:'JAN-ONLY'},
  {id:orderId,version:1,work_date:'2026-02-05T00:00:00.000Z',ticket_number:'FEB-LATEST'}
 ];
 await page.route('**/api/sheet-configurations?*',route=>route.fulfill({json:new URL(route.request().url()).searchParams.get('mode')==='months'?['2026-03']:[]}));
 const requests:Array<{mode:string|null;month:string|null}>=[];
 await page.route('**/api/service-delivery/workflow?*',route=>{
  const params=new URL(route.request().url()).searchParams,mode=params.get('mode'),month=params.get('month');
  if(mode==='months'||mode==='audit-months')return route.fulfill({json:['2026-02','2026-01']});
  if(mode==='metadata')return route.fulfill({json:{technicians:[]}});
  requests.push({mode,month});
  const matching=orders.filter(order=>!month||order.work_date.startsWith(month));
  return route.fulfill({json:mode==='audit'?matching.map(order=>({id:order.id,order,technician:'',response:{},issues:[],mappingIssues:[],submitted:false,ready:false})):matching});
 });
 for(const screen of ['projects','audit']){
  requests.length=0;
  await page.goto('/controller/'+screen);
  const month=page.getByRole('combobox',{name:'Month',exact:true});
  await expect(month).toHaveValue('2026-02');
  const table=page.locator('main table');
  if(screen==='projects')await expect(table.getByRole('textbox',{name:'Order row 1',exact:true})).toHaveValue('FEB-LATEST');
  else {
   await expect(table.getByRole('row',{name:/FEB-LATEST/})).toBeVisible();
   await expect(page.getByRole('region',{name:'Export Issues'})).toContainText('0 ready');
 }
  expect(requests.map(request=>request.month)).toEqual(['2026-02']);
  await month.selectOption('2026-01');
  if(screen==='projects')await expect(table.getByRole('textbox',{name:'Order row 1',exact:true})).toHaveValue('JAN-ONLY');
  else await expect(table.getByRole('row',{name:/JAN-ONLY/})).toBeVisible();
  expect(requests.map(request=>request.month)).toEqual(['2026-02','2026-01']);
  await month.selectOption('');
  if(screen==='projects')await expect(table.getByRole('textbox',{name:'Order row 2',exact:true})).toHaveValue('JAN-ONLY');
  else await expect(table.getByRole('row',{name:/FEB-LATEST/})).toBeVisible();
  expect(requests.map(request=>request.month)).toEqual(['2026-02','2026-01','']);
 }
});

test('Service Assurance Projects uses the shared grid layout, filters and sortable columns',async({page})=>{
 await fixtures(page,'controller','light');
 await page.setViewportSize({width:375,height:850});
 await page.route('**/api/projects',route=>route.fulfill({json:[{...project,code:'SERVICE_DELIVERY',name:'Service Assurance'}]}));
 const fields=[{key:'date',label:'Date',storage:'date',type:'text',excelColumn:'A'},{key:'ticket_number',label:'Ticket No',storage:'ticket_number',type:'text',excelColumn:'B'},{key:'status',label:'Status',storage:'status',type:'text',excelColumn:'C'}];
 await page.route('**/api/service-assurance/**',route=>route.fulfill({json:new URL(route.request().url()).pathname.endsWith('/metadata')?{fields,technicians:[]}:[]}));
 await page.route('**/api/service-assurance?*',route=>route.fulfill({json:new URL(route.request().url()).searchParams.get('mode')==='months'?['2026-09']:[
  {id:ticketId,version:1,date:'2026-09-10',ticket_number:'SA-101',status:'Open'},
  {id:orderId,version:1,date:'2026-09-20',ticket_number:'SA-102',status:'Resolved'}
 ]}));
 await page.goto('/controller/projects');
 const grid=page.getByRole('region',{name:'Service Assurance',exact:true});
 const cell=grid.getByRole('textbox',{name:'Ticket No, row 1',exact:true});
 await expect(cell).toHaveValue('SA-102');
 await grid.getByRole('button',{name:/A · Date/}).click();
 await expect(cell).toHaveValue('SA-101');
 await grid.getByRole('combobox',{name:'Status filter'}).selectOption('Resolved');
 await expect(cell).toHaveValue('SA-102');
 await grid.getByRole('textbox',{name:'Search tickets'}).fill('missing');
 await expect(grid.getByText('0 tickets', {exact:false})).toBeVisible();
 await noOverflow(page);
});

test.describe('touch layouts',()=>{
 test.use({hasTouch:true,isMobile:true,viewport:{width:320,height:720}});
 test('controller Projects uses the full phone width and tapping a grid cell opens editing',async({page})=>{
  await fixtures(page,'controller','light');
  await page.route('**/api/service-delivery/workflow?*',route=>{const mode=new URL(route.request().url()).searchParams.get('mode');return route.fulfill({json:mode==='months'?['2026-09']:mode==='metadata'?{technicians:[]}:[
   {id:ticketId,version:1,work_date:'2026-09-26',ticket_number:'DEL-1001'}
  ]});});
  await page.goto('/controller/projects');
  const grid=page.getByRole('region',{name:'Service Delivery',exact:true});
  await expect(grid.getByText('Swipe to see more columns. Tap a cell to edit.')).toBeVisible();
  await expect(page.getByRole('navigation',{name:'Main navigation'})).toBeHidden();
  await page.getByRole('button',{name:'Toggle menu'}).tap();
  await expect(page.getByRole('navigation',{name:'Main navigation'})).toBeVisible();
  await page.getByRole('button',{name:'Close sidebar',exact:true}).tap({position:{x:300,y:300}});
  const date=grid.getByRole('textbox',{name:'Date row 1',exact:true});
  await date.tap();
  await expect(date).toHaveAttribute('data-editing','true');
  await noOverflow(page);
 });

 test('technicians can use task cards, forms and inventory on a 320px phone',async({page})=>{
  await fixtures(page,'technician','light');
  await page.route('**/api/projects',route=>route.fulfill({json:[{...project,code:'SERVICE_DELIVERY',name:'Service Assurance'}]}));
  await page.route('**/api/service-assurance/tasks?*',route=>route.fulfill({json:new URL(route.request().url()).searchParams.get('mode')==='months'?['2026-09']:[{id:ticketId,date:'2026-09-26',ticket_number:'SA-1001',team_name:'Test Technician',old_serial:'OLD123',new_serial:'NEW123',submitted_at:null}]}));
  await page.route('**/api/service-assurance/responses/*',route=>route.fulfill({json:{id:ticketId,version:1,response_version:0,values:{},submitted_at:null}}));
  await page.route('**/api/service-delivery/workflow/*',route=>route.fulfill({json:{ticket:{ticket_number:'DEL-1001'},values:{B:profile.email,C:profile.full_name,D:'DEL-1001'},can_edit:true}}));
  await page.goto('/technician/projects');
  const task=page.getByRole('article').filter({hasText:'SA-1001'});
  await expect(task).toBeVisible();
  await task.getByRole('button',{name:'Fill response'}).tap();
  const dialog=page.getByRole('dialog');
  await expect(dialog.getByRole('button',{name:'Submit response'})).toBeAttached();
  expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  await dialog.getByRole('button',{name:'Close modal'}).tap();
  await page.goto('/technician/assurance-form/'+ticketId);
  await expect(page.getByRole('heading',{name:/Service Delivery Form/})).toBeVisible();
  await noOverflow(page);
  await page.getByRole('navigation',{name:'Technician pages'}).getByRole('link',{name:'To-Do'}).tap();
  await page.getByRole('button',{name:'Request Inventory',exact:true}).tap();
  await expect(page.getByRole('dialog',{name:'Request Inventory'})).toBeVisible();
  await noOverflow(page);
  await page.getByRole('button',{name:'Close modal'}).tap();
  await page.getByRole('navigation',{name:'Technician pages'}).getByRole('link',{name:'Submitted Orders'}).tap();
  await expect(page).toHaveURL(/\/technician\/submitted$/);
  await noOverflow(page);
 });
});
