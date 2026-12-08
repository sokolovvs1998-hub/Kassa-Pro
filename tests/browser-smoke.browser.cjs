const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const http=require('node:http');
const {chromium,webkit}=require('playwright');
const root=path.resolve(__dirname,'..');
async function withPage(engine,width,fn,webRoot=root,serviceWorkers='block'){
 const server=http.createServer(async(req,res)=>{
  try{
   const url=new URL(req.url,'http://localhost'),file=path.resolve(webRoot,'.'+(url.pathname==='/'?'/index.html':url.pathname));
   if(!file.startsWith(webRoot+path.sep))throw Error('path');
   const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript','.json':'application/json','.svg':'image/svg+xml'};
   res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');res.end(await fs.readFile(file));
  }catch(e){res.writeHead(404);res.end('Not found');}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 let browser;
 try{
  const launchOptions={headless:true};
  if(engine===chromium&&process.env.KASSA_CHROMIUM_PATH)launchOptions.executablePath=process.env.KASSA_CHROMIUM_PATH;
  browser=await engine.launch(launchOptions);
  const context=await browser.newContext({viewport:{width,height:844},serviceWorkers,acceptDownloads:true});
  const page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',d=>d.accept());
  const base='http://127.0.0.1:'+server.address().port+'/';
  await fn(page,base);
  assert.deepEqual(errors,[]);
  assert.equal(await page.locator('#errBanner').isVisible(),false,'section error banner');
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
}
for(const [name,engine,width] of [['Chromium',chromium,390],['WebKit',webkit,360]]){
 test(name+' first-run path keeps the example separate from personal data',async()=>withPage(engine,width,async(page,base)=>{
  await page.goto(base);
  assert.match(await page.locator('#gettingStarted').innerText(),/Начни с денег/);
  await page.locator('#startPrimary').click();
  assert.equal(await page.locator('#accWrap').isVisible(),true);
  await page.locator('#accName').fill('Моя карта');
  await page.locator('#accStart').fill('3000');
  await page.locator('#accSaveBtn').click();
  assert.match(await page.locator('#gettingStarted').innerText(),/Добавь первую трату/);
  const personal=await page.evaluate(()=>localStorage.getItem('kassa_pro_v2'));
  await page.locator('#startRestore').click();
  assert.equal(await page.locator('#importBtn').isVisible(),true);
  await page.locator('#tabMonth').click();
  await page.locator('#startDemo').click();
  await page.locator('#proDemoBadge').waitFor({state:'visible'});
  assert.equal(await page.evaluate(()=>localStorage.getItem('kassa_pro_v2')),personal);
  assert.equal(await page.locator('#gettingStarted').count(),0);
  await page.locator('#proDemoBadge').click();
  await page.locator('#gettingStarted').waitFor();
  assert.equal(await page.evaluate(()=>localStorage.getItem('kassa_pro_v2')),personal);
  await page.locator('#startPrimary').click();
  assert.equal(await page.locator('#sheetWrap').isVisible(),true);
  assert.equal(await page.locator('#segExp').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('#accountChoose').innerText(),'Моя карта');
  await page.locator('#amount').fill('100');
  await page.locator('#saveBtn').click();
  assert.equal(await page.locator('#gettingStarted').count(),0);
  assert.equal((await page.evaluate(()=>JSON.parse(localStorage.getItem('kassa_pro_v2')).txs)).length,1);
 }));
 test(name+' fresh start, isolated demo, widget configuration and analytics',async()=>withPage(engine,width,async(page,base)=>{
  await page.goto(base);
  await page.locator('#proDashboard').waitFor();
  const raw=await page.evaluate(()=>localStorage.getItem('kassa_pro_v2'));
  assert.ok(raw);
  await page.locator('#tabCap').click();
  assert.equal(await page.locator('#proCreditCenter').isVisible(),false);
  await page.goto(base+'?demo=1');
  await page.locator('#proDemoBadge').waitFor();
  assert.ok(await page.evaluate(()=>JSON.parse(localStorage.getItem('kassa_pro_v2_demo')).txs.length>=30));
  assert.equal(await page.evaluate(()=>localStorage.getItem('kassa_pro_v2')),raw);
  const categoryButton=page.locator('#proCategories .v3-category-drill').first();
  await categoryButton.waitFor();
  const category=await categoryButton.locator('span').evaluate(el=>el.firstChild.textContent);
  await categoryButton.click();
  assert.equal(await page.locator('#proHistoryFilters [data-filter="exp"]').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('#proHistoryCategory option:checked').textContent(),category);
  const cats=await page.locator('#history .tx[data-category]').evaluateAll(rows=>rows.map(row=>row.dataset.category));
  assert.ok(cats.length>0);
  assert.ok(cats.every(c=>c===category));
  await page.locator('#ledgerAdvanced > summary').click();
  await page.locator('#proHistoryCategory').selectOption('');
  assert.equal(await page.locator('#proHistoryCategory').inputValue(),'');
  await page.locator('#ledgerMode').selectOption('all');
  assert.ok((await page.locator('#proHistoryMeta').innerText()).includes('всё время'));
  await page.locator('#ledgerMode').selectOption('custom');
  await page.locator('#ledgerFrom').fill('2025-01-01');
  await page.locator('#ledgerTo').fill('2024-12-31');
  await page.locator('#ledgerApply').click();
  assert.ok((await page.locator('#ledgerDateError').innerText()).includes('Проверь даты'));
  await page.locator('#ledgerTo').fill('2099-12-31');
  await page.locator('#ledgerApply').click();
  assert.ok((await page.locator('#proHistoryMeta').innerText()).includes('2025-01-01'));
  const csvDownload=page.waitForEvent('download');
  await page.locator('#ledgerExport').click();
  assert.ok((await csvDownload).suggestedFilename().endsWith('.csv'));
  await page.locator('#ledgerClear').click();
  assert.equal(await page.locator('#ledgerMode').inputValue(),'month');
  await page.locator('#proHistoryFilters [data-filter="exp"]').click();
  await page.locator('#ledgerBulk summary').click();
  const bulk=page.locator('#bulkCat');await bulk.selectOption({index:1});
  await page.locator('#bulkApply').click();
  assert.ok((await page.locator('#proHistoryMeta').innerText()).includes('операций'));
  await page.locator('#tabCap').click();
  await page.locator('#proCalendarV3').waitFor();
  await page.locator('#proCalendarV3 [data-day="2"]').click();
  assert.equal(await page.locator('#proCalendarV3 [data-day="2"]').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('#proLoanCalc').isVisible(),false);
  await page.locator('[data-plan-section="forecast"]').click();
  assert.equal(await page.locator('#proForecast30').isVisible(),true);
  assert.equal(await page.locator('#proCalendarV3').isVisible(),false);
  await page.locator('[data-plan-section="goals"]').click();
  assert.equal(await page.locator('#proSavingsV3').isVisible(),true);
  await page.locator('[data-plan-section="credit"]').click();
  assert.equal(await page.locator('#proLoanCalc').isVisible(),true);
  await page.locator('#tabYear').click();
  await page.locator('#proCompare').waitFor();
  await page.locator('#proCompare [data-range="month"]').click();
  assert.ok((await page.locator('#compareResult').innerText()).includes('Доходы'));
  await page.locator('#compareDaily').click();
  assert.equal(await page.locator('#compareDaily').getAttribute('aria-pressed'),'true');
  assert.ok((await page.locator('#compareResult').innerText()).includes('Средние за календарный день'));
  const reportDownload=page.waitForEvent('download');
  await page.locator('#compareExport').click();
  assert.ok((await reportDownload).suggestedFilename().startsWith('kassa-comparison-'));
  const drill=page.locator('#compareResult [data-current]').first();
  if(await drill.count()){
    await drill.click();assert.equal(await page.locator('#ledgerMode').inputValue(),'custom');
    assert.equal(await page.locator('#proHistoryFilters [data-filter="exp"]').getAttribute('aria-pressed'),'true');
  }
  await page.locator('#tabSet').click();
  await page.locator('button[data-more-panel="widgets"]').click();
  await page.locator('#widgetPlanShortcut').click();
  await page.locator('#widget-plans-credit').uncheck();
  await page.locator('#widgetDone').click();
  await page.locator('#tabCap').click();
  assert.equal(await page.locator('#proCreditCenter').isVisible(),false);
  await page.locator('#tabSet').click();
  await page.locator('button[data-more-panel="widgets"]').click();
  await page.locator('#widgetPlanShortcut').click();
  await page.locator('#widget-plans-credit').check();
  await page.locator('#widgetDone').click();
  await page.locator('#tabCap').click();
  await page.locator('#proCreditCenter').waitFor();
  await page.locator('#tabSet').click();
  await page.locator('button[data-more-panel="data"]').click();
  await page.locator('#exportEncryptedBtn').click();
  await page.locator('#backupPassword').fill('synthetic browser password');
  await page.locator('#backupPasswordRepeat').fill('synthetic browser password');
  const downloading=page.waitForEvent('download');
  await page.locator('.v3-password-dialog button[type="submit"]').click();
  const download=await downloading;
  assert.ok(download.suggestedFilename().endsWith('.kassa'));
  await page.locator('#tabMonth').click();
  await page.locator('#proBank').click();
  await page.locator('#bankAccChips [data-a=""]').click();
  assert.ok((await page.locator('#bankAccChips [data-a=""]').getAttribute('class')).includes('sel'));
  const statement={name:'synthetic.csv',mimeType:'text/csv',buffer:Buffer.from('Дата;Сумма;Описание;ID операции\r\n2026-11-30;-123,45;"Тест; магазин\nвторая строка";synthetic-unique')};
  await page.locator('#bankFile').setInputFiles(statement);
  await page.locator('#bankImportBtn').click();
  await page.locator('#bankWrap').waitFor({state:'hidden'});
  const imported=await page.evaluate(()=>JSON.parse(localStorage.getItem('kassa_pro_v2_demo')).txs.filter(t=>t.ref==='synthetic-unique'));
  assert.equal(imported.length,1);assert.equal(imported[0].sum,123.45);assert.equal(imported[0].src,undefined);
  await page.locator('#proBank').click();
  await page.locator('#bankAccChips [data-a=""]').click();
  await page.locator('#bankFile').setInputFiles(statement);
  await page.locator('#bankResult').getByText('Нет новых операций для импорта.').waitFor();
  assert.equal(await page.locator('#bankImportBtn').isVisible(),false);
  await page.locator('#bankCancelBtn').click();
  await page.locator('#tabSet').click();
  await page.locator('button[data-more-panel="help"]').click();
  await page.locator('#proDemoRefresh').click();
  await page.locator('#proDashboard').waitFor();
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('kassa_pro_v2_demo')).txs.some(t=>t.ref==='synthetic-unique')),false);
  assert.equal(await page.evaluate(()=>localStorage.getItem('kassa_pro_v2')),raw);
  await page.locator('#proDemoBadge').click();
  await page.locator('#proDashboard').waitFor();
  assert.equal(await page.evaluate(()=>localStorage.getItem('kassa_pro_v2')),raw);
 }));
}

if(process.env.KASSA_REACT_SMOKE==='1'){
 for(const [name,engine,width] of [['Chromium',chromium,390],['WebKit',webkit,360]]){
  test(name+' React preview mounts components and navigates to exact category',async()=>withPage(engine,width,async(page,base)=>{
   await page.goto(base+'?demo=1');
   await page.locator('[data-kassa-react="trend"]').waitFor();
   await page.locator('[data-kassa-react="expenses"]').waitFor();
   const category=page.locator('[data-kassa-react="expenses"] .v3-category-drill').first();
   const name=await category.locator('span').evaluate(el=>el.firstChild.textContent);
   await category.click();
   assert.equal(await page.locator('#proHistoryCategory option:checked').textContent(),name);
   await page.locator('#tabMonth').click();
   await page.locator('[data-kassa-react="trend"] .pro-chart-month').first().click();
   assert.equal(await page.locator('[data-kassa-react="trend"] .pro-chart-month').first().getAttribute('aria-pressed'),'true');
   await page.locator('#proTrendOpen').click();
   await page.locator('[data-kassa-react="trend"]').waitFor();
   assert.ok(await page.evaluate(()=>localStorage.getItem('kassa_pro_v31_react_lab_demo')));
   assert.equal(await page.evaluate(()=>localStorage.getItem('kassa_pro_v2')),null);
  },path.join(root,'dist','react-preview')));
 }
}

for(const [name,engine,width] of [['Chromium',chromium,390],['WebKit',webkit,360]]){
 test(name+' concurrent tab cannot overwrite newer records',async()=>withPage(engine,width,async(page,base)=>{
  await page.goto(base);
  await page.locator('#proDashboard').waitFor();
  const other=await page.context().newPage();
  await other.goto(base);
  await other.locator('#proDashboard').waitFor();
  await other.locator('#tabSet').click();
  await other.locator('button[data-more-panel="appearance"]').first().click();
  await other.locator('#proFont').selectOption('large');
  await page.locator('#storageWarning').waitFor();
  await page.locator('#storageRetry').click();
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('kassa_pro_v2')).settings.proFont),'large');
  assert.equal(await page.locator('#storageWarning').isVisible(),true);
  const downloading=page.waitForEvent('download');
  await page.locator('#storageDraft').click();
  assert.ok((await downloading).suggestedFilename().startsWith('kassa-unsaved-'));
  await page.locator('#storageReload').click();
  await page.locator('#proDashboard').waitFor();
  assert.equal(await page.locator('#storageWarning').isVisible(),false);
  assert.equal(await page.locator('body').getAttribute('data-font'),'large');
  await other.close();
 }));
}

for(const [name,engine,width] of [['Chromium',chromium,320],['WebKit',webkit,390]]){
 test(name+' More directory and searchable help',async()=>withPage(engine,width,async(page,base)=>{
  await page.goto(base+'?demo=1');
  await page.locator('#tabSet').click();
  assert.equal(await page.locator('#moreMenu').isVisible(),true);
  assert.equal(await page.locator('#proFont').isVisible(),false);
  await page.locator('button[data-more-tool="plans"]').click();
  assert.equal(await page.locator('#plansList').isVisible(),true);
  assert.equal(await page.locator('#sixForecast').isVisible(),false);
  await page.locator('#toolBack').click();
  await page.locator('button[data-more-panel="help"]').click();
  await page.locator('#faqBtn').click();
  await page.locator('#faqSearch').fill('заведомо отсутствующая фраза');
  assert.equal(await page.locator('#faqEmpty').isVisible(),true);
  await page.locator('#faqSearch').fill('импортировать выписку');
  await page.locator('#faqWrap details:visible summary').first().click();
  await page.locator('#faqWrap details:visible [data-faq-go="bank"]').click();
  assert.equal(await page.locator('#bankBtn').isVisible(),true);
  assert.equal(await page.locator('#proFont').isVisible(),false);
 }));
}

