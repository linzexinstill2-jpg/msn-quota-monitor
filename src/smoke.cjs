const fs=require('node:fs'),path=require('node:path');
async function loaded(w){if(w.webContents.isLoading())await new Promise((resolve,reject)=>{w.webContents.once('did-finish-load',resolve);w.webContents.once('did-fail-load',()=>reject(Error('LOAD_FAILED')))});await w.webContents.executeJavaScript('if(!window.ready)throw Error("RENDERER_NOT_READY");window.ready');}
async function verify({windows,hub,root,publish,adapter}){
 const checks=[];const check=(name,ok)=>{if(!ok)throw Error(name);checks.push(name);};
 for(const [mode,w]of windows){await loaded(w);const state=await w.webContents.executeJavaScript('window.quota.state()');check(mode+' shared accounts',state.accounts.length===2);const metrics=await w.webContents.executeJavaScript('({width:innerWidth,height:innerHeight,scroll:document.documentElement.scrollWidth,overs:[...document.querySelectorAll("*")].filter(e=>e.getBoundingClientRect().right>innerWidth).map(e=>e.tagName+"."+e.className)})');if(metrics.scroll>metrics.width)console.log(mode,metrics);check(mode+' no overflow',metrics.scroll<=metrics.width);check(mode+' no English menu',w.isMenuBarVisible()===false);}
 const manager=windows.get('manager');
 const resetState=JSON.parse(fs.readFileSync(path.join(root,'quota-reset-notifications.json'),'utf8'));
 check('three quota windows tracked with assistant reminders',resetState.enabled&&Object.values(resetState.windows).length===3&&Object.values(resetState.windows).filter(w=>w.account==='账号 1'&&w.kind==='five').length===0);
 check('assistant reminder status visible',await manager.webContents.executeJavaScript("document.querySelector('.quota-reset-reminder-status').textContent.includes('已开启')"));
 const oldWarning=require('./hub.cjs').explain(Error('CLIENT_RUNNING'));hub.operationErrors.set('Account-02',oldWarning);hub.note=oldWarning;publish();
 hub.busy=true;adapter.write(hub.vault.data.profiles['Account-02'].auth);await new Promise(r=>setTimeout(r,1400));
 check('external identity updates all views while quota busy',(await Promise.all([...windows.values()].map(w=>w.webContents.executeJavaScript("window.quota.state().then(s=>s.active==='Account-02'&&!s.note.includes('完全关闭')&&!s.accounts[1].error)")))).every(Boolean));
 check('external switch updates active card color',await manager.webContents.executeJavaScript("document.querySelector('.account.active').textContent.includes('账号 2')"));
 hub.busy=false;
 await manager.webContents.executeJavaScript("window.quota.switchTo('Account-02')");publish();
 check('already active switch needs no restart',hub.note.includes('无需重启'));
 manager.show();manager.minimize();await new Promise(r=>setTimeout(r,200));await windows.get('mini').webContents.executeJavaScript("window.quota.show('manager')");await new Promise(r=>setTimeout(r,300));check('opening manager restores minimized window',manager.isVisible()&&!manager.isMinimized());
 for(const [mode,w]of windows){check(mode+' follows account',await w.webContents.executeJavaScript("window.quota.state().then(s=>s.active==='Account-02')"));}
 await manager.webContents.executeJavaScript("window.quota.switchTo('Account-01')");publish();
 check('warmup per-account button',await manager.webContents.executeJavaScript("[...document.querySelectorAll('.actions button')].some(b=>b.textContent==='预热')"));
 check('schedule controls inside each account',await manager.webContents.executeJavaScript("document.querySelectorAll('.account .warmup-schedule').length===2&&!document.querySelector('footer .warmup-schedule')"));
 check('unnecessary close-client note removed',await manager.webContents.executeJavaScript("!document.querySelector('#notice').textContent.includes('切号前关闭')"));
 await manager.webContents.executeJavaScript("window.warmupSchedule.save('Account-02',{enabled:true,time:'18:45'})");
 check('custom schedule saved and next run visible',await manager.webContents.executeJavaScript("window.quota.state().then(s=>s.accounts[1].schedule.enabled&&s.accounts[1].schedule.time==='18:45'&&s.accounts[1].schedule.nextAt>Date.now()&&document.querySelectorAll('.schedule-next')[1].textContent.includes('下次'))"));
 check('schedule persisted by account identity',JSON.parse(fs.readFileSync(path.join(root,'preferences.json'),'utf8')).warmupSchedules['synthetic-two'].time==='18:45');
 check('other account remains unscheduled',await manager.webContents.executeJavaScript("window.quota.state().then(s=>!s.accounts[0].schedule.enabled)"));
 await manager.webContents.executeJavaScript("window.warmupSchedule.save('Account-02',{enabled:false,time:'18:45'})");
 check('schedule can be disabled',await manager.webContents.executeJavaScript("window.quota.state().then(s=>!s.accounts[1].schedule.enabled&&s.accounts[1].schedule.nextAt===null)"));
 await manager.webContents.executeJavaScript("window.warmupSchedule.save('Account-02',{enabled:true,time:'18:45'})");
 check('advanced controls hidden',await manager.webContents.executeJavaScript("![...document.querySelectorAll('footer button')].some(b=>/全选可预热|预热已选|置顶卡片/.test(b.textContent)) && document.querySelectorAll('.warmup-select input').length===0"));
 await manager.webContents.executeJavaScript("window.quota.warmup(['Account-02'])");
 check('warmup finished',await manager.webContents.executeJavaScript("window.quota.state().then(s=>s.accounts[1].warmup.status==='success'&&s.active==='Account-01')"));
 check('reminders initially enabled',await manager.webContents.executeJavaScript("window.quota.state().then(s=>s.expiryReminders===true)"));
 await manager.webContents.executeJavaScript('window.quota.toggleExpiryReminders()');check('reminders toggled off',await manager.webContents.executeJavaScript("window.quota.state().then(s=>s.expiryReminders===false)"));
 await manager.webContents.executeJavaScript('window.quota.toggleExpiryReminders()');check('reminders enabled again',await manager.webContents.executeJavaScript("window.quota.state().then(s=>s.expiryReminders===true)"));
 check('subscription rows',await manager.webContents.executeJavaScript("document.querySelectorAll('.subscription').length===2"));
 await manager.webContents.executeJavaScript("window.quota.setSubscription('Account-01','2026-12-24T18:30')");
 check('subscription saved',await manager.webContents.executeJavaScript("window.quota.state().then(s=>s.accounts[0].subscription.source==='manual'&&s.accounts[0].subscription.expiresAt===new Date('2026-12-24T18:30').getTime()&&s.accounts[1].subscription.expiresAt===null)"));
 check('subscription persisted',Object.values(JSON.parse(fs.readFileSync(path.join(root,'preferences.json'),'utf8')).subscriptions).includes('2026-12-24T18:30'));
 check('subscription invalid rejected',await manager.webContents.executeJavaScript("window.quota.setSubscription('Account-01','invalid').then(s=>s.accounts[0].subscription.source==='manual')"));
 await manager.webContents.executeJavaScript("window.quota.setSubscription('Account-01','')");
 check('subscription cleared',await manager.webContents.executeJavaScript("window.quota.state().then(s=>s.accounts[0].subscription.expiresAt===null)"));
 const card=windows.get('card');check('weekly-only hides 5h',!await card.webContents.executeJavaScript("document.body.innerText.includes('5 小时剩余')"));
 await card.webContents.executeJavaScript("document.querySelector('.credits summary').click()");check('reset dates expand',await card.webContents.executeJavaScript("document.querySelector('details.credits').open && document.querySelectorAll('li').length===3"));
 await card.webContents.executeJavaScript('window.quota.theme()');check('theme shared',await manager.webContents.executeJavaScript("window.quota.state().then(s=>s.theme==='light')"));
 check('autostart initially off',await manager.webContents.executeJavaScript("window.quota.state().then(s=>s.autoStart===false)"));
 await manager.webContents.executeJavaScript('window.quota.autostart()');check('autostart toggles on',await manager.webContents.executeJavaScript("window.quota.state().then(s=>s.autoStart===true)"));
 await manager.webContents.executeJavaScript('window.quota.autostart()');check('autostart toggles off',await manager.webContents.executeJavaScript("window.quota.state().then(s=>s.autoStart===false)"));
 for(const [mode,w]of windows){await manager.webContents.executeJavaScript(`window.quota.show(${JSON.stringify(mode)})`);await new Promise(r=>setTimeout(r,200));try{const png=await w.webContents.capturePage();fs.writeFileSync(path.join(root,`${mode}.png`),png.toPNG());checks.push(mode+' screenshot');}catch{checks.push(mode+' screenshot unavailable');}}
 check('card drag surface',await card.webContents.executeJavaScript("getComputedStyle(document.querySelector('.surface')).getPropertyValue('-webkit-app-region')==='drag'"));
 check('card controls clickable',await card.webContents.executeJavaScript("document.querySelectorAll('.window-controls button').length===3 && getComputedStyle(document.querySelector('.window-controls')).getPropertyValue('-webkit-app-region')==='no-drag'"));
 const capture=await card.webContents.capturePage();check('transparent corner',capture.toBitmap()[3]===0);
 await card.webContents.executeJavaScript("window.windowControls.invoke('maximize')");await new Promise(r=>setTimeout(r,300));check('maximize',card.isMaximized());
 await card.webContents.executeJavaScript("window.windowControls.invoke('maximize')");await new Promise(r=>setTimeout(r,300));check('restore',!card.isMaximized());
 check('card stays ordinary after restore',!card.isAlwaysOnTop());check('mini remains topmost',windows.get('mini').isAlwaysOnTop());
 await manager.webContents.executeJavaScript("window.quota.show('mini')");const mini=windows.get('mini');mini.hide();await new Promise(r=>setTimeout(r,1000));check('mini returns after external hide',mini.isVisible()&&!mini.isMinimized());
 await mini.webContents.executeJavaScript('window.quota.hide()');await new Promise(r=>setTimeout(r,1000));check('mini deliberate hide respected',!mini.isVisible());
 check('mini does not steal focus',!mini.isFocusable());check('mini minimization disabled',!mini.isMinimizable());
 await manager.webContents.executeJavaScript("window.quota.show('mini')");await new Promise(r=>setTimeout(r,200));
 const miniCap=await mini.webContents.capturePage();check('mini transparent corner clean',miniCap.toBitmap()[3]===0);
 const beforePos=mini.getPosition();
 await mini.webContents.executeJavaScript("window.windowControls.dragStart().then(()=>window.windowControls.dragMove(40,25)).then(()=>window.windowControls.dragEnd())");
 const afterPos=mini.getPosition();check('mini drag moves window',afterPos[0]===beforePos[0]+40&&afterPos[1]===beforePos[1]+25);
 check('unified app title',manager.getTitle()==='AI 额度监控');
 await card.webContents.executeJavaScript("window.windowControls.invoke('minimize')");await new Promise(r=>setTimeout(r,300));check('minimize',card.isMinimized());card.restore();
 await card.webContents.executeJavaScript("window.windowControls.invoke('close')");check('close hides card',!card.isVisible());
 const rendererReloaded=new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('RENDERER_RECOVERY_TIMEOUT')),7000);mini.webContents.once('did-finish-load',()=>{clearTimeout(timeout);resolve();});});
 mini.webContents.forcefullyCrashRenderer();await rendererReloaded;await mini.webContents.executeJavaScript('window.ready');check('crashed renderer reloads with shared state',await mini.webContents.executeJavaScript("window.quota.state().then(s=>s.accounts.length===2&&s.version==='11.1.0')"));