for(const [name,engine,width] of [['Chromium',chromium,320],['WebKit',webkit,390]]){
 test(name+' navigation never covers final controls at mobile viewport heights',async()=>withPage(engine,width,async(page,base)=>{
  await page.goto(base+'?demo=1');
  for(const height of [844,620,480]){
    await page.setViewportSize({width,height});
    for(const [tab,target] of [['tabMonth','#proDashboard .v3-widget-customize'],['tabHistory','#history'],['tabYear','#yearCats'],['tabCap','#proPlanning .v3-widget-customize'],['tabSet','#moreMenu [data-more-panel="diagnostics"]']]){
      await page.locator('#'+tab).click();await page.locator(target).waitFor();
      const bounds=await page.evaluate(selector=>{
        const sc=document.querySelector('#proScroll'),nav=document.querySelector('.mode-tabs'),el=document.querySelector(selector);
        sc.scrollTop=sc.scrollHeight;
        const a=sc.getBoundingClientRect(),b=nav.getBoundingClientRect(),c=el.getBoundingClientRect();
        return {contentBottom:a.bottom,navTop:b.top,navBottom:b.bottom,lastBottom:c.bottom,viewport:window.visualViewport?.height||innerHeight,scrollY:window.scrollY};
      },target);
      assert.ok(bounds.contentBottom<=bounds.navTop+1,JSON.stringify(bounds));
      assert.ok(bounds.navBottom<=bounds.viewport+1,JSON.stringify(bounds));
      assert.ok(bounds.lastBottom<=bounds.navTop+1,JSON.stringify(bounds));
      assert.equal(bounds.scrollY,0);
    }
  }
  await page.locator('#tabMonth').click();
  await page.locator('#proDashboard .v3-widget-customize').click();
  assert.equal(await page.locator('#widgetWrap').isVisible(),true);
  await page.locator('#widget-home-budget').uncheck();
  assert.equal(await page.locator('#proBudget').isVisible(),false);
  await page.locator('#widget-home-budget').check();
  assert.equal(await page.locator('#proBudget').isVisible(),true);
  await page.locator('#widgetDone').click();
  await page.locator('#proBudget [data-help="proBudget"]').click();
  assert.equal(await page.locator('#miniHelpWrap').isVisible(),true);
  assert.ok((await page.locator('#miniHelpExample').innerText()).includes('20 000'));
  await page.locator('#miniHelpFull').click();
  assert.equal(await page.locator('#faqWrap').isVisible(),true);
  assert.ok(await page.locator('#faqWrap details:visible').count()>0);
  await page.locator('#faqCancelBtn').click();
  await page.locator('#tabSet').click();
  await page.locator('button[data-more-panel="help"]').click();
  await page.locator('#faqBtn').click();
  assert.ok(await page.locator('#faqWrap details').count()>=35);
  await page.locator('#faqTopics button').filter({hasText:'Кредиты'}).click();
  assert.equal(await page.locator('#faqWrap details:visible').count(),4);
  await page.locator('#faqSearch').fill('досрочное');
  assert.equal(await page.locator('#faqWrap details:visible').count(),1);
  await page.locator('#faqWrap details:visible summary').click();
  await page.locator('#faqWrap details:visible [data-faq-go="plan:credit"]').click();
  assert.equal(await page.locator('#proLoanCalc').isVisible(),true);
 }));
}

for(const [name,engine,width] of [['Chromium',chromium,320],['WebKit',webkit,390]]){
 test(name+' compact entry validates amount, preserves edits and returns to origin',async()=>withPage(engine,width,async(page,base)=>{
  await page.goto(base+'?demo=1');
  await page.locator('#hybridAdd').click();
  assert.equal(await page.locator('#txExtras').isVisible(),true);
  assert.equal(await page.locator('#txOptional').evaluate(el=>el.open),false);
  await page.locator('#txOptional summary').click();
  assert.equal(await page.locator('#txExtras').isVisible(),true);
  assert.notEqual(await page.locator('#amount').evaluate(el=>document.activeElement===el),true);
  await page.locator('#amount').fill('12abc');
  await page.locator('#saveBtn').click();
  assert.equal(await page.locator('#txFormError').isVisible(),true);
  await page.locator('#amount').fill('123,45');
  await page.locator('#note').fill('Проверка быстрой записи');
  await page.locator('#saveBtn').click();
  await page.locator('#sheetWrap').waitFor({state:'hidden'});
  const rec=await page.evaluate(()=>JSON.parse(localStorage.getItem('kassa_pro_v2_demo')).txs.find(t=>t.note==='Проверка быстрой записи'));
  assert.equal(rec.sum,123.45);
  await page.locator('#tabHistory').click();
  await page.locator('#searchIn').fill('Проверка быстрой записи');
  await page.locator('#history .tx').first().click();
  assert.ok(await page.locator('#note').isVisible());
  await page.locator('#amount').fill('124,50');
  await page.locator('#saveBtn').click();
  await page.locator('#sheetWrap').waitFor({state:'hidden'});
  assert.equal(await page.locator('#tabHistory').getAttribute('aria-current'),'page');
  assert.equal(await page.evaluate(id=>JSON.parse(localStorage.getItem('kassa_pro_v2_demo')).txs.find(t=>t.id===id).sum,rec.id),124.5);
  await page.locator('#tabMonth').click();
  const recent=page.locator('#proRecent [data-recent]').first();
  await recent.click();
  assert.equal(await page.locator('#txTitle').innerText(),'Изменить запись');
  await page.locator('#cancelBtn').click();
 }));
}

for(const [name,engine,width] of [['Chromium',chromium,320],['WebKit',webkit,390]]){
 test(name+' widgets reorder by dragging and preserve order after reload',async()=>withPage(engine,width,async(page,base)=>{
  await page.goto(base+'?demo=1');
  await page.locator('#proDashboard .v3-widget-customize').click();
  const rows=page.locator('#widgetRows [data-widget-row]');
  const readOrder=()=>rows.evaluateAll(els=>els.map(el=>el.dataset.widgetRow));
  const before=await readOrder();
  const first=rows.first().locator('[data-widget-handle]'),third=rows.nth(2);
  await first.scrollIntoViewIfNeeded();
  const a=await first.boundingBox(),z=await third.boundingBox();
  await page.mouse.move(a.x+a.width/2,a.y+a.height/2);
  await page.mouse.down();
  await page.mouse.move(z.x+20,z.y+z.height*.8,{steps:10});
  await page.mouse.up();
  const expected=[before[1],before[2],before[0],...before.slice(3)];
  assert.deepEqual(await readOrder(),expected);
  await page.locator('#widgetDone').click();
  await page.reload();
  await page.locator('#proDashboard .v3-widget-customize').click();
  assert.deepEqual(await readOrder(),expected);
  await rows.first().locator('[data-widget-handle]').focus();
  await page.keyboard.press('ArrowDown');
  assert.deepEqual(await readOrder(),[expected[1],expected[0],...expected.slice(2)]);
  await rows.first().locator('[data-widget-handle]').click();
  const select=rows.first().locator('[data-widget-position]');
  assert.equal(await select.isVisible(),true);
  await select.selectOption('2');
  const now=await readOrder();
  assert.equal(now[2],expected[1]);
  await page.locator('#widgetDone').click();
 }));
}

for(const [name,engine,width] of [['Chromium',chromium,320],['WebKit',webkit,390]]){
 test(name+' compact card persistence and favorite confirmation',async()=>withPage(engine,width,async(page,base)=>{
  await page.goto(base+'?demo=1');
  const budget=page.locator('#proBudget');
  await budget.locator('.home-density-toggle').click();
  assert.equal(await budget.getAttribute('data-compact'),'true');
  await page.reload();
  assert.equal(await budget.getAttribute('data-compact'),'true');
  await budget.locator('.home-density-toggle').click();
  assert.equal(await budget.getAttribute('data-compact'),'false');
  assert.equal(await page.locator('#proDaily .home-allocation').isVisible(),true);
  await page.locator('#favoriteManage').click();
  await page.locator('#tplName').fill('Избранное тест');
  await page.locator('#tplSum').fill('150');
  await page.locator('#tplSaveBtn').click();
  await page.locator('#tplList [data-pin]').last().click();
  await page.locator('#tplCancelBtn').click();
  const count=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('kassa_pro_v2_demo')).txs.length);
  const before=await count();
  await page.locator('#proFavorites [data-favorite]').filter({hasText:'Избранное тест'}).click();
  assert.equal(await page.locator('#amount').inputValue(),'150');
  assert.equal(await count(),before);
  await page.locator('#saveBtn').click();
  await page.locator('#sheetWrap').waitFor({state:'hidden'});
  assert.equal(await count(),before+1);
 }));
}

for(const [name,engine,width] of [['Chromium',chromium,320],['WebKit',webkit,390]]){
 test(name+' Studio visual edition fits all screens and retains controls',async()=>withPage(engine,width,async(page,base)=>{
  await page.goto(base+'?demo=1');
  const folder=path.join(root,'artifacts','studio');
  if(process.env.KASSA_STUDIO_SCREENSHOTS==='1')await fs.mkdir(folder,{recursive:true});
  for(const [tab,title] of [['tabMonth','Обзор'],['tabHistory','История'],['tabYear','Аналитика'],['tabAccounts','Капитал'],['tabCap','Планы'],['tabSet','Настройки']]){
   await page.locator('#'+tab).click();
   assert.equal(await page.locator('#screenTitle').innerText(),title);
   const fit=await page.evaluate(()=>{const s=document.querySelector('#proScroll'),n=document.querySelector('.mode-tabs');return s.scrollWidth<=s.clientWidth+1&&s.getBoundingClientRect().bottom<=n.getBoundingClientRect().top+1;});
   assert.ok(fit,tab+' width and navigation');
   if(process.env.KASSA_STUDIO_SCREENSHOTS==='1')await page.screenshot({path:path.join(folder,name+'-'+tab+'.png'),animations:'disabled'});
  }
  await page.locator('#tabMonth').click();
  await page.locator('#screenPrivacy').click();
  assert.equal(await page.locator('body').evaluate(el=>el.classList.contains('pro-privacy')),true);
  await page.locator('#screenPrivacy').click();
  await page.locator('#hybridAdd').click();
  assert.equal(await page.locator('#amount').isVisible(),true);
  if(process.env.KASSA_STUDIO_SCREENSHOTS==='1')await page.screenshot({path:path.join(folder,name+'-entry.png'),animations:'disabled'});
  await page.locator('#cancelBtn').click();
  await page.locator('#themeBtn').click();
  assert.ok(['light','dark'].includes(await page.locator('html').getAttribute('data-scheme')));
  if(process.env.KASSA_STUDIO_SCREENSHOTS==='1')await page.screenshot({path:path.join(folder,name+'-alternate-theme.png'),animations:'disabled'});
 }));
}

for(const [name,engine,width] of [['Chromium',chromium,320],['WebKit',webkit,390]])test(name+' presents a direct payment route and a compact planning overview',async()=>withPage(engine,width,async(page,base)=>{
 await page.goto(base+'?demo=1');
 await page.locator('#proUpcomingOpen').click();
 assert.equal(await page.locator('#plansList').isVisible(),true);
 await page.locator('#tabCap').click();
 assert.equal(await page.locator('.plan-overview-hero h2').count(),0);
 assert.equal(await page.locator('#proPlanSectionTitle').isVisible(),false);
 assert.equal(await page.locator('#planManage').isVisible(),true);
 await page.locator('#planManage').click();
 assert.equal(await page.locator('#plansList').isVisible(),true);
 await page.locator('#tabHistory').click();
 await page.locator('#proHistoryFilters [data-filter="exp"]').click();
 assert.equal(await page.locator('#proHistorySummary > div').count(),1);
 assert.match(await page.locator('#proHistorySummary').textContent(),/Расходы/);
 await page.locator('#proHistoryFilters [data-filter="transfer"]').click();
 assert.equal(await page.locator('#proHistorySummary').isVisible(),false);
 await page.locator('#tabMonth').click();
 await page.locator('#hybridAdd').click();
 await page.locator('[data-express="invest"]').click();
 await page.locator('#cancelBtn').click();
 await page.locator('#hybridAdd').click();
 assert.equal(await page.locator('#segExp').getAttribute('aria-pressed'),'true');
}));

if(process.env.KASSA_STUDIO_SCREENSHOTS==='1')for(const [name,engine] of [['Chromium',chromium],['WebKit',webkit]])test(name+' design matrix keeps navigation and primary screens within the viewport',async()=>withPage(engine,390,async(page,base)=>{
 const folder=path.join(root,'artifacts','studio');await fs.mkdir(folder,{recursive:true});
 await page.goto(base+'?demo=1');
 const tabs=['tabMonth','tabHistory','tabAccounts','tabYear','tabCap','tabSet'];
 const capture=async(label,items)=>{
  for(const tab of items){
   await page.locator('#'+tab).click();
   const fit=await page.evaluate(()=>{const s=document.querySelector('#proScroll'),n=document.querySelector('.mode-tabs'),right=s.getBoundingClientRect().right;return {scrollWidth:s.scrollWidth,clientWidth:s.clientWidth,scrollBottom:s.getBoundingClientRect().bottom,navTop:n.getBoundingClientRect().top,overflow:[...s.querySelectorAll('*')].filter(el=>el.getBoundingClientRect().right>right+1).slice(0,8).map(el=>[el.tagName,el.id,el.className?.baseVal||el.className,Math.round(el.getBoundingClientRect().right-right)])};});
   await page.screenshot({path:path.join(folder,name+'-'+label+'-'+tab+'.png'),animations:'disabled'});
   assert.ok(fit.overflow.length===0&&fit.scrollBottom<=fit.navTop+1,name+' '+label+' '+tab+' '+JSON.stringify(fit));
  }
 };
 for(const width of [320,360,390,412,430,760]){await page.setViewportSize({width,height:844});await capture('light-'+width,tabs);}
 await page.setViewportSize({width:390,height:844});
 await page.evaluate(()=>{DB.settings.theme='dark';applyTheme();render();});await capture('dark-390',tabs);
 await page.evaluate(()=>{DB.settings.theme='light';DB.settings.proFont='xl';DB.settings.proSimple=false;applyTheme();render();});await capture('xl-390',tabs);
 await page.evaluate(()=>{DB.settings.proSimple=true;render();});await capture('simple-xl-390',['tabMonth','tabHistory','tabCap','tabSet']);
 await page.locator('#tabMonth').click();await page.locator('#hybridAdd').click();
 await page.screenshot({path:path.join(folder,name+'-simple-xl-390-entry.png'),animations:'disabled'});
}));

test('Home keeps the last actual entry from an older month and respects saved palette shape',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base);
 await page.evaluate(()=>{
   const key='kassa_pro_v2',db=JSON.parse(localStorage.getItem(key)),now=new Date(),old=proISO(new Date(now.getFullYear(),now.getMonth()-1,20)),future=proISO(new Date(now.getFullYear(),now.getMonth()+1,20));
   db.txs=[{id:'older-entry',date:old,type:'exp',sum:345,cat:'Еда'},{id:'scheduled-entry',date:future,type:'exp',sum:900,cat:'Будущее'}];db.settings.palette='graphite';db.settings.theme='dark';localStorage.setItem(key,JSON.stringify(db));
 });
 await page.reload();
 assert.match(await page.locator('#proRecent').textContent(),/Еда/);
 assert.doesNotMatch(await page.locator('#proRecent').textContent(),/Будущее/);
 const shape=await page.locator('#proDashboard .pro-hero').evaluate(el=>({radius:getComputedStyle(el).borderRadius,background:getComputedStyle(el).backgroundImage,color:getComputedStyle(el).backgroundColor,token:getComputedStyle(document.documentElement).getPropertyValue('--radius').trim()}));
 assert.equal(shape.radius,shape.token);
 assert.match(shape.background,/linear-gradient/);
 assert.equal(shape.color,'rgb(10, 11, 12)');
}));

for(const [name,engine,width] of [['Chromium',chromium,320],['WebKit',webkit,390]]){
 test(name+' annual analytics charts open source operations and keep monthly overview',async()=>withPage(engine,width,async(page,base)=>{
  await page.goto(base+'?demo=1');
  await page.locator('#tabYear').click();
  assert.equal(await page.locator('#ybars button.ycol').count(),12);
  assert.equal(await page.locator('#sbars button.ycol').count(),12);
  assert.ok(await page.evaluate(()=>Boolean(document.querySelector('#ybars').compareDocumentPosition(document.querySelector('#proYearMonths')) & Node.DOCUMENT_POSITION_FOLLOWING)));
  const before=await page.evaluate(()=>JSON.parse(localStorage.getItem('kassa_pro_v2_demo')).txs);
  await page.locator('#ybars button').first().focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#screenTitle').innerText(),'История');
  assert.equal(await page.locator('#ledgerMode').inputValue(),'month');
  assert.match(await page.locator('#proHistoryMeta').innerText(),/январь/i);
  await page.locator('#tabYear').click();
  await page.locator('#proYearMonths button').first().click();
  assert.equal(await page.locator('#screenTitle').innerText(),'Обзор');
  assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('kassa_pro_v2_demo')).txs),before);
 }));
}

test('web preview does not expose Android-only release controls',async()=>withPage(chromium,390,async(page,base)=>{
  await page.goto(base+'?demo=1');
  await page.locator('#tabSet').click();
  await page.locator('[data-more-panel="help"]').click();
  assert.equal(await page.locator('#familyUpdatePanel').isVisible(),false);
  assert.equal(await page.locator('#proDemoToggle').isVisible(),true);
}));

for(const [name,engine,width] of [['Chromium',chromium,320],['WebKit',webkit,390]]){
 test(name+' compares a backup before restore, supports cancel and keeps a rollback copy',async()=>withPage(engine,width,async(page,base)=>{
  await page.goto(base);
  await page.locator('#tabSet').click();
  await page.locator('[data-more-panel="data"]').click();
  const raw=()=>page.evaluate(()=>localStorage.getItem('kassa_pro_v2'));
  const initial=await raw();
  const incoming={...JSON.parse(initial),txs:[
   {id:'restore-2',type:'exp',sum:50,date:'2026-03-01'},
   {id:'restore-1',type:'inc',sum:300,date:'2026-01-02'}
  ],extension:{retain:true}};
  const file={name:'Моя копия.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(incoming))};
  const input=page.locator('#importFile'),review=page.locator('#restoreReview');
  await input.setInputFiles(file);
  await review.waitFor();
  const operations=review.getByRole('row',{name:/Операции/});
  assert.deepEqual(await operations.locator('td').allTextContents(),['0','2']);
  assert.equal(await review.locator('#restoreReviewFile').innerText(),file.name);
  assert.match(await review.innerText(),/2026-01 — 2026-03/);
  assert.ok(await review.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  assert.equal(await raw(),initial);
  if(process.env.KASSA_STUDIO_SCREENSHOTS==='1'){
   const folder=path.join(root,'artifacts','studio');
   await fs.mkdir(folder,{recursive:true});
   await page.screenshot({path:path.join(folder,name+'-restore.png'),animations:'disabled'});
  }
  await review.getByRole('button',{name:'Отмена'}).click();
  await review.waitFor({state:'hidden'});
  await page.locator('#importBtn:enabled').waitFor();
  assert.equal(await raw(),initial);

  await input.setInputFiles({...file,buffer:Buffer.from('{"txs":[null]}')});
  await page.getByText(/Восстановление не выполнено/).waitFor();
  assert.equal(await raw(),initial);
  await input.setInputFiles(file);
  await review.getByRole('button',{name:'Заменить данные'}).click();
  await page.getByText(/Копия восстановлена/).waitFor();
  assert.deepEqual(JSON.parse(await raw()),incoming);
  assert.equal(await page.evaluate(()=>localStorage.getItem('kassa_pro_v2_before_restore')),initial);
  await page.reload();
  await page.locator('#proDashboard').waitFor();
  assert.deepEqual(JSON.parse(await raw()).txs,incoming.txs);
 }));
}

test('Chromium Android bridge exports the saved ledger and reports no full backup for unsaved edits',async()=>withPage(chromium,390,async(page,base)=>{
 await page.addInitScript(()=>{
  window.backups=[];
  window.KassaAndroid={
   familyUpdatesAvailable:()=>true,installedVersion:()=>'test',lastBackupSavedAt:()=>0,
   exportText:()=>{},exportBackupText:(name,text)=>window.backups.push(JSON.parse(text))
  };
 });
 await page.goto(base);
 assert.equal(await page.locator('#backupReminder').isVisible(),false);
 await page.locator('#tabSet').click();
 await page.locator('[data-more-panel="data"]').click();
 await page.locator('#exportBtn').click();
 assert.equal(await page.evaluate(()=>JSON.stringify(backups[0])===localStorage.getItem('kassa_pro_v2')),true);
 await page.evaluate(()=>{
  DB.txs.push({type:'inc',date:'invalid',sum:25});
  if(save())throw Error('Invalid save accepted');
 });
 await page.locator('#exportBtn').evaluate(button=>button.click());
 assert.equal(await page.evaluate(()=>backups.length),1);
 assert.equal(await page.locator('#storageWarning').isVisible(),true);
 // The draft remains available without affecting the full backup receipt.
 await page.locator('#storageDraft').click();
 assert.equal(await page.evaluate(()=>backups.length),1);
}));

test('Chromium balance forms preserve drafts and allow one successful retry',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base);
 await page.locator('#tabSet').click();
 await page.locator('[data-more-go]').click();
 await page.locator('#proNewAccount').click();
 await page.locator('#accName').fill('Карта для проверки');
 await page.locator('#accStart').fill('15 рублей');
 const raw=()=>page.evaluate(()=>localStorage.getItem('kassa_pro_v2'));
 const before=await raw();
 await page.locator('#accSaveBtn').click();
 assert.equal(await page.locator('#accWrap').isVisible(),true);
 assert.equal(await raw(),before);
 await page.locator('#accStart').fill('12 345,67');
 await page.evaluate(()=>{
  const set=Storage.prototype.setItem;
  Storage.prototype.setItem=function(key,value){
   if(key==='kassa_pro_v2'){
    Storage.prototype.setItem=set;
    throw new DOMException('Quota exceeded','QuotaExceededError');
   }
   return set.call(this,key,value);
  };
 });
 await page.locator('#accSaveBtn').click();
 assert.equal(await page.locator('#accStart').inputValue(),'12 345,67');
 assert.equal(await raw(),before);
 await page.locator('#accSaveBtn').click();
 await page.locator('#accWrap').waitFor({state:'hidden'});
 const accounts=JSON.parse(await raw()).accounts.filter(a=>a.name==='Карта для проверки');
 assert.equal(accounts.length,1);
 assert.equal(accounts[0].start,12345.67);
 await page.locator('#proWalletEdit').click();
 await page.locator('#handStart').fill('-1 200,50');
 await page.locator('#handSaveBtn').click();
 assert.equal(JSON.parse(await raw()).settings.handStart,-1200.5);
}));

for(const [name,engine] of [['Chromium',chromium],['WebKit',webkit]]){
 test(name+' keeps keyboard opt-in and opens the selected annual expense category',async()=>withPage(engine,360,async(page,base)=>{
  await page.goto(base+'?demo=1');
  await page.locator('#hybridAdd').click();
  assert.equal(await page.locator('#amount').evaluate(el=>el===document.activeElement),false);
  await page.locator('#cancelBtn').click();
  await page.locator('#tabYear').click();
  const button=page.locator('#yearCats [data-category]').first();
  const category=await button.getAttribute('data-category');
  await button.click();
  assert.equal(await page.locator('#ledgerMode').inputValue(),'custom');
  assert.equal(await page.locator('#proHistoryCategory option:checked').textContent(),category);
  const from=await page.locator('#ledgerFrom').inputValue(),today=await page.evaluate(()=>proISO(new Date()));
  assert.match(from,/-01-01$/);
  assert.equal(await page.locator('#ledgerTo').inputValue(),from.slice(0,4)===today.slice(0,4)?today:from.slice(0,4)+'-12-31');
 }));
}

for(const [name,engine] of [['Chromium',chromium],['WebKit',webkit]]){
 test(name+' navigator covers all horizons and never modifies financial history',async()=>withPage(engine,360,async(page,base)=>{
  await page.goto(base+'?demo=1');
  const before=await page.evaluate(()=>localStorage.getItem('kassa_pro_v2_demo'));
  await page.locator('#tabCap').click();
  await page.locator('[data-plan-section="forecast"]').click();
  for(const days of [7,30,60,90]){
   await page.locator('[data-horizon="'+days+'"]').click();
   assert.equal(await page.locator('#navigatorDay').getAttribute('max'),String(days));
   assert.ok(await page.locator('#proForecast30 .pro-chart').evaluate(el=>el.getBoundingClientRect().width>250));
   assert.equal(await page.locator('#proForecast30 .v3-ledger-actions').first().locator(':scope > button').count(),4);
   await page.locator('#navigatorDay').fill(String(days));
   assert.ok((await page.locator('#navigatorDetail').innerText()).includes('Остаток к концу дня'));
  }
  assert.equal(await page.evaluate(()=>localStorage.getItem('kassa_pro_v2_demo')),before);
  assert.ok(await page.locator('#proForecast30').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 }));
}

test('Chromium navigator on 1000, 10000 and 50000 records preserves its source',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base+'?demo=1');
 for(const count of [1000,10000,50000]){
  const result=await page.evaluate(count=>{
   DB.txs=Array.from({length:count},(_,i)=>({id:'perf-'+i,type:i%3?'exp':'inc',sum:i%100+1,date:'2026-'+String(i%12+1).padStart(2,'0')+'-01',cat:'Еда'}));
   const source=JSON.stringify(DB.txs),start=performance.now();
   viewMode='plan';render();navigatorHorizon=90;renderNavigator();
   const elapsed=performance.now()-start;
   return {elapsed,unchanged:JSON.stringify(DB.txs)===source,days:$('navigatorDay').max};
  },count);
  assert.equal(result.unchanged,true);assert.equal(result.days,'90');
  console.log('navigator operations='+count+' renderMs='+result.elapsed.toFixed(1));
 }
}));

test('Chromium compares isolated cash scenarios and clears them',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base+'?demo=1');
 const before=await page.evaluate(()=>localStorage.getItem('kassa_pro_v2_demo'));
 await page.locator('#tabCap').click();
 await page.locator('[data-plan-section="forecast"]').click();
 await page.locator('#proPurchase').fill('1000');
 await page.locator('#scenarioIncome').fill('-10');
 await page.locator('#scenarioHorizon').selectOption('90');
 await page.locator('#scenarioCompare').click();
 await page.locator('#scenarioIncome').fill('20');
 await page.locator('#scenarioCompare').click();
 assert.equal(await page.locator('#scenarioComparison h4').count(),2);
 assert.equal(await page.evaluate(()=>localStorage.getItem('kassa_pro_v2_demo')),before);
 await page.locator('#scenarioClear').click();
 assert.equal(await page.locator('#scenarioComparison h4').count(),0);
}));

test('Chromium native reminder settings, quick entry and PDF preserve the ledger',async()=>withPage(chromium,390,async(page,base)=>{
 await page.addInitScript(()=>{
  window.nativeCalls=[];
  window.KassaAndroid={remindersAvailable:()=>true,
   reminderStatus:()=>JSON.stringify({enabled:false,time:'09:00',permitted:true}),
   configureReminders:(enabled,time)=>nativeCalls.push({enabled,time}),
   printReport:html=>nativeCalls.push({html})};
 });
 await page.goto(base);
 await page.locator('#proDashboard').waitFor();
 const before=await page.evaluate(()=>localStorage.getItem('kassa_pro_v2'));
 await page.evaluate(()=>openMore('appearance'));
 assert.equal(await page.locator('#nativeReminders').isVisible(),true);
 await page.locator('#remindersEnabled').check();await page.locator('#reminderTime').fill('18:30');
 await page.locator('#reminderSave').click();
 assert.deepEqual(await page.evaluate(()=>nativeCalls[0]),{enabled:true,time:'18:30'});
 await page.evaluate(()=>window.proHandleNativeAction('inc'));
 assert.equal(await page.locator('#segInc').getAttribute('aria-pressed'),'true');
 await page.locator('#amount').fill('125');
 await page.evaluate(()=>window.proHandleNativeAction('exp'));
 assert.equal(await page.locator('#amount').inputValue(),'125');
 assert.equal(await page.locator('#segInc').getAttribute('aria-pressed'),'true');
 await page.evaluate(()=>closeTxSheet());
 await page.evaluate(()=>openMore('data'));
 await page.locator('#reportPdf').click();
 assert.match(await page.evaluate(()=>nativeCalls.at(-1).html),/Итоги месяца/);
 assert.equal(await page.evaluate(()=>localStorage.getItem('kassa_pro_v2')),before);
}));

test('Chromium PDF web preview renders locally and does not change finance data',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base+'?demo=1');
 await page.locator('#proDemoBadge').waitFor();
 const before=await page.evaluate(()=>localStorage.getItem('kassa_pro_v2_demo'));
 await page.evaluate(()=>openMore('data'));
 await page.locator('#reportPeriod').selectOption('year');
 await page.locator('#reportPdf').click();
 await page.frameLocator('#reportFrame').locator('h1').waitFor();
 assert.equal(await page.frameLocator('#reportFrame').locator('h1').textContent(),'Итоги года');
 await page.locator('#reportClose').click();
 assert.equal(await page.locator('#reportPreview').isVisible(),false);
 assert.equal(await page.evaluate(()=>localStorage.getItem('kassa_pro_v2_demo')),before);
}));

test('Chromium Adaptive Express Entry records every operation type without double counting transfers',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base);
 await page.locator('#proDashboard').waitFor();
 const start=await page.evaluate(()=>DB.txs.length);
 for(const [mode,amount] of [['exp','101'],['inc','202'],['save','303'],['invest','404'],['move','50'],['withdraw','25']]){
  await page.evaluate(()=>openTxSheet(null));
  await page.locator(`[data-express="${mode}"]`).click();
  await page.locator('#amount').fill(amount);
  await page.locator('#saveBtn').click();
  await page.locator('#sheetWrap').waitFor({state:'hidden'});
 }
 assert.equal(await page.evaluate(()=>DB.txs.length),start+6);
 assert.deepEqual(await page.evaluate(()=>DB.txs.slice(-6).map(t=>t.type)),['exp','inc','save','invest','move','take']);
 const totals=await page.evaluate(()=>KassaFinance.monthSummary(DB.txs,new Date().getFullYear(),new Date().getMonth()));
 assert.equal(totals.income>=202,true);assert.equal(totals.expense>=101,true);
 assert.equal(await page.evaluate(()=>DB.txs.slice(-4).every(t=>!['inc','exp'].includes(t.type))),true);
}));

test('Chromium Express Entry keeps its complete accessible dialog structure',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base);await page.locator('#proDashboard').waitFor();await page.evaluate(()=>openTxSheet(null));
 assert.deepEqual(await page.evaluate(()=>['txFormSummary','saveBtn','saveMoreBtn','txDeleteBtn','cancelBtn'].map(id=>document.getElementById(id).closest('.express-sheet')!==null)),[true,true,true,true,true]);
 assert.equal(await page.locator('#withdrawChoices').isVisible(),false);
 assert.equal(await page.locator('.express-account button .account-pin').count(),0,'no nested interactive account controls');
}));

test('Chromium cross-currency investment withdrawal credits the wallet at the entered rate',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base);await page.locator('#proDashboard').waitFor();
 await page.evaluate(()=>{DB.txs=[];DB.accounts=[{id:'usd-broker',kind:'inv',name:'Долларовый брокер',cur:'$',start:200}];DB.settings.handStart=0;DB.settings.rates.$=90;save();});
 await page.evaluate(()=>openTxSheet(null));await page.locator('[data-express="withdraw"]').click();await page.locator('[data-withdraw="divest"]').click();
 await page.locator('#amount').fill('100');await page.locator('#rate').fill('95');await page.locator('#saveBtn').click();
 assert.deepEqual(await page.evaluate(()=>{const t=DB.txs.at(-1);return {sum:t.sum,exchange:t.exchange,wallet:KassaFinance.walletFlow(t),broker:KassaFinance.accountDelta('usd-broker',[t])};}),{sum:9500,exchange:{from:100,to:9500},wallet:9500,broker:-100});
}));