await manager.webContents.executeJavaScript('window.quota.toggleCodexOnly()');await new Promise(r=>setTimeout(r,250));
check('codex-only hides gemini mini row completely',!await mini.webContents.executeJavaScript("!!document.querySelector('#geminiMini')"));
check('codex-only shrinks mini window height',mini.getBounds().height<=50);
check('codex-only hides overview gemini card and management',!await manager.webContents.executeJavaScript("!!document.querySelector('#agOverviewSlot')||!!document.querySelector('#antigravity-management')"));
check('codex-only single column overview grid',await manager.webContents.executeJavaScript("document.querySelector('.quick-grid').classList.contains('single-provider')"));
await manager.webContents.executeJavaScript('window.quota.show("mini")');await new Promise(r=>setTimeout(r,200));
try{fs.writeFileSync(path.join(root,'mini-codex-only.png'),(await mini.webContents.capturePage()).toPNG());checks.push('mini codex-only screenshot');}catch{}
try{fs.writeFileSync(path.join(root,'manager-codex-only.png'),(await manager.webContents.capturePage()).toPNG());checks.push('manager codex-only screenshot');}catch{}
await manager.webContents.executeJavaScript('window.quota.toggleCodexOnly()');await new Promise(r=>setTimeout(r,250));
check('dual mode restores gemini mini row',await mini.webContents.executeJavaScript("!!document.querySelector('#geminiMini')"));
check('dual mode restores mini window height',mini.getBounds().height>=68);
 const report={passed:true,syntheticOnly:true,checks,root,productionCredentialAccess:false};fs.writeFileSync(path.join(root,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}
module.exports={verify};