test('Chromium Express Entry refuses missing destination accounts and a cancelled overdraft',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base);await page.locator('#proDashboard').waitFor();
 await page.evaluate(()=>{DB.txs=[];DB.accounts=[];DB.settings.handStart=100;save();});
 await page.evaluate(()=>openTxSheet(null));await page.locator('[data-express="save"]').click();await page.locator('#amount').fill('10');await page.locator('#saveBtn').click();
 assert.equal(await page.evaluate(()=>DB.txs.length),0);assert.match(await page.locator('#txFormError').textContent(),/счёт назначения/i);
 await page.locator('[data-express="exp"]').click();await page.locator('#amount').fill('500');await page.evaluate(()=>window.confirm=()=>false);await page.locator('#saveBtn').click();
 assert.equal(await page.evaluate(()=>DB.txs.length),0);assert.equal(await page.locator('#sheetWrap').isVisible(),true);
}));

test('Chromium editing preserves the original date and repeating resets to today',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base);await page.locator('#proDashboard').waitFor();
 await page.evaluate(()=>{DB.txs=[{id:'old-expense',type:'exp',sum:25,cat:'Еда',note:'Вчера',date:'2026-11-15'}];save();openTxSheet(DB.txs[0]);});
 await page.locator('#amount').fill('30');await page.locator('#saveBtn').click();
 assert.deepEqual(await page.evaluate(()=>({sum:DB.txs[0].sum,date:DB.txs[0].date})),{sum:30,date:'2026-11-15'});
 await page.evaluate(()=>openTxSheet(null));await page.locator('#txRepeat').click();
 assert.equal(await page.locator('#date').inputValue(),await page.evaluate(()=>proISO(new Date())));assert.equal(await page.locator('[data-date-choice="today"]').getAttribute('aria-pressed'),'true');assert.match(await page.locator('#saveBtn').textContent(),/^Записать/);
}));

test('Chromium variable templates can prefill complex operations with live account IDs',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base);await page.locator('#proDashboard').waitFor();
 await page.evaluate(()=>{DB.templates=[];DB.accounts=[{id:'card',kind:'cash',name:'Основная карта',cur:'₽',start:5000},{id:'safe',kind:'sav',name:'Резерв',cur:'₽',start:0}];save();$('tplBtn').click();});
 await page.locator('#tplType').selectOption('save');await page.locator('#tplName').fill('Отложить остаток');await page.locator('#tplVariable').check();
 await page.locator('[data-tpl-source="card"]').click();await page.locator('[data-tpl-destination="safe"]').click();await page.locator('#tplSaveBtn').click();
 assert.deepEqual(await page.evaluate(()=>{const t=DB.templates[0];return {type:t.type,variable:t.variable,source:t.source,destination:t.destination};}),{type:'save',variable:true,source:'card',destination:'safe'});
 await page.locator('[data-use-template]').click();assert.equal(await page.locator('[data-express="save"]').getAttribute('aria-pressed'),'true');assert.equal(await page.locator('[data-account="card"]').first().getAttribute('class').then(x=>x.includes('sel')),true);assert.equal(await page.locator('[data-account="safe"]').first().getAttribute('class').then(x=>x.includes('sel')),true);assert.equal(await page.locator('#amount').inputValue(),'');
}));

test('Chromium Express Entry restores drafts, blocks duplicate taps and safely undoes a new record',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base);await page.locator('#proDashboard').waitFor();
 await page.evaluate(()=>openTxSheet(null));await page.locator('#amount').fill('777');await page.locator('#txOptional summary').click();await page.locator('[data-date-choice="yesterday"]').click();
 await page.locator('#expressClose').click();await page.evaluate(()=>openTxSheet(null));
 assert.equal(await page.locator('#txDraftBar').isVisible(),true);await page.locator('#txDraftRestore').click();
 assert.equal(await page.locator('#amount').inputValue(),'777');assert.equal(await page.locator('#date').inputValue(),await page.evaluate(()=>yesterdayISO()));
 const before=await page.evaluate(()=>DB.txs.length);
 await page.evaluate(()=>{document.getElementById('saveBtn').click();document.getElementById('saveBtn').click();});
 assert.equal(await page.evaluate(()=>DB.txs.length),before+1);
 await page.locator('#undoBtn').click();assert.equal(await page.evaluate(()=>DB.txs.length),before);
 assert.equal(await page.evaluate(()=>localStorage.getItem(KEY+'_express_draft')),null);
}));

test('Chromium Express Entry keeps renamed account IDs and refuses a deleted remembered account',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base);await page.locator('#proDashboard').waitFor();
 const id=await page.evaluate(()=>{const a={id:'rename-me',kind:'cash',name:'Старая карта',cur:DB.settings.cur,start:5000};DB.accounts.push(a);DB.settings.expressEntry={defaultAccounts:{expSource:a.id}};save();return a.id;});
 await page.evaluate(()=>openTxSheet(null));assert.equal(await page.locator('.express-account.sel strong').textContent().then(x=>x.includes('Старая карта')),true);await page.locator('#expressClose').click();
 await page.evaluate(id=>{DB.accounts.find(a=>a.id===id).name='Новая карта';save();},id);
 await page.evaluate(()=>openTxSheet(null));assert.equal(await page.locator('.express-account.sel strong').textContent().then(x=>x.includes('Новая карта')),true);await page.locator('#expressClose').click();
 await page.evaluate(id=>{DB.accounts=DB.accounts.filter(a=>a.id!==id);save();},id);
 await page.evaluate(()=>openTxSheet(null));assert.equal(await page.locator('.express-account.sel').count(),0);
 assert.match(await page.locator('#txFormSummary').textContent(),/не выбран/i);
}));

test('Chromium Express Entry supports future dates, serial entry and configurable quick amounts',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base);await page.locator('#proDashboard').waitFor();
 await page.evaluate(()=>openMore('appearance'));await page.locator('#expressQuickAmounts').fill('250, 750, 1500');await page.locator('#expressSettingsSave').click();
 await page.evaluate(()=>openTxSheet(null));assert.deepEqual(await page.locator('#quickAmounts button').allTextContents(),['250','750','1 500']);
 await page.locator('#amount').fill('100');await page.locator('[data-quick-amount="750"]').click();assert.equal(await page.locator('#amount').inputValue(),'750','Quick amount replaces the value, not adds to it');const future='2027-01-15';await page.locator('#txOptional summary').click();await page.locator('[data-date-choice="other"]').click();await page.locator('#date').fill(future);
 const before=await page.evaluate(()=>DB.txs.length);await page.locator('#saveMoreBtn').click();
 assert.equal(await page.locator('#sheetWrap').isVisible(),true);assert.equal(await page.locator('#amount').inputValue(),'');assert.equal(await page.evaluate(()=>DB.txs.at(-1).date),future);
 await page.locator('#amount').fill('100');await page.locator('#saveBtn').click();assert.equal(await page.evaluate(()=>DB.txs.length),before+2);
}));

test('Chromium recent category and saved receipt lead straight to correcting the entry',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base+'?demo=1');
 const before=await page.evaluate(()=>DB.txs.length);
 await page.locator('#hybridAdd').click();
 const recent=page.locator('#quickCategories button').first();
 assert.equal(await recent.isVisible(),true);
 const chosen=await recent.textContent();await recent.click();
 assert.equal(await page.locator('#categoryChoose').textContent(),chosen);
 await page.locator('#amount').fill('42');await page.locator('#saveBtn').click();
 assert.match(await page.locator('#snack').textContent(),/Записано:/);
 await page.locator('#snackEdit').click();
 assert.equal(await page.locator('#sheetWrap').isVisible(),true);
 await page.locator('#amount').fill('43');await page.locator('#saveBtn').click();
 assert.equal(await page.evaluate(()=>DB.txs.length),before+1);
 assert.equal(await page.evaluate(()=>DB.txs.at(-1).sum),43);
 assert.match(await page.locator('#snack').textContent(),/Изменения сохранены/);
}));

test('Chromium account reconciliation corrects today without rewriting opening history',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base);
 await page.evaluate(()=>{
  DB.accounts.push({id:'salary-card',name:'Карта',kind:'cash',start:3000,cur:'₽'});
  DB.txs.push({id:'purchase',type:'exp',sum:100,cat:'Еда',date:proISO(new Date()),src:'salary-card'});
  save();render();
 });
 await page.locator('#tabAccounts').click();
 await page.locator('#capList .acc[data-id="salary-card"]').click();
 assert.match(await page.locator('#accStartLabel').textContent(),/Начальный остаток/);
 assert.equal(await page.locator('#accStart').inputValue(),'3000');
 await page.locator('#accStart').fill('3200');await page.evaluate(()=>window.confirm=()=>false);
 await page.locator('#accSaveBtn').click();
 assert.equal(await page.evaluate(()=>DB.accounts.find(a=>a.id==='salary-card').start),3000);
 await page.locator('#accStart').fill('3000');
 await page.locator('#accReconcileBtn').click();
 assert.match(await page.locator('#reconcileExpected').textContent(),/2\s?900/);
 await page.locator('#reconcileActual').fill('2800');
 assert.equal(await page.locator('#adjustBalance').isVisible(),true);
 await page.evaluate(()=>window.confirm=()=>true);await page.locator('#adjustBalance').click();
 assert.equal(await page.evaluate(()=>DB.accounts.find(a=>a.id==='salary-card').start),3000);
 assert.equal(await page.evaluate(()=>DB.txs.find(t=>t.id==='purchase').sum),100);
 assert.equal(await page.evaluate(()=>balanceWithout('salary-card',null)),2800);
 await page.locator('#proWalletEdit').click();
 assert.match(await page.locator('label[for="handStart"]').textContent(),/Начальный остаток наличных/);
 await page.locator('#handReconcileBtn').click();
 assert.equal(await page.locator('#reconcileDialog').evaluate(el=>el.open),true);
}));

test('Chromium Express Entry keeps the complete draft when durable storage rejects a write',async()=>withPage(chromium,390,async(page,base)=>{
 await page.addInitScript(()=>{
  let raw=null;window.failFinanceWrite=false;
  window.KassaAndroid={sqliteEnabled:()=>true,sqliteRead:()=>raw||'',sqliteCompareAndSet:(scope,hasExpected,expected,next)=>{if(window.failFinanceWrite)throw Error('fixture write failure');raw=next;return true;},lastBackupSavedAt:()=>0};
 });
 await page.goto(base);await page.locator('#proDashboard').waitFor();
 const before=await page.evaluate(()=>DB.txs.length);
 await page.evaluate(()=>openTxSheet(null));await page.locator('#amount').fill('4321');await page.locator('#txOptional summary').click();await page.locator('#note').fill('Сохранить черновик');
 await page.evaluate(()=>window.failFinanceWrite=true);await page.locator('#saveBtn').click();
 assert.equal(await page.locator('#sheetWrap').isVisible(),true);assert.equal(await page.locator('#amount').inputValue(),'4321');assert.equal(await page.locator('#note').inputValue(),'Сохранить черновик');
 assert.match(await page.locator('#txFormError').textContent(),/не сохранена/i);assert.equal(await page.evaluate(()=>DB.txs.length),before);
}));

test('Chromium Express Entry stays responsive on 1k, 10k and 50k operations without mutating history',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base);await page.locator('#proDashboard').waitFor();
 const results=await page.evaluate(()=>{
  const out=[];
  for(const size of [1000,10000,50000]){
   DB.txs=Array.from({length:size},(_,i)=>({id:'perf-'+size+'-'+i,type:'exp',sum:i%97+1,cat:i%3?'Еда':'Кафе',date:'2026-12-'+String(i%28+1).padStart(2,'0'),note:''}));
   const before=JSON.stringify(DB.txs),start=performance.now();openTxSheet(null);const ms=performance.now()-start;closeTxSheet();
   out.push({size,ms,intact:before===JSON.stringify(DB.txs)});
  }
  return out;
 });
 for(const row of results){console.log(`express-entry operations=${row.size} openMs=${row.ms.toFixed(1)}`);assert.equal(row.intact,true);assert.ok(row.ms<1000);}
}));

test('Daily First shows actual liquid cash and expenses in both modes, excluding future records',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base);
 await page.evaluate(()=>{
   const key='kassa_pro_v2',db=JSON.parse(localStorage.getItem(key)),now=new Date(),iso=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'),today=iso(now),future=iso(new Date(now.getFullYear(),now.getMonth(),now.getDate()+1));
   db.txs=[{id:'df-exp',type:'exp',sum:125,cat:'Продукты',date:today},{id:'df-save',type:'save',sum:200,cat:'Отложить',acc:'df-savings',date:today},{id:'df-future',type:'exp',sum:999,cat:'Продукты',date:future}];
   db.accounts=[{id:'df-savings',kind:'sav',name:'Копилка',start:500,cur:'₽'},{id:'df-card',kind:'cash',name:'Карта',start:1000,cur:'₽'}];
   db.settings={...db.settings,handStart:1000,cur:'₽',proSimple:false,proWidgetOrder:{},proWidgetVisibility:{},proWidgets:{},proWidgetCompact:{}};localStorage.setItem(key,JSON.stringify(db));
 });
 await page.reload();
 const money=async id=>Number((await page.locator(id).innerText()).replace(/[^0-9,-]/g,'').replace(',','.'));
 for(const simple of [false,true]){
   if(simple)await page.evaluate(()=>{DB.settings.proSimple=true;save();render();});
   assert.equal(await money('#homeAvailable'),1675);
   assert.equal(await money('#homeActualExpense'),125);
   assert.equal(await page.locator('#proDashboard > .pro-block:visible').first().getAttribute('id'),'proMonthFlow');
   assert.equal(await page.locator('#proCategories').isVisible(),true);
   assert.equal(await page.locator('#proCapitalHome').isVisible(),true);
 }
 await page.locator('#proMonthHistory').click();
 assert.equal(await page.locator('#ledgerMode').inputValue(),'custom');
 assert.equal(await page.locator('#history .tx-cat').count(),1);
 assert.equal(await page.locator('#history .tx-cat').first().innerText(),'Продукты');
}));

for(const [name,engine,width] of [['Chromium',chromium,390],['WebKit',webkit,360]])test(name+' keeps scheduled entries in forecast and history but out of factual analytics',async()=>withPage(engine,width,async(page,base)=>{
 await page.goto(base);
 await page.evaluate(()=>{
   const key='kassa_pro_v2',db=JSON.parse(localStorage.getItem(key)),now=new Date(),today=proISO(now),future=proISO(new Date(now.getFullYear(),now.getMonth(),now.getDate()+1));
   db.txs=[{id:'actual-income',type:'inc',sum:500,cat:'Зарплата',date:today},{id:'actual-expense',type:'exp',sum:125,cat:'Еда',date:today},{id:'future-income',type:'inc',sum:1234,cat:'Поступление',date:future},{id:'future-expense',type:'exp',sum:999,cat:'Покупка',date:future}];
   db.plans=[];db.settings={...db.settings,handStart:1000,cur:'₽',proSimple:false};localStorage.setItem(key,JSON.stringify(db));
 });
 await page.reload();
 assert.match(await page.locator('#proTrendDetail').textContent(),/500/);
 assert.match(await page.locator('#proTrendDetail').textContent(),/125/);
 assert.doesNotMatch(await page.locator('#proTrendDetail').textContent(),/1\s?234|999/);
 await page.locator('#tabYear').click();
 const annual=await page.locator('#proYearSummary').textContent();
 assert.match(annual,/500/);assert.match(annual,/125/);assert.doesNotMatch(annual,/1\s?234|999/);
 assert.doesNotMatch(await page.locator('#yearAnalysis').textContent(),/999|1\s?234/);
 await page.locator('#tabCap').click();
 const fact=await page.locator('#proPlanFact').textContent();
 assert.match(fact,/Получено\s*500/);assert.match(fact,/Потрачено\s*125/);
 const sameMonth=await page.evaluate(()=>DB.txs[0].date.slice(0,7)===DB.txs[2].date.slice(0,7));
 if(sameMonth){assert.match(fact,/Доходы по плану\s*1\s?234/);assert.match(fact,/Расходы по плану\s*999/);}
 else {assert.match(fact,/Доходы по плану\s*0/);assert.match(fact,/Расходы по плану\s*0/);}
 assert.doesNotMatch(fact,/Получено\s*1\s?234|Потрачено\s*999/);
 assert.equal(await page.evaluate(()=>proProjection().events.filter(e=>e.recorded).length),2);
 await page.locator('#tabHistory').click();
 await page.locator('#ledgerAdvanced > summary').click();
 await page.locator('#ledgerMode').selectOption('all');
 assert.match(await page.locator('#proHistoryMeta').textContent(),/4 из 4 операций/);
 assert.equal(await page.evaluate(()=>DB.txs.length),4);
}));

test('receipt paste populates adaptive form without saving and checks fiscal duplicates',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base);
 const count=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('kassa_pro_v2')).txs.length);
 const before=await count();
 await page.locator('#hybridAdd').click();
 await page.locator('#scanReceiptBtn').click();
 const date=await page.evaluate(()=>proISO(new Date()).replace(/-/g,''));
 const qr='t='+date+'T1200&s=123.45&fn=000110000105&i=12345678&fp=123456&n=1';
 await page.locator('#receiptAdvanced > summary').click();await page.locator('#receiptRaw').fill(qr);await page.locator('#receiptParse').click();
 assert.equal(await page.locator('#amount').inputValue(),'123,45');
 assert.equal(await count(),before);
 await page.locator('#accountChoose').click();await page.locator('#pickerList .picker-row').first().locator('button').first().click();
 await page.locator('#categoryChoose').click();await page.locator('#pickerList .picker-row').first().locator('button').first().click();
 await page.locator('#saveBtn').click();
 assert.equal(await count(),before+1);
 await page.locator('#hybridAdd').click();await page.locator('#scanReceiptBtn').click();
 await page.locator('#receiptAdvanced > summary').click();await page.locator('#receiptRaw').fill(qr);await page.locator('#receiptParse').click();
 assert.match(await page.locator('#receiptError').innerText(),/уже записан/);
 assert.equal(await count(),before+1);
}));

test('compact entry fits mobile widths, keeps keyboard opt-in and searches 100 categories',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base+'?demo=1');
 await page.evaluate(()=>{DB.customCats.exp=Array.from({length:100},(_,i)=>({n:'Категория '+String(i).padStart(3,'0'),i:'🏷'}));save();});
 for(const width of [320,360,390,412,480]){
  await page.setViewportSize({width,height:820});await page.locator('#hybridAdd').click();
  assert.equal(await page.locator('#amount').evaluate(el=>document.activeElement===el),false);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.equal(await page.locator('#txTitle').evaluate(el=>el.getClientRects()[0].height<35),true);
  await page.locator('#categoryChoose').click();await page.locator('#pickerSearch').fill('Категория 099');
  assert.equal(await page.locator('#pickerList .picker-row').count(),1);
  await page.locator('#pickerList .picker-row button').first().click();
  assert.match(await page.locator('#categoryChoose').innerText(),/099/);
  await page.locator('#accountChoose').click();await page.locator('#pickerList .picker-row button').first().click();
  await page.locator('#amount').click();assert.equal(await page.locator('#amount').evaluate(el=>document.activeElement===el),true);
  await page.locator('#amount').fill('250');await page.locator('#txOptional summary').click();await page.locator('#note').click();
  assert.equal(await page.locator('#amount').evaluate(el=>document.activeElement===el),false);
  await page.locator('#expressClose').click();
 }
 await page.evaluate(()=>{DB.settings.proFont='xl';render();});await page.locator('#hybridAdd').click();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 assert.equal(await page.locator('#saveBtn').isVisible(),true);
}));

test('analytics offers ring, bars and list without changing the ledger',async()=>withPage(chromium,320,async(page,base)=>{
 await page.goto(base+'?demo=1');
 await page.locator('#tabYear').click();
 assert.equal(await page.locator('#yearCats .expense-ring').isVisible(),false);
 await page.locator('#yearCats [data-chart-mode=ring]').click();
 assert.equal(await page.locator('#yearCats .expense-ring').isVisible(),true);
 const before=await page.evaluate(()=>JSON.stringify(DB.txs));
 await page.locator('#yearCats [data-chart-mode=bars]').click();
 assert.equal(await page.locator('#yearCats .expense-ring').count(),0);
 assert.ok(await page.locator('#yearCats .expense-chart-track').count()>0);
 await page.locator('#yearCats [data-chart-mode=list]').click();
 assert.equal(await page.locator('#yearCats .expense-chart-track').count(),0);
 assert.equal(await page.evaluate(()=>JSON.stringify(DB.txs)),before);
 await page.locator('#tabSet').click();
 await page.locator('[data-more-panel=appearance]').first().click();
 await page.locator('#expressPrefType').selectOption('inc');
 assert.equal(await page.locator('#expressDefaultSourceField').isVisible(),false);
 await page.locator('#expressPrefType').selectOption('exp');
 await page.locator('#expressDefaultSource').selectOption('@auto');
 await page.locator('#expressSettingsSave').click();
 assert.equal(await page.locator('#expressDefaultSource').inputValue(),'@auto');
 for(const font of ['small','normal','large','xl']){
  await page.locator('#proFont').selectOption(font);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 }
}));

test('compact ledger keeps filters and export available without occupying the initial screen',async()=>withPage(chromium,320,async(page,base)=>{
 await page.goto(base+'?demo=1');
 await page.locator('#tabHistory').click();
 assert.equal(await page.locator('#ledgerAdvanced').evaluate(el=>el.open),false);
 assert.equal(await page.locator('#ledgerBulk').isVisible(),false);
 assert.equal(await page.locator('#ledgerBulk').evaluate(el=>el.parentElement.id),'ledgerAdvanced');
 assert.equal(await page.locator('#ledgerMode').isVisible(),false);
 const before=await page.evaluate(()=>JSON.stringify(DB.txs));
 await page.locator('#ledgerAdvanced > summary').click();
 await page.locator('#ledgerMode').selectOption('all');
 assert.equal(await page.locator('#ledgerFilterBadge').innerText(),'Активно: 1');
 await page.locator('#ledgerAdvanced > summary').click();
 assert.match(await page.locator('#proHistoryMeta').innerText(),/всё время/);
 assert.equal(await page.evaluate(()=>JSON.stringify(DB.txs)),before);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await page.locator('#tabMonth').click();
 assert.equal(await page.locator('#ledgerAdvanced').isVisible(),false);
 assert.equal(await page.locator('#homeAvailable').isVisible(),true);
 assert.equal(await page.locator('#homeActualExpense').isVisible(),true);
}));


for(const [name,engine,width] of [['Chromium',chromium,320],['WebKit',webkit,390]])test(name+' iPhone QA: custom banks, diagnostics, small font and scanner disclosure',async()=>withPage(engine,width,async(page,base)=>{
 await page.goto(base+'?demo=1');
 await page.locator('#hybridHeroAccounts').click();
 assert.equal(await page.locator('#tabAccounts').getAttribute('aria-current'),'page');
 await page.locator('#proNewAccount').click();
 await page.locator('#accBankOther').click();
 await page.locator('#accBankInput').fill('Газпромбанк');
 await page.locator('#accName').fill('Тестовый счёт');
 await page.locator('#accSaveBtn').click();
 assert.equal(await page.evaluate(()=>DB.accounts.find(a=>a.name==='Тестовый счёт').bank),'Газпромбанк');
 await page.reload();
 await page.locator('#tabAccounts').click();
 await page.locator('#proNewAccount').click();
 assert.ok(await page.locator('#accBankChips [data-b="Газпромбанк"]').isVisible());
 await page.locator('#accCancelBtn').click();
 await page.evaluate(()=>openMore('diagnostics'));
 const audit=await page.locator('#proDataAudit').evaluate(el=>{const h=el.querySelector('.mini-help-button'),row=el.querySelector('.pro-row'),label=row.querySelector('span');return {help:h.getBoundingClientRect().width,ratio:label.getBoundingClientRect().width/row.getBoundingClientRect().width,height:label.getBoundingClientRect().height};});
 assert.ok(audit.help<=48&&audit.ratio>.35&&audit.height<80,JSON.stringify(audit));
 await page.evaluate(()=>openMore('appearance'));
 await page.locator('#proFont').selectOption('small');
 assert.equal(await page.locator('body').getAttribute('data-font'),'small');
 await page.reload();
 assert.equal(await page.locator('body').getAttribute('data-font'),'small');
 await page.locator('#tabMonth').click();
 await page.locator('#hybridScan').click();
 assert.equal(await page.locator('#receiptRaw').isVisible(),false);
 assert.equal(await page.locator('#scanPhoto').isVisible(),true);
 await page.locator('#receiptAdvanced > summary').click();
 assert.equal(await page.locator('#receiptRaw').isVisible(),true);
 await page.locator('#receiptCancel').click();
 await page.locator('#sheetWrap').waitFor({state:'visible'});
 await page.locator('#expressClose').click();
 await page.locator('#tabCap').click();
 await page.locator('[data-plan-section="credit"]').click();
 assert.equal(await page.locator('[data-plan-section="credit"]').getAttribute('aria-pressed'),'true');
 await page.locator('#creditDue').waitFor({state:'visible'});
 await page.locator('#creditGraceDue').waitFor({state:'visible'});
 const bounds=await page.locator('#proCreditLines input[type=date]').evaluateAll(nodes=>nodes.filter(el=>el.getClientRects().length).map(el=>{const p=el.closest('.pro-block').getBoundingClientRect(),b=el.getBoundingClientRect();return b.right<=p.right+1&&b.left>=p.left-1;}));
 assert.equal(bounds.length,2);assert.ok(bounds.every(Boolean));
}));


for(const [name,engine,width] of [['Chromium',chromium,320],['WebKit',webkit,390]])test(name+' decision card distinguishes actual cash, spendable money and unknown income date',async()=>withPage(engine,width,async(page,base)=>{
 await page.goto(base+'?demo=1');
 await page.evaluate(()=>{DB.txs=[];DB.plans=[];DB.accounts=[];DB.settings.handStart=10000;DB.settings.proReserve=2000;DB.settings.proCreditLines=[];DB.settings.cur='₽';save();render();});
 assert.equal(await page.locator('#homeFreeCash').count(),0);
 assert.match(await page.locator('.hybrid-hero-v2').innerText(),/Добавь ближайший доход, чтобы узнать, сколько денег можно тратить/);
 await page.locator('#hybridHeroPlan').click();
 await page.locator('#plansList').waitFor({state:'visible'});
 await page.locator('#tabMonth').click();
 await page.locator('#hybridHeroReserve').click();
 assert.equal(await page.locator('[data-plan-section="forecast"]').getAttribute('aria-pressed'),'true');
 await page.locator('#tabMonth').click();
 await page.evaluate(()=>{const future=n=>{const d=new Date();d.setDate(d.getDate()+n);return proISO(d);};DB.txs=[{id:'decision-out',type:'exp',sum:3000,cat:'Продукты',date:future(1)},{id:'decision-in',type:'inc',sum:20000,cat:'Зарплата',date:future(4)}];save();render();});
 const read=async id=>Number((await page.locator(id).innerText()).replace(/[^0-9,-]/g,'').replace(',','.'));
 assert.equal(await read('#homeAvailable'),10000);
 assert.equal(await read('#homeFreeCash'),5000);
 assert.equal(await page.locator('#hybridHeroAccounts > span').innerText(),'Свободные деньги');
 assert.equal(await page.locator('#hybridHeroPlan > span').innerText(),'После платежей и резерва');
 assert.equal(await page.locator('[data-allocation=free]').getAttribute('aria-label'),'После платежей и резерва');
 const allocation=()=>page.locator('.hybrid-hero-allocation [data-allocation]').evaluateAll(nodes=>nodes.map(el=>[el.dataset.allocation,parseFloat(el.style.width)]));
 assert.deepEqual(await allocation(),[['payments',30],['reserve',20],['free',50]]);
 const fits=await page.locator('.hybrid-hero-v2').evaluate(card=>{const box=card.getBoundingClientRect();return [...card.querySelectorAll('button,.hybrid-hero-breakdown,.hybrid-hero-allocation')].every(el=>{const r=el.getBoundingClientRect();return r.left>=box.left-1&&r.right<=box.right+1;});});
 assert.ok(fits,'Decision card elements must fit the mobile viewport');
 // Today through the income date inclusive: five spending days, before income arrives.
 assert.equal(await read('#homeDailyBudget'),1000);
 assert.match(await page.locator('.hybrid-hero-v2').innerText(),/после записанных платежей и резерва/);
 await page.evaluate(()=>{DB.settings.proReserve=12000;save();render();});
 assert.equal(await read('#homeFreeCash'),0);
 assert.equal(await read('#homeAvailable'),10000);
 assert.deepEqual(await allocation(),[['payments',30],['reserve',70],['free',0]]);
 assert.equal(await read('#homeDailyBudget'),0);
 assert.match(await page.locator('.hybrid-hero-shortage').innerText(),/Не хватает/);
 await page.locator('#hybridHeroDaily').click();assert.equal(await page.locator('#tabCap').getAttribute('aria-current'),'page');
 assert.equal(await page.locator('[data-plan-section="forecast"]').getAttribute('aria-pressed'),'true');
 assert.equal(await page.locator('#proDailyPlan').isVisible(),true);
 await page.locator('#tabMonth').click();await page.locator('#prevM').click();
 assert.equal(await page.locator('#homeFreeCash').count(),0);assert.match(await page.locator('.hybrid-hero-v2').innerText(),/Расчётный остаток/);
}));


for(const [name,engine,width] of [['Chromium',chromium,320],['WebKit',webkit,390]])test(name+' OCR errors retain QR, clean receipts skip preprocessing and late workers are disposed',async()=>withPage(engine,width,async(page,base)=>{
 await page.goto(base+'?demo=1');
 await page.locator('#hybridScan').click();
 const result=await page.evaluate(async()=>{
  const before=JSON.stringify(DB.txs);
  scanFrame=document.createElement('canvas');scanFrame.width=600;scanFrame.height=220;
  const ctx=scanFrame.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,600,220);
  scanScript=async()=>{};
  const date=proISO(new Date()).replaceAll('-','');
  window.jsQR=()=>({data:'t='+date+'T1200&s=123.45&fn=000110000105&i=12345678&fp=123456&n=1'});
  window.Tesseract={createWorker:(_lang,_mode,opts)=>{queueMicrotask(()=>opts.errorHandler(Error('fixture worker failure')));return new Promise(()=>{});}};
  await readScan();
  const fallback=!!scanResult?.qr&&!$('scanReview').hidden&&$('receiptError').textContent.includes('OCR недоступен');
  let rectified=0,disposed=0;
  rectify=async c=>{rectified++;return c;};
  window.Tesseract={createWorker:async()=>({setParameters:async()=>{},recognize:async()=>({data:{text:'МАГАЗИН\nИТОГО 123.45',confidence:95}}),terminate:async()=>{disposed++;}})};
  $('scanAuto').checked=true;await readScan();await Promise.resolve();
  const clean=Receipt.parse($('scanText').value).amount===123.45&&rectified===0&&disposed===1;
  let release,started;
  const initStarted=new Promise(r=>{started=r;});
  window.Tesseract={createWorker:()=>{started();return new Promise(r=>{release=r;});}};
  const pending=readScan();await initStarted;invalidateScan();await pending;
  release({terminate:async()=>{disposed++;}});
  await new Promise(r=>setTimeout(r,0));
  const cancelled=disposed===2&&$('scanReview').hidden;
  let timeout=false;
  try{await scanAwait(new Promise(()=>{}),new AbortController().signal,5,'fixture');}catch(e){timeout=e.message.includes('fixture');}
  return {fallback,clean,cancelled,timeout,unchanged:JSON.stringify(DB.txs)===before};
 });
 assert.deepEqual(result,{fallback:true,clean:true,cancelled:true,timeout:true,unchanged:true});
}));


for(const [name,engine,width] of [['Chromium',chromium,320],['WebKit',webkit,390]])test(name+' financial tables and unusually long labels remain within mobile cards',async()=>withPage(engine,width,async(page,base)=>{
 await page.goto(base+'?demo=1');
 await page.locator('#tabCap').click();
 await page.locator('[data-plan-section="forecast"]').click();
 for(const font of ['small','normal','xl']){
  await page.evaluate(font=>{DB.settings.proFont=font;applyTheme();render();},font);
  const details=page.locator('#proForecast30 details').filter({has:page.locator('.finance-table-scroll')});
  await details.locator('summary').click();
  const result=await page.locator('#proForecast30 .finance-table-scroll').evaluate(el=>{
   const card=el.closest('.pro-block'),a=el.getBoundingClientRect(),b=card.getBoundingClientRect();
   const table=el.querySelector('table');
   const row=document.createElement('div');row.className='pro-row';
   const label=document.createElement('span');label.textContent='ДлинноеНазваниеБезПробелов'.repeat(7);
   const value=document.createElement('strong');value.textContent='12345678901234567890 ₽';row.append(label,value);card.append(row);
   const r=row.getBoundingClientRect(),fits=[label,value].every(node=>{const n=node.getBoundingClientRect();return n.left>=r.left-1&&n.right<=r.right+1&&node.scrollWidth<=node.clientWidth+1;});
   row.remove();
   el.scrollLeft=el.scrollWidth;
   return {contained:a.left>=b.left-1&&a.right<=b.right+1,rows:table.tBodies[0].rows.length,columns:table.tHead.rows[0].cells.length,scroll:el.scrollWidth<=el.clientWidth+1||el.scrollLeft>0,fits};
  });
  assert.ok(result.contained&&result.rows>=8&&result.columns===4&&result.scroll&&result.fits,JSON.stringify(result));
 }
 await page.locator('[data-plan-section="credit"]').click();
 for(const [id,value] of [['loanPrincipal','12345678'],['loanAnnual','15'],['loanMonths','120'],['loanExtra','1000']])await page.locator('#'+id).fill(value);
 await page.locator('#loanRun').click();
 const schedule=page.locator('#loanResult .v3-loan-schedule');
 await schedule.locator('summary').click();
 const fit=await schedule.locator('.finance-table-scroll').evaluate(el=>{
  const a=el.getBoundingClientRect(),b=el.closest('.pro-block').getBoundingClientRect();
  el.scrollLeft=el.scrollWidth;
  return {contained:a.left>=b.left-1&&a.right<=b.right+1,columns:el.querySelector('thead tr').cells.length,rows:el.querySelector('tbody').rows.length,scroll:el.scrollWidth<=el.clientWidth+1||el.scrollLeft>0};
 });
 assert.ok(fit.contained&&fit.columns===5&&fit.rows>0&&fit.scroll,JSON.stringify(fit));
}));

for(const [name,engine,width] of [['Chromium',chromium,320],['WebKit',webkit,390]])test(name+' Signature: allocation, chart, pulse and privacy',async()=>withPage(engine,width,async(page,base)=>{
 await page.goto(base+'?demo=1');
 await page.evaluate(()=>{
  const d=new Date(),today=proISO(d);d.setDate(d.getDate()+3);
  DB.accounts=[];DB.plans=[];DB.settings.proCreditLines=[];DB.settings.handStart=1000;DB.settings.proReserve=1200;
  DB.txs=[{id:'a',date:today,type:'exp',sum:10,cat:'A'},{id:'b',date:proISO(d),type:'inc',sum:1000}];save();render();
 });
 assert.equal(await page.locator('#sigPulse').getAttribute('data-state'),'reserve');
 await page.locator('[data-allocation=reserve]').click();
 assert.match(await page.locator('#sigDetail').innerText(),/Покрыто/);
 await page.locator('.sig-pair [data-pick=payments]').click();
 assert.match(await page.locator('#sigDetail').innerText(),/Ближайшие платежи/);
 await page.locator('.sig-chart input').press('Home');
 assert.match(await page.locator('.sig-chart output').innerText(),/По 1 число/);
 await page.locator('#screenPrivacy').click();
 await page.reload();
 assert.equal(await page.locator('#sigPulse').isVisible(),false);
 assert.doesNotMatch(await page.locator('body').ariaSnapshot(),/₽|Резерв|Расходы/);
 assert.doesNotMatch(await page.evaluate(()=>{const s=getSelection();s.selectAllChildren(document.body);const text=s.toString();s.removeAllRanges();return text;}),/₽|Резерв|Расходы/);
 await page.locator('#screenPrivacy').click();
 assert.equal(await page.locator('#sigDetail').isVisible(),false);
}));

for(const [name,engine,width] of [['Chromium',chromium,320],['WebKit',webkit,390]])test(name+' everyday cash stays actual while future months include dated operations',async()=>withPage(engine,width,async(page,base)=>{
 await page.goto(base+'?demo=1');
 await page.evaluate(()=>{
  const now=new Date(),today=proISO(now),next=proISO(new Date(now.getFullYear(),now.getMonth()+1,10)),later=proISO(new Date(now.getFullYear(),now.getMonth()+2,10));
  DB.settings.cur='₽';DB.settings.handStart=1000;DB.settings.proReserve=500;DB.settings.rates={...DB.settings.rates,'$':90};
  DB.settings.proCreditLines=[];DB.settings.proDebts=[];DB.plans=[];
  DB.accounts=[{id:'card',kind:'cash',name:'Карта',cur:'₽',start:9000},{id:'fx',kind:'cash',name:'Доллары',cur:'$',start:100},{id:'sav',kind:'sav',name:'Заначка',cur:'₽',start:50000},{id:'inv',kind:'inv',name:'Инвестиции',cur:'₽',start:20000}];
  DB.txs=[
   {id:'today',type:'exp',date:today,sum:1000,src:'card',cat:'Продукты'},
   {id:'salary',type:'inc',date:next,sum:20000,dst:'card',cat:'Зарплата'},
   {id:'bill',type:'exp',date:next,sum:4000,src:'card',cat:'Продукты'},
   {id:'save',type:'save',date:next,sum:2000,src:'card',acc:'sav'},
   {id:'exchange',type:'move',date:next,sum:900,acc:'card',to:'fx',exchange:{from:900,to:10}},
   {id:'later',type:'exp',date:later,sum:700,src:'card',cat:'Продукты'}
  ];
  save();render();
 });
 const read=async id=>Number((await page.locator(id).innerText()).replace(/[^0-9,-]/g,'').replace(',','.'));
 assert.equal(await read('#homeAvailable'),9000);
 assert.equal(await read('#homeActualExpense'),1000);
 assert.equal(await page.locator('#hybridHeroAccounts > span').innerText(),'Свободные деньги');
 const actual=await page.evaluate(()=>({spending:everydayMoney(),capitalCash:handTotal(),forecast:proProjection(90).available,savings:kindTotal('sav'),card:accBalanceCur(accById('card'))}));
 assert.deepEqual(actual,{spending:9000,capitalCash:18000,forecast:9000,savings:50000,card:8000});
 await page.locator('#nextM').click();
 assert.equal(await read('#homeAvailable'),22100);
 assert.match(await page.locator('#hybridHeroAccounts').innerText(),/Ожидаемый остаток/);
 assert.match(await page.locator('.sig-future-totals').innerText(),/20\s?000/);
 assert.match(await page.locator('.sig-future-totals').innerText(),/4\s?000/);
 assert.equal(await page.locator('#homeActualExpense').isVisible(),false);
 await page.locator('#nextM').click();assert.equal(await read('#homeAvailable'),21400);
 await page.locator('#prevM').click();await page.locator('#prevM').click();assert.equal(await read('#homeAvailable'),9000);
 await page.reload();assert.equal(await read('#homeAvailable'),9000);
}));


for(const [name,engine,width] of [['Chromium',chromium,320],['Chromium',chromium,412],['WebKit',webkit,390]])test(name+' '+width+'px long real records keep text, amounts and buttons inside their own rows',async()=>withPage(engine,width,async(page,base)=>{
 await page.goto(base+'?demo=1');
 await page.evaluate(()=>{
  const today=proISO(new Date()),label='ОченьДлинноеНазваниеБезПробелов'.repeat(3);
  DB.settings.cur='₽';DB.settings.handStart=1000000000;DB.settings.proReserve=100000000;DB.settings.proSimple=false;
  DB.settings.proWidgetOrder={};DB.settings.proWidgetVisibility={};DB.settings.proWidgets={};DB.settings.proWidgetCompact={};
  DB.accounts=[{id:'wide-card',kind:'cash',name:label,cur:'₽',start:987654321.12}];
  DB.txs=[{id:'wide-exp',type:'exp',sum:123456789.12,src:'wide-card',date:today,cat:label,note:label}];
  DB.plans=[{id:'wide-plan',type:'exp',name:label,sum:123456789.12,day:1,shift:'none'},{id:'wide-income',type:'inc',name:label,sum:345678901.23,day:28,shift:'none'}];
  DB.budgets={[label]:234567890.12};
  render();
 });
 const inspect=async(selector)=>{
  const result=await page.locator(selector).evaluateAll(rows=>{
   const visible=el=>el.getClientRects().length>0&&getComputedStyle(el).visibility!=='hidden';
   const violations=[];
   const active=rows.filter(visible);
   for(const row of active){
    const r=row.getBoundingClientRect();
    const owner=row.closest('.pro-block,.card,.day-group,.acc,.hybrid-hero-v2');
    if(owner){const b=owner.getBoundingClientRect();if(r.left<b.left-2||r.right>b.right+2)violations.push(['row',row.className,r.left,b.left,r.right,b.right]);}
    const children=[...row.children].filter(visible);
    for(const child of children){
     const c=child.getBoundingClientRect();
     if(c.left<r.left-2||c.right>r.right+2||c.top<r.top-2||c.bottom>r.bottom+2)violations.push(['child',row.className,child.className,Math.round(c.right-r.right)]);
     if(child.matches('span,strong,b,button,div')&&child.clientWidth>0&&child.scrollWidth>child.clientWidth+2&&!child.matches('.tx-ico,.home-recent-icon,.plan-day'))violations.push(['text',row.className,child.className,child.scrollWidth,child.clientWidth]);
    }
   }
   return {count:active.length,violations};
  });
  assert.ok(result.count>0,selector+' must contain actual rendered rows');
  assert.deepEqual(result.violations,[],selector+' '+JSON.stringify(result));
 };
 for(const font of ['small','normal','large','xl']){
  await page.evaluate(font=>{DB.settings.proFont=font;applyTheme();render();},font);
  await page.locator('#tabMonth').click();
  await inspect('.home-recent-row,.v3-payment,.v3-category-drill,.allocation-row');
  await page.locator('#tabHistory').click();
  await inspect('#history .tx,#history .day-head');
  await page.locator('#tabAccounts').click();
  await inspect('#capList .acc-top');
  await page.evaluate(()=>openTool('plans'));
  await inspect('#plansList .plan');
  await page.locator('#tabMonth').click();
 }
}));


for(const [name,engine] of [['Chromium',chromium],['WebKit',webkit]])test(name+' monthly outlook shares dated forecast events and never counts linked future payments twice',async()=>withPage(engine,390,async(page,base)=>{
 await page.goto(base+'?demo=1');
 const result=await page.evaluate(()=>{
  const now=new Date(),today=proISO(now),next=proISO(new Date(now.getFullYear(),now.getMonth()+1,15)),ym=next.slice(0,7);
  DB.settings.cur='₽';DB.settings.handStart=10000;DB.settings.proReserve=0;DB.settings.proCreditLines=[];DB.accounts=[];
  DB.plans=[{id:'rent',type:'exp',name:'Аренда',sum:1000,day:15,shift:'none',lastDone:today.slice(0,7)}];
  DB.txs=[{id:'rent-next',type:'exp',sum:1000,date:next,cat:'Жильё',planId:'rent',planMonth:ym},{id:'income-next',type:'inc',sum:4000,date:next,cat:'Зарплата'}];
  const m=proMonthlyForecast(now,6),short=proProjection(30);
  const first=m.ends[0].balance,second=m.ends[1].balance,third=m.ends[2].balance;
  const sameEvents=JSON.stringify(short.events)===JSON.stringify(m.events.filter(e=>e.day<=30));
  return {first,second,third,actual:everydayMoney(),sameEvents,linkedCount:m.events.filter(e=>e.date===next&&e.type==='exp').length};
 });
 assert.deepEqual(result,{first:10000,second:13000,third:12000,actual:10000,sameEvents:true,linkedCount:1});
}));


for(const [name,engine] of [['Chromium',chromium],['WebKit',webkit]])test(name+' saving future income and expense preserves current month and marks planned records',async()=>withPage(engine,390,async(page,base)=>{
 await page.goto(base+'?demo=1');
 const dates=await page.evaluate(()=>{
  const now=new Date(),future=proISO(new Date(now.getFullYear(),now.getMonth()+1,15));
  DB.accounts=[];DB.plans=[];DB.txs=[];DB.settings.cur='₽';DB.settings.handStart=10000;DB.settings.proReserve=0;DB.settings.proCreditLines=[];DB.settings.expressEntry={};
  save();render();return {future,month:$('monthName').textContent};
 });
 const read=async()=>Number((await page.locator('#homeAvailable').innerText()).replace(/[^0-9,-]/g,'').replace(',','.'));
 for(const [mode,amount] of [['inc','4000'],['exp','1000']]){
  await page.evaluate(mode=>{openTxSheet(null);setExpressType(mode,true);},mode);
  await page.locator('#amount').fill(amount);
  await page.locator('#txOptional summary').click();
  await page.locator('[data-date-choice="other"]').click();
  await page.locator('#date').fill(dates.future);
  await page.locator('#saveBtn').click();
  assert.equal(await page.locator('#sheetWrap').isVisible(),false);
  assert.equal(await page.locator('#monthName').textContent(),dates.month);
  assert.equal(await read(),10000);
  assert.match(await page.locator('#snack').innerText(),/Запланировано/);
 }
 await page.locator('#nextM').click();assert.equal(await read(),13000);
 await page.locator('#tabHistory').click();
 assert.match(await page.locator('#proHistorySummary').innerText(),/с учётом плана/);
 assert.equal(await page.locator('#history .tx-note').filter({hasText:'Запланировано'}).count(),2);
 await page.locator('#tabMonth').click();await page.locator('#prevM').click();assert.equal(await read(),10000);
}));

test('Day rollover refresh preserves a draft and then follows the current month',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base+'?demo=1');
 const result=await page.evaluate(()=>{
  const NativeDate=Date,old=new NativeDate(2027,0,31,23,59),next=new NativeDate(2027,1,1,0,1);
  let instant=old;window.Date=class extends NativeDate{constructor(...args){super(...(args.length?args:[instant.getTime()]));}static now(){return instant.getTime();}};
  try{
   DB.accounts=[];DB.plans=[];DB.settings.handStart=10000;DB.settings.cur='₽';DB.settings.proCreditLines=[];
   DB.txs=[{id:'feb-income',type:'inc',sum:2000,date:'2027-02-01',cat:'Зарплата'}];
   viewYear=2027;viewMonth=0;render();openTxSheet(null);$('amount').value='123';
   instant=next;refreshCalendarDay();
   const draftPreserved=$('amount').value==='123'&&viewMonth===0&&$('sheetWrap').classList.contains('open');
   closeTxSheet();document.activeElement?.blur();refreshCalendarDay();
   return {draftPreserved,month:viewMonth,day:lastRenderedDay,cash:everydayMoney()};
  }finally{window.Date=NativeDate;}
 });
 assert.deepEqual(result,{draftPreserved:true,month:1,day:'2027-02-01',cash:12000});
}));

test('Budget calculations use exact cents and never show phantom shortage',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base+'?demo=1');
 const result=await page.evaluate(()=>{
  const f=KassaFinance,events=[{day:0,type:'exp',sum:0.1},{day:1,type:'exp',sum:0.2}],today='2027-01-01';
  const nav=f.cashNavigator(today,0.3,events,0,1);
  const reserve=f.cashNavigator(today,0.3,[{day:0,type:'exp',sum:0.1}],0.2,0);
  const alloc=f.cashAllocation(0.3,0.1,0.2);
  const pulse=f.budgetPulse({available:0.3,obligations:0.1+0.2,reserve:0,points:nav.rows,next:{}},{rows:[]},{});
  const limit=f.cashNavigator(today,0.58,[],0,1);
  const over=f.budgetPulse({available:1,obligations:0,reserve:0,points:[],next:{}},{rows:[{category:'Еда',amount:0.1+0.2}]},{'Еда':0.3});
  return {end:nav.end,gap:nav.gap,reserveBreach:reserve.reserveBreach,alloc,pulse,daily:limit.daily,over};
 });
 assert.deepEqual(result,{end:0,gap:null,reserveBreach:null,alloc:{cash:0.3,payments:0.1,protectedReserve:0.2,free:0,shortage:0},pulse:'ok',daily:0.29,over:'ok'});
}));


test('Editing and deleting fractional expenses preserves balance and supports safe undo',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base+'?demo=1');
 await page.evaluate(()=>{DB.accounts=[];DB.plans=[];DB.txs=[];DB.settings.cur='₽';DB.settings.handStart=0.3;DB.settings.proReserve=0;DB.settings.proCreditLines=[];DB.settings.expressEntry={};save();render();openTxSheet(null);});
 await page.locator('#amount').fill('0.1');await page.locator('#saveBtn').click();
 await page.evaluate(()=>openTxSheet(null));await page.locator('#amount').fill('0.2');
 await page.evaluate(()=>{window.confirm=()=>{throw Error('Unexpected insufficient-funds warning');};});
 await page.locator('#saveBtn').click();
 assert.equal(await page.evaluate(()=>walletBalance()),0);
 assert.equal(await page.evaluate(()=>DB.txs.length),2);
 await page.evaluate(()=>openTxSheet(null));await page.locator('#amount').fill('0.03');
 const pending=await page.evaluate(()=>{closeTxSheet();return localStorage.getItem(EXPRESS_DRAFT_KEY);});
 assert.equal(JSON.parse(pending).amount,'0.03');
 await page.evaluate(()=>{window.confirm=()=>true;openTxSheet(DB.txs[1]);});
 await page.locator('#txDeleteBtn').click();assert.equal(await page.evaluate(()=>walletBalance()),0.2);
 assert.equal(await page.evaluate(()=>localStorage.getItem(EXPRESS_DRAFT_KEY)),pending);
 assert.equal(await page.locator('#undoBtn').isVisible(),true);
 await page.locator('#undoBtn').click();assert.equal(await page.evaluate(()=>walletBalance()),0);
 assert.equal(await page.evaluate(()=>DB.txs.length),2);
 await page.evaluate(()=>openTxSheet(DB.txs[1]));
 await page.locator('#amount').fill('0.15');await page.locator('#saveBtn').click();
 assert.equal(await page.evaluate(()=>walletBalance()),0.05);
 assert.equal(await page.evaluate(()=>localStorage.getItem(EXPRESS_DRAFT_KEY)),pending);
 await page.evaluate(()=>clearDraft());
 await page.evaluate(()=>openTxSheet(null));await page.locator('#amount').fill('0.01');await page.evaluate(()=>{$('date').value='';formDateChoice='other';updateTxSummary();});
 await page.locator('#saveBtn').click();assert.match(await page.locator('#txFormError').innerText(),/дату операции/);
 assert.equal(await page.evaluate(()=>DB.txs.length),2);
}));


test('Currency settings cannot relabel recorded money and historical exchange edits preserve original values',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base+'?demo=1');
 await page.evaluate(()=>{
  DB.settings.cur='₽';DB.settings.rates={'$':90,'€':100};DB.settings.handStart=1000;DB.settings.proReserve=0;DB.settings.proCreditLines=[];DB.plans=[];DB.templates=[];DB.budgets={};DB.settings.expressEntry={};
  DB.accounts=[{id:'usd',kind:'cash',name:'Доллары',cur:'$',start:100},{id:'rub',kind:'cash',name:'Рубли',cur:'₽',start:0},{id:'eur',kind:'cash',name:'Евро',cur:'€',start:0}];
  DB.txs=[{id:'old-exchange',type:'move',acc:'usd',to:'eur',exchange:{from:10,to:9},sum:800,cat:'Перевод',date:proISO(new Date())}];
  save();render();
  window.currencyAlerts=[];window.alert=m=>currencyAlerts.push(m);
 });
 const before=await page.evaluate(()=>JSON.stringify(DB));
 await page.evaluate(()=>{$('baseCurBtn').click();pickCur='$';$('baseCurSaveBtn').click();});
 assert.equal(await page.evaluate(()=>JSON.stringify(DB)),before);
 assert.match(await page.evaluate(()=>currencyAlerts.at(-1)),/Основную валюту нельзя менять/);
 await page.evaluate(()=>{$('baseCurCancelBtn').click();openAccSheet(accById('usd'));accCurPick='₽';$('accSaveBtn').click();});
 assert.equal(await page.evaluate(()=>JSON.stringify(DB)),before);
 assert.match(await page.evaluate(()=>currencyAlerts.at(-1)),/Нельзя изменить валюту счёта/);
 await page.evaluate(()=>{$('accWrap').classList.remove('open');openTxSheet(DB.txs[0]);$('note').value='Уточнение';});
 await page.locator('#saveBtn').click();
 assert.deepEqual(await page.evaluate(()=>({sum:DB.txs[0].sum,exchange:DB.txs[0].exchange,note:DB.txs[0].note,usd:accBalanceCur(accById('usd')),eur:accBalanceCur(accById('eur'))})),{sum:800,exchange:{from:10,to:9},note:'Уточнение',usd:90,eur:9});
 await page.evaluate(()=>{openTxSheet(null);setExpressType('move',true);formSource='usd';formDestination='rub';renderAccChips();});
 await page.locator('#amount').fill('10');await page.locator('#rate').fill('95');await page.locator('#saveBtn').click();
 assert.deepEqual(await page.evaluate(()=>({sum:DB.txs.at(-1).sum,exchange:DB.txs.at(-1).exchange,usd:accBalanceCur(accById('usd')),rub:accBalanceCur(accById('rub'))})),{sum:950,exchange:{from:10,to:950},usd:80,rub:950});
}));


for(const [name,engine,width] of [['Chromium',chromium,320],['WebKit',webkit,390]])test(name+' bank import rejects ambiguous currency accounts and retains identical legitimate purchases',async()=>withPage(engine,width,async(page,base)=>{
 await page.goto(base+'?demo=1');
 await page.evaluate(()=>{
  DB.settings.cur='₽';DB.settings.handStart=0;DB.accounts=[{id:'rub-card',kind:'cash',cur:'₽',name:'Рублёвый счёт',start:1000,bank:'Сбер'},{id:'usd-card',kind:'cash',cur:'$',name:'Валютный счёт',start:100,bank:'Сбер'}];DB.txs=[];DB.plans=[];save();render();
 });
 const date=await page.evaluate(()=>proISO(new Date()));
 const file={name:'repeat.csv',mimeType:'text/csv',buffer:Buffer.from('Дата;Сумма;Описание\r\n'+date+';-10,25;Магазин\r\n'+date+';-10,25;Магазин')};
 const before=await page.evaluate(()=>storage.read());
 await page.locator('#proBank').click();await page.locator('#bankAccChips [data-a="usd-card"]').click();
 await page.locator('#bankFile').setInputFiles(file);
 await page.locator('#bankResult').getByText(/только для счетов в основной валюте/).waitFor();
 assert.equal(await page.locator('#bankImportBtn').isVisible(),false);
 assert.equal(await page.evaluate(()=>storage.read()),before);
 await page.locator('#bankAccChips [data-a="rub-card"]').click();await page.locator('#bankFile').setInputFiles(file);
 await page.locator('[data-import-i]').first().waitFor();assert.equal(await page.locator('[data-import-i]:checked').count(),2);
 await page.locator('#bankImportBtn').click();await page.locator('#bankWrap').waitFor({state:'hidden'});
 assert.deepEqual(await page.evaluate(()=>({count:DB.txs.length,rub:accBalanceCur(accById('rub-card')),usd:accBalanceCur(accById('usd-card'))})),{count:2,rub:979.5,usd:100});
 const after=await page.evaluate(()=>storage.read());
 await page.reload();await page.locator('#proBank').click();await page.locator('#bankAccChips [data-a="rub-card"]').click();await page.locator('#bankFile').setInputFiles(file);
 await page.locator('#bankResult').getByText('Нет новых операций для импорта.').waitFor();
 assert.equal(await page.locator('#bankImportBtn').isVisible(),false);
 assert.deepEqual(JSON.parse(await page.evaluate(()=>storage.read())).txs,JSON.parse(after).txs);
}));

test('Storage fault matrix rejects invalid and stale writes and retains rollback copies',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base+'?demo=1');
 const outcomes=await page.evaluate(()=>{
  const core=KassaFinance,key='isolated-test',old={txs:[{id:'one',type:'inc',sum:100,date:'2026-12-01'}]},next={txs:[...old.txs,{id:'two',type:'exp',sum:10,date:'2026-12-02'}]},backup={txs:[]};
  const output=[];
  for(const method of ['save','replace','importBatch','guardedBatch']){
   const suffix=method==='replace'?'_before_restore':method==='guardedBatch'?'_before_transfer':'_before_bank_import';
   const map=new Map([[key,JSON.stringify(old)],[key+suffix,JSON.stringify(backup)],[key+'_last_good',JSON.stringify(backup)]]);
   let fault=null;
   const backend={getItem:k=>map.get(k)??null,setItem:(k,v)=>{if(k===fault)throw Error('Simulated disk failure');map.set(k,v);},removeItem:k=>map.delete(k)};
   const adapter=core.createStorageAdapter(backend,key);
   const call=db=>method==='guardedBatch'?adapter.guardedBatch(db,suffix):adapter[method](db);
   const unchanged=()=>map.get(key)===JSON.stringify(old)&&map.get(key+suffix)===JSON.stringify(backup)&&map.get(key+'_last_good')===JSON.stringify(backup);
   const rejects=db=>{try{call(db);return false;}catch{return true;}};
   const invalid=rejects({txs:[...old.txs,...old.txs]})&&unchanged();
   fault=key;const failed=rejects(next)&&unchanged();fault=null;
   const external=JSON.stringify({txs:[{id:'external',type:'inc',sum:50,date:'2026-12-03'}]});map.set(key,external);
   const stale=rejects(next)&&map.get(key)===external;
   output.push({method,invalid,failed,stale});
  }
  return output;
 });
 assert.deepEqual(outcomes,['save','replace','importBatch','guardedBatch'].map(method=>({method,invalid:true,failed:true,stale:true})));
}));

test('Backup validation rejects corrupted dates, duplicate IDs, broken account links and damaged receipt attachments without mutation',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base+'?demo=1');
 const result=await page.evaluate(()=>{
  const core=KassaFinance,original=storage.read(),base={txs:[{id:'a',type:'exp',sum:12.5,date:'2026-12-01',cat:'Еда'}],accounts:[]};
  const variations=[
   {txs:[...base.txs,...base.txs]},
   {txs:[{...base.txs[0],date:'2027-02-29'}]},
   {txs:[{...base.txs[0],src:'missing'}]},
   {txs:[{...base.txs[0],sum:-1}]},
   {txs:[{...base.txs[0],sum:NaN}]},
   {txs:[{...base.txs[0],smartScan:{items:[],photo:'data:image/jpeg;base64,YQ==',checksum:'invalid'}}]},
   {txs:[{...base.txs[0],split:[{cat:'A',sum:1},{cat:'B',sum:2}]}]},
   {txs:base.txs,accounts:[{id:'x',kind:'cash'},{id:'x',kind:'cash'}]}
  ];
  const rejects=variations.map(data=>{try{core.validateBackup(data);return false;}catch{return true;}});
  return {rejects,unchanged:storage.read()===original,valid:core.validateBackup(base).txs[0].sum};
 });
 assert.deepEqual(result,{rejects:Array(8).fill(true),unchanged:true,valid:12.5});
}));

test('Financial help and risk messages match actual cash terminology',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base+'?demo=1');
 const result=await page.evaluate(()=>{
  const risk=hybridRiskStatus({gap:{date:'2027-01-02'}}),reserve=hybridRiskStatus({reserveBreach:{date:'2027-01-02'}}),help=MINI_HELP.dashboardHero[1];
  return {risk:risk.querySelector('strong').textContent,reserve:reserve.querySelector('strong').textContent,help,example:MINI_HELP.dashboardHero[2]};
 });
 assert.equal(result.risk,'Денег может не хватить');
 assert.equal(result.reserve,'Может понадобиться резерв');
 assert.match(result.help,/Свободные деньги/);
 assert.match(result.help,/основной валюте/);
 assert.match(result.help,/иностранная валюта считаются отдельно/);
 assert.match(result.example,/12 000 ₽/);
}));

test('Chromium cached app opens, records and edits expenses completely offline',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base+'?demo=1');
 await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
 await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
 await page.evaluate(()=>{
  DB.accounts=[];DB.plans=[];DB.txs=[];DB.settings.cur='₽';DB.settings.handStart=1000;DB.settings.proReserve=0;DB.settings.proCreditLines=[];DB.settings.expressEntry={};save();render();
 });
 await page.context().setOffline(true);
 try{
  await page.reload();await page.locator('#proDashboard').waitFor();
  assert.equal(await page.evaluate(()=>everydayMoney()),1000);
  await page.evaluate(()=>openTxSheet(null));await page.locator('#amount').fill('123.45');await page.locator('#saveBtn').click();
  assert.equal(await page.evaluate(()=>everydayMoney()),876.55);
  await page.reload();
  assert.equal(await page.evaluate(()=>DB.txs.length),1);
  await page.evaluate(()=>openTxSheet(DB.txs[0]));await page.locator('#amount').fill('100');await page.locator('#saveBtn').click();
  assert.equal(await page.evaluate(()=>everydayMoney()),900);
  await page.reload();
  assert.deepEqual(await page.evaluate(()=>({count:DB.txs.length,cash:everydayMoney()})),{count:1,cash:900});
 }finally{await page.context().setOffline(false);}
},root,'allow'));


test('Deleting and undoing a linked regular payment reopens and completes the original occurrence',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base+'?demo=1');
 const result=await page.evaluate(()=>{
  const today=proISO(new Date()),month=today.slice(0,7);
  DB.accounts=[];DB.txs=[{id:'payment',type:'exp',sum:100,date:today,cat:'Другое',note:'Связь (по плану)',planId:'regular',planMonth:month}];
  DB.plans=[{id:'regular',name:'Связь',type:'exp',day:1,sum:100,lastDone:month},{id:'skipped',name:'Подписка',type:'exp',day:1,sum:50,lastDone:month}];
  DB.settings.handStart=1000;save();render();
  const completed=()=>KassaFinance.planOccurrenceDone(DB.plans[0],month,DB.txs,today);
  const original=completed();
  deleteTx('payment');const removed={done:completed(),cash:everydayMoney(),skip:DB.plans[1].lastDone===month};
  $('undoBtn').click();const restored={done:completed(),cash:everydayMoney()};
  deleteTx('payment');const saved=JSON.parse(storage.read());
  return {original,removed,restored,persisted:saved.plans[0].lastDone,retainedSkip:saved.plans[1].lastDone===month};
 });
 assert.deepEqual(result,{original:true,removed:{done:false,cash:1000,skip:true},restored:{done:true,cash:900},persisted:'',retainedSkip:true});
}));

test('Regular payment write failure leaves saved and displayed history unchanged; retry and undo are safe',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base+'?demo=1');
 const result=await page.evaluate(()=>{
  const today=proISO(new Date()),month=today.slice(0,7);
  DB.accounts=[];DB.txs=[];DB.settings.handStart=1000;
  DB.plans=[{id:'regular',name:'Связь',type:'exp',day:1,sum:100,lastDone:''}];
  save();render();renderDue();
  const before=storage.read(),originalSet=Storage.prototype.setItem,originalAlert=window.alert;
  window.alert=()=>{};
  let failed;
  try{
   Storage.prototype.setItem=function(k,v){if(k===KEY)throw Error('Simulated full disk');return originalSet.call(this,k,v);};
   $('dueBox').querySelector('.h-due-ok').click();
   failed=DB.txs.length===0&&DB.plans[0].lastDone===''&&storage.read()===before;
  }finally{Storage.prototype.setItem=originalSet;window.alert=originalAlert;}
  $('dueBox').querySelector('.h-due-ok').click();
  const saved=DB.txs.length===1&&DB.txs[0].planId==='regular'&&KassaFinance.planOccurrenceDone(DB.plans[0],month,DB.txs,today);
  $('undoBtn').click();
  const undone=DB.txs.length===0&&!KassaFinance.planOccurrenceDone(DB.plans[0],month,DB.txs,today)&&everydayMoney()===1000;
  return {failed,saved,undone};
 });
 assert.deepEqual(result,{failed:true,saved:true,undone:true});
}));


for(const [name,engine,width] of [['Chromium',chromium,320],['WebKit',webkit,390]])test(name+' factual dashboard, text summary, PDF and CSV agree on dated and split operations',async()=>withPage(engine,width,async(page,base)=>{
 await page.goto(base+'?demo=1');
 const result=await page.evaluate(()=>{
  const now=new Date(),today=proISO(now),future=proISO(new Date(now.getFullYear(),now.getMonth()+1,15));
  DB.settings.cur='₽';DB.settings.rates={'$':90,'€':100};DB.settings.handStart=1000;DB.settings.proReserve=0;DB.settings.proCreditLines=[];DB.plans=[];DB.budgets={};
  DB.accounts=[{id:'card',kind:'cash',name:'Карта',cur:'₽',start:9000},{id:'fx',kind:'cash',name:'Доллары',cur:'$',start:100},{id:'safe',kind:'sav',name:'Резерв',cur:'₽',start:5000}];
  DB.txs=[
   {id:'income',type:'inc',sum:4000,date:today,cat:'Зарплата',dst:'card'},
   {id:'split',type:'exp',sum:123.45,date:today,src:'card',cat:'Еда',split:[{cat:'Еда',sum:100},{cat:'Дом',sum:23.45}]},
   {id:'exchange',type:'move',sum:950,date:today,acc:'fx',to:'card',exchange:{from:10,to:950}},
   {id:'future',type:'exp',sum:99999,date:future,cat:'Будущий расход',src:'card'}
  ];
  viewYear=now.getFullYear();viewMonth=now.getMonth();save();render();
  const before=storage.read(),summary=buildAiReport(),pdf=KassaFinance.financialReport(DB,'month',today.slice(0,7),today).html;
  const rows=[];const original=download;try{download=(name,content)=>rows.push(content);exportTransactions(DB.txs,'audit.csv');}finally{download=original;}
  return {cash:everydayMoney(),shown:$('homeAvailable').textContent,summary,pdf,csv:rows[0],unchanged:storage.read()===before};
 });
 const compact=s=>s.replace(/[\u00a0\u202f]/g,' ');
 assert.equal(result.cash,14826.55);
 assert.match(compact(result.shown),/14 826,55/);
 assert.match(compact(result.summary),/Свободные деньги: 14 826,55 ₽/);
 assert.match(compact(result.summary),/Счёт «Карта»: 13 826,55 ₽/);
 assert.match(compact(result.summary),/расходы 123,45 ₽/);
 assert.match(compact(result.summary),/Будущие записи \(не входят в реальные итоги\): доходы 0 ₽, расходы 99 999 ₽/);
 assert.match(compact(result.pdf),/123,45 ₽/);
 assert.doesNotMatch(result.pdf,/Будущий расход/);
 assert.match(compact(result.csv),/10 \$ → 950 ₽/);
 assert.match(compact(result.csv),/Еда: 100 ₽; Дом: 23,45 ₽/);
 assert.match(result.csv,/Запланировано/);
 assert.equal(result.unchanged,true);
}));

test('Currency entries round half cents once, preserve historical amounts and reject malformed input',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base+'?demo=1');
 const result=await page.evaluate(()=>{
  DB.txs=[];DB.accounts=[];DB.settings.cur='₽';DB.settings.expressEntry={};
  openTxSheet(null);setExpressType('inc',true);formDestination='';formCur='$';
  const entry=(amount,rate)=>{$('amount').value=amount;$('rate').value=rate;return buildExpressRecord().rec;};
  const rejects=(a,r)=>{try{entry(a,r);return false;}catch{return true;}};
  const t=entry('1','80,085');
  const amounts=[t.sum,entry('1','80,08499').sum,entry('1\u202f234,56','1').sum,entry('000,01','1,5').sum];
  const invalid=[rejects('1 2','80'),rejects('1','8 0'),rejects('900719925474099','1'),rejects('1','0,001')];
  const legacy={...t,sum:80.08};DB.txs.push(legacy);openTxSheet(legacy);$('note').value='Исправлено';
  const edited=buildExpressRecord().rec.sum,changed=entry('2','80,085').sum;
  DB.accounts=[{id:'usd',kind:'cash',name:'USD',cur:'$',start:10},{id:'rub',kind:'cash',name:'RUB',cur:'₽',start:0}];
  openTxSheet(null);setExpressType('move',true);formSource='usd';formDestination='rub';
  const move=entry('1','80,085');
  return {amounts,invalid,edited,changed,transfer:[move.exchange.from,move.exchange.to,move.sum]};
 });
 assert.deepEqual(result,{amounts:[80.09,80.08,1234.56,0.02],invalid:[true,true,true,true],edited:80.08,changed:160.17,transfer:[1,80.09,80.09]});
}));

test('Account and month balances use the same half-cent conversion for positive and negative balances',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base+'?demo=1');
 const result=await page.evaluate(()=>{
  DB.txs=[];DB.settings.cur='₽';DB.settings.rates={'$':80.085};DB.settings.handStart=0;
  const account={id:'fx',kind:'cash',cur:'$',start:1};DB.accounts=[account];
  const now=new Date(),balances=()=>[accBalanceBase(account),proMonthBalances(now.getFullYear(),now.getMonth(),now).liquid];
  const credit=balances();account.start=-1;
  return [credit,balances()];
 });
 assert.deepEqual(result,[[80.09,80.09],[-80.09,-80.09]]);
}));


test('Final audit: fractional cash balances agree across wallet, accounts and selected month',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base+'?demo=1');
 const result=await page.evaluate(()=>{
  DB.txs=[];DB.settings.cur='₽';DB.settings.handStart=0.1;
  DB.accounts=[{id:'a',kind:'cash',cur:'₽',start:0.2},{id:'b',kind:'cash',cur:'₽',start:0.3}];
  const now=new Date(),month=proMonthBalances(now.getFullYear(),now.getMonth(),now);
  return [everydayMoney(),handTotal(),month.liquid].map(n=>Math.round(n*100));
 });
 assert.deepEqual(result,[60,60,60]);
}));


test('Final audit: help describes available PDF reports and scanner fallback needs no technical QR text',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base+'?demo=1');
 const result=await page.evaluate(()=>{
  const faq=[...document.querySelectorAll('details')].find(d=>d.querySelector('summary')?.textContent==='Как выгрузить отчёт в таблицу?');
  const help=faq?.textContent||'';
  const original=window.KassaAndroid;
  try{
   window.KassaAndroid={scanReceipt(){throw Error('camera unavailable');}};
   $('receiptCamera').onclick();
   return {help,hasPdf:!!$('reportPdf'),error:$('receiptError').textContent};
  }finally{if(original===undefined)delete window.KassaAndroid;else window.KassaAndroid=original;}
 });
 assert.equal(result.hasPdf,true);
 assert.match(result.help,/Сформировать PDF/);
 assert.doesNotMatch(result.help,/PDF-отчёты пока не реализованы/);
 assert.match(result.error,/фотографию или скриншот чека/);
 assert.doesNotMatch(result.error,/Вставь текст QR/);
}));


test('Final audit: contextual help matches forecast horizons and purchase comparison',async()=>withPage(chromium,390,async(page,base)=>{
 await page.goto(base+'?demo=1');
 const result=await page.evaluate(()=>({
  forecast:MINI_HELP.proForecast30,
  purchase:MINI_HELP.proSimulator,
  faq:[...document.querySelectorAll('.faq-items details summary')].map(e=>e.textContent.toLowerCase())
 }));
 assert.match(result.forecast[1],/7, 30, 60 или 90 дней/);
 assert.match(result.purchase[1],/трёх вариантов/);
 assert.ok(result.faq.some(s=>s.includes(result.forecast[3])));
 assert.ok(result.faq.some(s=>s.includes(result.purchase[3])));
}));


test('Final stress: 50000 mixed dated transactions agree with an independent integer-cent ledger',async()=>withPage(chromium,412,async(page,base)=>{
 await page.goto(base+'?demo=1');
 const result=await page.evaluate(()=>{
  const now=new Date(),today=proISO(now),future=proISO(new Date(now.getFullYear(),now.getMonth()+1,10));
  DB.settings.cur='₽';DB.settings.handStart=1000000;DB.plans=[];
  DB.accounts=[{id:'card',kind:'cash',name:'Карта',cur:'₽',start:1000000},{id:'safe',kind:'sav',name:'Копилка',cur:'₽',start:1000000}];
  const oracle=[100000000,100000000,100000000],forecast=oracle.slice();
  DB.txs=Array.from({length:50000},(_,i)=>{
   const cents=i%997+1,sum=cents/100,date=i%5===0?future:today;
   let t={id:'stress-'+i,date,sum,cat:'Тест'},delta;
   switch(i%8){
    case 0:t.type='inc';delta=[cents,0,0];break;
    case 1:t.type='exp';delta=[-cents,0,0];break;
    case 2:t.type='inc';t.dst='card';delta=[0,cents,0];break;
    case 3:t.type='exp';t.src='card';delta=[0,-cents,0];break;
    case 4:t.type='save';t.src='card';t.acc='safe';delta=[0,-cents,cents];break;
    case 5:t.type='take';t.dst='card';t.acc='safe';delta=[0,cents,-cents];break;
    case 6:t.type='save';t.acc='safe';delta=[-cents,0,cents];break;
    default:t.type='take';t.acc='safe';delta=[cents,0,-cents];
   }
   for(let j=0;j<3;j++){forecast[j]+=delta[j];if(date===today)oracle[j]+=delta[j];}
   return t;
  });
  const before=JSON.stringify(DB.txs),start=performance.now();
  const actual=proMonthBalances(now.getFullYear(),now.getMonth(),now);
  const next=proMonthBalances(now.getFullYear(),now.getMonth()+1,now);
  const cents=n=>Math.round(n*100);
  return {actual:[walletBalance(),accBalanceCur(DB.accounts[0]),accBalanceCur(DB.accounts[1]),actual.everyday,actual.liquid,actual.saved].map(cents),
   expected:[...oracle,oracle[0]+oracle[1],oracle[0]+oracle[1],oracle[2]],
   future:[next.everyday,next.liquid,next.saved].map(cents),expectedFuture:[forecast[0]+forecast[1],forecast[0]+forecast[1],forecast[2]],
   intact:before===JSON.stringify(DB.txs),ms:performance.now()-start};
 });
 console.log('Final mixed ledger 50000 operations ms='+result.ms.toFixed(1));
 assert.deepEqual(result.actual,result.expected);
 assert.deepEqual(result.future,result.expectedFuture);
 assert.equal(result.intact,true);
}));

for(const [name,engine,width] of [['Chromium',chromium,412],['WebKit',webkit,390]])test(name+' final stress: repeat navigation, month controls and cancel entry without changing financial records',async()=>withPage(engine,width,async(page,base)=>{
 await page.goto(base+'?demo=1');
 const snapshot=()=>page.evaluate(()=>JSON.stringify([DB.txs,DB.accounts,DB.plans]));
 const before=await snapshot();
 const tabs=[['tabMonth','#proDashboard'],['tabHistory','#history'],['tabAccounts','#capList'],['tabYear','#yearCats'],['tabCap','#proPlanNav'],['tabSet','#moreMenu']];
 for(let round=0;round<3;round++){
  for(const [tab,target] of tabs){
   await page.locator('#'+tab).click();await page.locator(target).waitFor({state:'visible'});
   assert.equal(await page.locator('#errBanner').isVisible(),false);
  }
  await page.locator('#tabMonth').click();
  const month=await page.locator('#monthName').textContent();
  await page.locator('#nextM').click();
  assert.notEqual(await page.locator('#monthName').textContent(),month);
  await page.locator('#prevM').click();
  assert.equal(await page.locator('#monthName').textContent(),month);
  await page.locator('#hybridAdd').click();
  await page.locator('#sheetWrap').waitFor({state:'visible'});
  await page.locator('#sheetWrap [data-help="adaptiveEntry"]').click();
  await page.locator('#miniHelpWrap').waitFor({state:'visible'});
  assert.ok((await page.locator('#miniHelpText').textContent()).trim().length>20);
  await page.locator('#miniHelpClose').click();
  await page.locator('#expressClose').click();
  await page.locator('#sheetWrap').waitFor({state:'hidden'});
  assert.equal(await snapshot(),before);
 }
 await page.reload();
 assert.equal(await snapshot(),before);
}));

for(const [name,engine] of [['Chromium',chromium],['WebKit',webkit]])test(name+' confirms variable salary link, updates forecast and restores estimate after deletion',async()=>withPage(engine,390,async(page,base)=>{
 await page.goto(base);
 const setup=await page.evaluate(()=>{
  const now=new Date(),today=proISO(now),future=proISO(new Date(now.getFullYear(),now.getMonth()+1,15)),ym=future.slice(0,7);
  DB.accounts=[];DB.settings.handStart=30000;DB.settings.cur='₽';DB.settings.proCreditLines=[];
  DB.plans=[{id:'salary-plan',type:'inc',name:'Зарплата',sum:100000,day:15,shift:'none'}];
  DB.txs=[{id:'salary-manual',type:'inc',cat:'Зарплата',sum:85000,date:future,scheduledEntry:true}];
  save();render();return {ym,future,today};
 });
 await page.locator('#tabCap').click();
 await page.locator('[data-plan-section="forecast"]').click();
 const btn=page.locator('#proPlanFact button').filter({hasText:'Сверить: Зарплата'});
 assert.equal(await btn.count(),1);assert.equal(await btn.isVisible(),true);await btn.click();
 await page.reload();
 assert.equal(await page.evaluate(()=>DB.txs[0].planId==='salary-plan'&&DB.txs[0].scheduledEntry===true),true,'link persists after reload');
 await page.locator('#tabCap').click();
 await page.locator('[data-plan-section="forecast"]').click();
 assert.equal(await btn.count(),0,'linked record no longer offered');
 const result=await page.evaluate(({ym,future})=>{
  const get=()=>proForecastEvents(new Date(new Date().setHours(0,0,0,0)),90).filter(e=>e.date.startsWith(ym)&&e.type==='inc');
  const record=DB.txs[0],before=get(),balance=everydayMoney();
  const linked=record.planId==='salary-plan'&&record.planMonth===ym;
  record.sum=91000;save();render();const edited=get();
  const removed=deleteTx(record.id);const restored=get();
  $('undoBtn').click();const undone=get();
  return {linked,before:before.map(e=>e.sum),edited:edited.map(e=>e.sum),restored:restored.map(e=>e.sum),undone:undone.map(e=>e.sum),balance,removed,count:DB.txs.length,actual:proActualTxs().length};
 },setup);
 assert.deepEqual(result,{linked:true,before:[85000],edited:[91000],restored:[100000],undone:[91000],balance:30000,removed:true,count:1,actual:0});
}));
