'use strict';
const {app,BrowserWindow,ipcMain,net,safeStorage,dialog,Menu,screen,Notification,Tray,session,nativeImage,nativeTheme}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {FileAuthAdapter,secureDirectory}=require('./windows.cjs');const {UsageReader,ResetReader}=require('./usage.cjs');const {Vault}=require('./core.cjs');const {Enrollment}=require('./enrollment.cjs');const {Hub,explain}=require('./hub.cjs');
const {findOfficialCli}=require('./cli-path.cjs');
const {Warmup}=require('./warmup.cjs');
const {saveSchedule,scheduleView,WarmupScheduler}=require('./schedule.cjs');
const {expiryStatus,scanReminders}=require('./reminders.cjs');
const {subscription,validateDate,planType,formatPlan}=require('./subscription.cjs');
const {maintainFloating}=require('./floating.cjs');
const {recoverInterruptedWarmups}=require('./recovery.cjs');
const {warmupRunning}=require('./windows.cjs');
const {proxyFromPac}=require('./network.cjs');
const {CodexLifecycle,restartSwitch}=require('./lifecycle.cjs');
const {QuotaResetReminders}=require('./quota-reset.cjs');
const {enqueueAssistant}=require('./assistant-queue.cjs');
const {execFileSync}=require('node:child_process');
const smoke=process.argv.includes('--smoke');
const background=process.argv.includes('--background');
const verifyUI=process.argv.includes('--verify-ui');
// Keep the original safeStorage Local State and vault together. Never silently migrate credentials.
const root=smoke?fs.mkdtempSync(path.join(os.tmpdir(),'codex-delivery-test-')):(process.env.QUOTA_MONITOR_DATA_DIR||path.join(app.getPath('appData'),'msn-quota-monitor'));
app.setPath('userData',path.join(root,'electron'));
if(!app.requestSingleInstanceLock()){app.quit();return;}
const windows=new Map(),wantedWindows=new Map();let hub,enrollment,timer,topTimer,identityTimer,resetReminderTimer,resetReminderService,publishedIdentity,tray,quitting=false,smokeAutoStart=false;
const prefPath=path.join(root,'preferences.json');let prefs={theme:'dark',positions:{},expiryReminders:true,codexOnly:false};
function miniSize(){return [310,prefs.codexOnly?48:72];}
function cardSize(){return [prefs.codexOnly?390:470,560];}
function applyLayoutSizes(){
 const mini=windows.get('mini');
 if(mini&&!mini.isDestroyed()){const [x,y]=mini.getPosition(),[w,h]=miniSize();mini.setMinimumSize(310,42);mini.setBounds({x,y,width:w,height:h});}
 const card=windows.get('card');
 if(card&&!card.isDestroyed()&&!card.isMaximized()){const [x,y]=card.getPosition(),[w,h]=cardSize();card.setBounds({x,y,width:w,height:h});}
}
function updateTrayMenu(){
 if(!tray)return;
 tray.setToolTip(prefs.codexOnly?'AI 额度监控 · 单 Codex':'AI 额度监控 · Codex & Antigravity');
 tray.setContextMenu(Menu.buildFromTemplate([{label:'打开 AI 额度监控',click:()=>makeWindow('manager')},{label:'显示迷你额度胶囊',click:()=>makeWindow('mini')},{label:'隐藏迷你额度胶囊',click:()=>{const w=windows.get('mini');if(w)hideWindow(w,'mini');}},{type:'separator'},{label:'仅显示 Codex（隐藏 Gemini）',type:'checkbox',checked:!!prefs.codexOnly,click:()=>{prefs.codexOnly=!prefs.codexOnly;savePrefs();applyLayoutSizes();updateTrayMenu();hub.note=prefs.codexOnly?'已切换为单 Codex 模式，不再显示 Gemini 行。':'已切换为双平台模式（Codex + Gemini）。';publish();}},{type:'separator'},{label:'退出 AI 额度监控',click:()=>{if(hub.busy){hub.note='正在处理账号，请稍后退出。';publish();return;}quitting=true;app.quit();}}]));
}
function savePrefs(){fs.writeFileSync(prefPath,JSON.stringify(prefs));}
const managedPath=path.join(root,'managed-startup.json');
let startupCache=null;
function managedStartup(){return !smoke&&fs.existsSync(managedPath);}
function autoStartEnabled(){if(smoke)return smokeAutoStart;if(managedStartup()){if(startupCache&&Date.now()-startupCache.at<10000)return startupCache.value;let value=false;try{value=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',"$t=Get-ScheduledTask -TaskName 'MSN-Quota-Monitor' -ErrorAction Stop; if($t.Settings.Enabled){'yes'}else{'no'}"],{encoding:'utf8',windowsHide:true,timeout:5000,stdio:['ignore','pipe','pipe']}).trim()==='yes';}catch{}startupCache={at:Date.now(),value};return value;}return app.getLoginItemSettings({path:process.execPath,args:['--background']}).openAtLogin;}
function setAutoStart(enabled){if(smoke){smokeAutoStart=enabled;return;}if(managedStartup()){execFileSync('schtasks.exe',['/Change','/TN','MSN-Quota-Monitor',enabled?'/ENABLE':'/DISABLE'],{windowsHide:true,timeout:5000,stdio:'pipe'});startupCache=null;return;}app.setLoginItemSettings({openAtLogin:enabled,path:process.execPath,args:['--background']});}
function state(){const s=hub.snapshot();s.accounts=s.accounts.map(p=>{const auth=hub.vault.data.profiles[p.key].auth;return {...p,plan:formatPlan(p.usage?.planType)||planType(auth)||null,schedule:scheduleView(prefs.warmupSchedules?.[auth.accountId]),subscription:subscription(auth,prefs.subscriptions?.[auth.accountId])};});return {...s,version:'11.1.0',theme:prefs.theme,codexOnly:!!prefs.codexOnly,autoStart:autoStartEnabled(),expiryReminders:prefs.expiryReminders!==false,notificationSupported:smoke||Notification.isSupported(),quotaResetReminderEnabled:!!resetReminderService?.data.enabled};}
function publish(){const s=state();publishedIdentity=hub.identity();for(const w of windows.values())if(!w.isDestroyed())w.webContents.send('state',s);return s;}
const activeNotifications=new Set();
function showNotification({title,body}){
 if(smoke)return true;
 const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const w=new BrowserWindow({width:420,height:250,resizable:false,alwaysOnTop:true,show:false,title:'AI 额度到期提醒',autoHideMenuBar:true,backgroundColor:'#1f242c',webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
 activeNotifications.add(w);w.on('closed',()=>activeNotifications.delete(w));w.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 w.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent('<!doctype html><meta charset="utf-8"><style>body{background:#1f242c;color:#f1f5f9;font:14px Microsoft YaHei,sans-serif;margin:24px;line-height:1.8}h3{margin:0 0 12px;color:#29caaa}button{float:right;background:#16a88c;border:0;border-radius:8px;color:white;padding:7px 22px;cursor:pointer}</style><h3>'+escape(title)+'</h3><p>'+escape(body)+'</p><button onclick="window.close()">知道了</button>'));
 w.once('ready-to-show',()=>w.show());return true;
}
function checkReminders(){if(!hub)return;scanReminders(state().accounts,prefs,showNotification,savePrefs);}
async function checkQuotaResetReminders(){if(!resetReminderService)return;try{await resetReminderService.tick(hub.snapshot().accounts.map(p=>({...p,identity:hub.vault.data.profiles[p.key].auth.accountId})));}catch(e){logFailure('quota-reset-reminder',e);}}
function logFailure(kind,error){try{fs.appendFileSync(path.join(root,'runtime.log'),new Date().toISOString()+' '+kind+' '+String(error?.message||error).replace(/Bearer\s+\S+|eyJ[A-Za-z0-9_.-]+/g,'[redacted]').slice(0,800)+'\n');}catch{}}
function pinWindow(w,mode){maintainFloating(w,mode,wantedWindows.get(mode)===true);}
function maintainTopmost(){for(const [mode,w] of windows)pinWindow(w,mode);}
function hideWindow(w,mode){wantedWindows.set(mode,false);w.hide();}
function trayImage(){return nativeImage.createFromPath(path.join(__dirname,nativeTheme.shouldUseDarkColors?'quota-icon.png':'quota-icon-dark.png')).resize({width:16,height:16});}
function makeWindow(mode){
 const previous=windows.get(mode);if(previous&&!previous.isDestroyed()){wantedWindows.set(mode,true);if(previous.isMinimized())previous.restore();if(mode==='mini')previous.showInactive();else{previous.show();previous.focus();}return previous;}
 const size=mode==='mini'?miniSize():mode==='card'?cardSize():[620,780];
 const position=prefs.positions[mode];const valid=position&&screen.getAllDisplays().some(d=>position.x>=d.workArea.x&&position.y>=d.workArea.y&&position.x+size[0]<=d.workArea.x+d.workArea.width&&position.y+size[1]<=d.workArea.y+d.workArea.height);
 const w=new BrowserWindow({width:size[0],height:size[1],...(valid?{x:position.x,y:position.y}:{}),minWidth:mode==='mini'?310:390,minHeight:mode==='mini'?42:280,frame:mode==='manager',transparent:mode!=='manager',alwaysOnTop:mode==='mini',resizable:mode!=='mini',minimizable:mode!=='mini',skipTaskbar:mode==='mini',focusable:mode!=='mini',show:false,backgroundColor:mode==='manager'?'#06070b':'#00000000',icon:path.join(__dirname,'quota-icon.png'),title:mode==='manager'?'AI 额度监控':mode==='card'?'AI 额度卡片':'AI 迷你额度',webPreferences:{preload:path.join(__dirname,'bridge.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false}});
 w.setMenu(null);if(smoke)w.webContents.on('console-message',(_,level,message)=>console.log('RENDER',mode,message));w.webContents.setWindowOpenHandler(()=>({action:'deny'}));w.webContents.on('will-navigate',e=>e.preventDefault());
 const icon = nativeImage.createFromBuffer(fs.readFileSync(path.join(__dirname,'quota-icon.png')));
 w.setIcon(icon);
 if(process.platform==='win32' && mode!=='mini') w.setAppDetails({
  appId:'MSN.AIQuotaMonitor.Panel',
  appIconPath:process.execPath,
  relaunchCommand:'"' + process.execPath + '"',
  relaunchDisplayName:'AI 额度监控'
 });

 const load=()=>w.loadFile(path.join(__dirname,'view.html'),{query:{mode}}).catch(e=>logFailure('load-'+mode,e));
 let recoveries=0;
 w.webContents.on('render-process-gone',(_,details)=>{logFailure('renderer-'+mode,details.reason);if(!quitting&&recoveries++<3)setTimeout(()=>{if(!w.isDestroyed())load();},750);});
 w.webContents.on('did-fail-load',(_,code,description,url,isMainFrame)=>{if(!isMainFrame||code===-3)return;logFailure('load-'+mode,description);if(recoveries++<3)setTimeout(()=>{if(!w.isDestroyed())load();},1000);else dialog.showErrorBox('额度界面加载失败','请从托盘重新打开面板。日志：'+path.join(root,'runtime.log'));});
 w.webContents.on('did-finish-load',()=>{if(hub)publish();});
 load();windows.set(mode,w);wantedWindows.set(mode,false);
 w.on('show',()=>pinWindow(w,mode));w.on('restore',()=>pinWindow(w,mode));w.on('focus',()=>pinWindow(w,mode));
 w.on('minimize',()=>{if(mode==='mini'&&wantedWindows.get(mode))setTimeout(maintainTopmost,120);});
 if(mode==='mini'&&process.platform==='win32')for(const message of [0x0018,0x0005])w.hookWindowMessage(message,()=>{if(wantedWindows.get(mode))setTimeout(maintainTopmost,180);});
 w.on('close',e=>{if(!quitting&&!smoke){e.preventDefault();hideWindow(w,mode);}});
 w.on('moved',()=>{if(!smoke){const [x,y]=w.getPosition();prefs.positions[mode]={x,y};savePrefs();}});
 if(!smoke&&(!background||mode==='mini')){wantedWindows.set(mode,true);if(mode==='mini')w.showInactive();else w.show();}return w;
}
function parent(){return windows.get('manager');}
async function action(fn){try{await fn();}catch(e){hub.note=explain(e);}return publish();}
async function refresh(force=false){publish();if(hub.busy)return;return action(()=>hub.refresh(force));}
function ensureIdle(){if(hub.busy||enrollment.busy)throw Error('BUSY');}
function cliPath(){return findOfficialCli(path.join(os.homedir(),'AppData/Local/OpenAI/Codex/bin'));}
app.on('second-instance',()=>makeWindow('manager'));
app.whenReady().then(async()=>{
 app.setAppUserModelId('MSN.AIQuotaMonitor');Menu.setApplicationMenu(null);secureDirectory(root);if(!safeStorage.isEncryptionAvailable())throw Error('ENCRYPTION_UNAVAILABLE');
 if(fs.existsSync(prefPath))try{prefs={...prefs,...JSON.parse(fs.readFileSync(prefPath,'utf8'))};}catch{}
 for(const schedule of Object.values(prefs.warmupSchedules||{}))if(schedule.lastStatus==='running'){schedule.lastStatus='error';schedule.lastText='上次自动预热中断，未重复执行';savePrefs();}
 const codec={seal:s=>safeStorage.encryptString(s).toString('base64'),open:s=>safeStorage.decryptString(Buffer.from(s,'base64'))};
 let adapter,usage,resets;
 if(smoke){let live={accountId:'synthetic-one',accessToken:'fake-a',refreshToken:'fake-r'};adapter={read:()=>structuredClone(live),write:a=>live=structuredClone(a),isRunning:()=>false};usage={read:async a=>({five:a.accountId==='synthetic-one'?null:{remaining:46,resetAt:Date.now()+3600000},week:{remaining:a.accountId==='synthetic-one'?88:64,resetAt:Date.now()+604800000},planType:'plus',checkedAt:Date.now()})};resets={read:async()=>({count:3,items:[1,2,3].map(i=>({expiresAt:Date.now()+i*86400000,supported:true})),checkedAt:Date.now()})};}
 else {adapter=new FileAuthAdapter(process.env.CODEX_HOME||path.join(os.homedir(),'.codex'),{allowWrite:true});usage=new UsageReader((u,o)=>net.fetch(u,o));resets=new ResetReader((u,o)=>net.fetch(u,o));}
 const vault=new Vault(path.join(root,'vault'),codec,adapter);
 if(smoke){await vault.add('Account-01',adapter.read());await vault.add('Account-02',{accountId:'synthetic-two',accessToken:'fake-b',refreshToken:'fake-r2'});}
 hub=new Hub(vault,adapter,usage,resets);enrollment=new Enrollment({root,executable:smoke?'synthetic':cliPath(),vault});
 try{resetReminderService=new QuotaResetReminders({file:path.join(root,'quota-reset-notifications.json'),send:smoke?async()=>({accepted:true}):enqueueAssistant});resetReminderTimer=setInterval(checkQuotaResetReminders,15000);}catch(e){logFailure('quota-reset-init',e);}
 identityTimer=setInterval(()=>{try{if(hub.identity()!==publishedIdentity)publish();}catch(e){logFailure('identity-sync',e);}},1000);
 ipcMain.handle('subscription',(_,key,value)=>action(()=>{ensureIdle();hub.vault.reload();const profile=hub.vault.data.profiles[key];if(!profile)throw Error('UNKNOWN_LIVE');const valid=validateDate(value);prefs.subscriptions??={};if(valid)prefs.subscriptions[profile.auth.accountId]=valid;else delete prefs.subscriptions[profile.auth.accountId];savePrefs();checkReminders();hub.note=valid?'订阅到期时间已保存（本地手动记录）。':'已恢复显示登录记录中的订阅日期。';}));
 require('./ag-main.cjs')(ipcMain,app,dialog,BrowserWindow);
 ipcMain.handle('state',()=>state());ipcMain.handle('refresh',()=>refresh(true));
 ipcMain.handle('window',(_,mode)=>{if(['manager','card','mini'].includes(mode))makeWindow(mode);});
 ipcMain.handle('hide',e=>{const w=BrowserWindow.fromWebContents(e.sender);if(w)for(const [mode,item] of windows)if(item===w)hideWindow(w,mode);});
 ipcMain.handle('window-pin',(e,toggle)=>{const w=BrowserWindow.fromWebContents(e.sender);if(!w||w.isDestroyed())return false;if(toggle)w.setAlwaysOnTop(!w.isAlwaysOnTop());return w.isAlwaysOnTop();});
 ipcMain.handle('window-control',(e,action)=>{const w=BrowserWindow.fromWebContents(e.sender);if(!w)return;if(action==='minimize')w.minimize();if(action==='close')for(const [mode,item] of windows)if(item===w)hideWindow(w,mode);if(action==='maximize'){if(w.isMaximized())w.unmaximize();else w.maximize();}});
 const dragState=new Map();
 ipcMain.handle('window-drag-start',e=>{const w=BrowserWindow.fromWebContents(e.sender);if(!w)return null;const bounds=w.getBounds();const cursor=screen.getCursorScreenPoint();dragState.set(w.id,{bounds,cursor});return bounds;});
 ipcMain.handle('window-drag-move',(e,dx,dy)=>{const w=BrowserWindow.fromWebContents(e.sender);if(!w)return null;const st=dragState.get(w.id);if(!st)return null;let nx,ny;if(Number.isFinite(dx)&&Number.isFinite(dy)){nx=Math.round(st.bounds.x+dx);ny=Math.round(st.bounds.y+dy);}else{const cur=screen.getCursorScreenPoint();nx=Math.round(st.bounds.x+(cur.x-st.cursor.x));ny=Math.round(st.bounds.y+(cur.y-st.cursor.y));}w.setBounds({x:nx,y:ny,width:st.bounds.width,height:st.bounds.height});return {x:nx,y:ny};});
 ipcMain.handle('window-drag-end',e=>{const w=BrowserWindow.fromWebContents(e.sender);if(!w)return null;dragState.delete(w.id);const [x,y]=w.getPosition();for(const [m,item] of windows)if(item===w&&!smoke){prefs.positions[m]={x,y};savePrefs();}return {x,y};});
 ipcMain.handle('theme',()=>{prefs.theme=prefs.theme==='dark'?'light':'dark';savePrefs();return publish();});
 ipcMain.handle('codex-only',()=>{prefs.codexOnly=!prefs.codexOnly;savePrefs();applyLayoutSizes();updateTrayMenu();hub.note=prefs.codexOnly?'已切换为单 Codex 模式，不再显示 Gemini 行。':'已切换为双平台模式（Codex + Gemini）。';return publish();});
 ipcMain.handle('expiry-reminders',()=>{prefs.expiryReminders=prefs.expiryReminders===false;savePrefs();checkReminders();hub.note=prefs.expiryReminders?'到期提醒已开启：前 3 天、前 1 天、到期时分别提醒。':'到期提醒已关闭。';return publish();});
 ipcMain.handle('test-reminder',()=>{const supported=showNotification({title:'Codex 到期提醒测试',body:'提醒功能已连接。已确认的订阅将在前 3 天、前 1 天和到期时提醒。'});hub.note=supported?'测试提醒弹窗已打开。':'此环境不支持系统通知。';return publish();});
 ipcMain.handle('autostart',()=>{
  const enabled=!autoStartEnabled();
  setAutoStart(enabled);
  if(autoStartEnabled()!==enabled)throw Error('AUTOSTART_FAILED');
  hub.note=enabled?'已开启开机自启；登录 Windows 后显示迷你额度块。':'已关闭开机自启。';
  return publish();
 });
 ipcMain.handle('quit',()=>{if(hub.busy){hub.note='正在处理账号，请等待操作完成后退出。';return publish();}quitting=true;app.quit();});
 const warmer=smoke?{start:async()=>({at:Date.now()})}:new Warmup({root,executable:cliPath(),vault,proxyUrl:async()=>proxyFromPac(await session.defaultSession.resolveProxy('https://chatgpt.com'))});
 if(!smoke)warmer.verify=async key=>{const results=await recoverInterruptedWarmups(vault,usage,root,{isRunning:()=>warmupRunning(root)});return results.find(r=>r.key===key);};
 ipcMain.handle('warmup',(_,keys)=>action(async()=>{ensureIdle();await hub.warmupBatch(keys,warmer,publish);}));
 ipcMain.handle('warmup-schedule',(_,key,value)=>action(()=>{ensureIdle();hub.vault.reload();const profile=hub.vault.data.profiles[key];if(!profile)throw Error('UNKNOWN_LIVE');saveSchedule(prefs,profile.auth.accountId,value);savePrefs();hub.note=value.enabled?(prefs.warmupSchedules[profile.auth.accountId].mode==='reset'?'自动预热已保存：5 小时额度重置后':'自动预热已保存：每天 '+value.time)+'，面板运行期间生效。':'此账号的自动预热已关闭。';}));
 const scheduler=new WarmupScheduler({prefs,accounts:()=>hub.snapshot().accounts.map(p=>({...p,identity:vault.data.profiles[p.key].auth.accountId,lastWarmupAttempt:vault.data.profiles[p.key].lastWarmupAttempt})),busy:()=>hub.busy||enrollment.busy,save:savePrefs,publish,run:async (key,allowActive=false)=>{await hub.warmupBatch([key],allowActive?{start:k=>warmer.start(k,true)}:warmer,publish);return hub.warmResults.get(key);}});
 ipcMain.handle('save',()=>action(()=>hub.save()));
 ipcMain.handle('verify-account',(_,key)=>action(async()=>{ensureIdle();await hub.operation(async()=>{const recovered=await recoverInterruptedWarmups(vault,usage,root,{isRunning:()=>warmupRunning(root)});for(const row of recovered)if(row.ok)hub.operationErrors.delete(row.key);hub.note=recovered.some(r=>r.key===key&&r.ok)?'账号已通过官方额度查询核对，可以正常切换。':'账号核对尚未通过，请查看账号旁的状态说明。';});await hub.refresh(true);}));
 ipcMain.handle('switch',(_,name)=>action(async()=>{try{
  ensureIdle();hub.operationErrors.delete(name);
  await hub.operation(async()=>{
   vault.reload();if(!Object.hasOwn(vault.data.profiles,name))throw Error('UNKNOWN_LIVE');vault.profile(name);
   if(adapter.read().accountId===vault.data.profiles[name].auth.accountId){await vault.syncCurrent();hub.note='已经是'+name.replace(/^Account-0?/,'账号 ')+'，已同步显示，无需重启。';publish();return;}
   publish();
   const r=smoke?{response:1}:await dialog.showMessageBox(parent(),{type:'warning',buttons:['取消','重启并切换'],defaultId:0,cancelId:0,message:`需要重启 Codex，切换到${name.replace(/^Account-0?/,'账号 ')}？`,detail:'确认后将关闭 Codex 及其终端、切换并核对登录凭据，再自动打开 Codex。正常退出后仍残留的 Codex 进程会被强制结束，请确保工作已保存。额度面板将继续运行。'});
   if(r.response!==1)return;
   hub.note='正在关闭 Codex，稍后核对并切换账号…';publish();
   const lifecycle=smoke?{close:async()=>{},open:async()=>{}}:new CodexLifecycle();
   const result=await restartSwitch({key:name,vault,lifecycle,notify:()=>{hub.note='登录凭据切换并核对成功，正在重新打开 Codex…';publish();}});
   hub.note=result.reopened?'切换成功，已重新打开 Codex。':'登录凭据已切换并核对成功；Codex 未能自动打开，请从桌面手动打开。';
  });
 }catch(e){logFailure('switch-'+name,{message:[e.message,e.cause?.message,e.stderr].filter(Boolean).join(' ').slice(0,800)});hub.operationErrors.set(name,explain(e));throw e;}}));
 ipcMain.handle('recover',()=>action(()=>hub.recover()));
 ipcMain.handle('remove',(_,name)=>action(async()=>{ensureIdle();const r=await dialog.showMessageBox(parent(),{type:'question',buttons:['取消','移出列表'],defaultId:0,cancelId:0,message:'将此账号移出列表？',detail:'不允许移除当前账号。凭据保留在本地加密归档中，不执行注销。'});if(r.response===1)await hub.remove(name);}));
 ipcMain.handle('enroll',()=>action(async()=>{ensureIdle();if(!vault.view().profiles.length)throw Error('UNKNOWN_LIVE');const r=await dialog.showMessageBox(parent(),{type:'warning',buttons:['取消','打开官方登录'],defaultId:0,cancelId:0,message:'添加另一个属于你的账号',detail:'请选择不同于已有账号的账号，并在官方页面完成双重验证。不要重复授权相同账号。账号将保存在独立目录，成功后加密保存；不会切换当前 Codex。'});if(r.response!==1)return;await hub.operation(async()=>{publish();await enrollment.start(hub.nextName());});hub.note='新账号已加密保存，当前登录未切换。';}));
 makeWindow('manager');makeWindow('card');makeWindow('mini');
 topTimer=setInterval(maintainTopmost,750);
 if(!smoke){tray=new Tray(trayImage());nativeTheme.on('updated',()=>tray?.setImage(trayImage()));updateTrayMenu();tray.on('double-click',()=>makeWindow('manager'));}
 if(process.argv.includes('--migrate-autostart'))app.setLoginItemSettings({openAtLogin:true,path:process.execPath,args:['--background']});
 if(verifyUI){const w=windows.get('manager');if(w.webContents.isLoading())await new Promise((resolve,reject)=>{w.webContents.once('did-finish-load',resolve);w.webContents.once('did-fail-load',(_,code,description)=>reject(Error(`LOAD_FAILED_${code}_${description}`)))});const proof=await w.webContents.executeJavaScript("window.ready.then(()=>({mode:document.body.classList.contains('manager'),text:document.body.innerText.length,accounts:document.querySelectorAll('.account').length,subscriptionRows:document.querySelectorAll('.subscription').length,reminderControl:[...document.querySelectorAll('button')].some(b=>b.textContent.startsWith('到期提醒：')),subscriptionText:[...document.querySelectorAll('.subscription-date,.subscription-source')].map(n=>n.textContent)}))");if(!proof.mode||proof.text<20||proof.accounts<1||proof.subscriptionRows!==proof.accounts||!proof.reminderControl)throw Error('PRODUCTION_UI_EMPTY');fs.writeFileSync(path.join(root,'subscription-ui-verification.png'),(await w.webContents.capturePage()).toPNG());console.log('PRODUCTION_UI_OK '+JSON.stringify({...proof,credentialMutation:false}));quitting=true;app.quit();return;}
 if(process.argv.includes('--verify-notification')){
  showNotification({title:'Codex 到期提醒测试',body:'到期提醒已接入。请设置确认后的到期日期；面板运行期间会在前 3 天、前 1 天和到期时弹窗。'});
  await new Promise(r=>setTimeout(r,1200));const w=[...activeNotifications][0];const proof={popupVisible:!!w?.isVisible(),body:w?await w.webContents.executeJavaScript('document.body.innerText'):null};if(w)fs.writeFileSync(path.join(root,'reminder-popup-verification.png'),(await w.webContents.capturePage()).toPNG());
  fs.writeFileSync(path.join(root,'reminder-notification-proof.json'),JSON.stringify(proof));console.log('NOTIFICATION_CHECK '+JSON.stringify(proof));if(w)w.close();quitting=true;app.quit();return;
 }
 if(!smoke){try{const recovered=await recoverInterruptedWarmups(vault,usage,root,{isRunning:()=>warmupRunning(root)});if(recovered.some(r=>r.ok))hub.note='已核对并恢复上次中断的账号状态。';for(const row of recovered)if(!row.ok)logFailure('account-recovery',row.error);}catch(e){logFailure('startup-recovery',e);hub.note=explain(e);}}
 if(process.argv.includes('--verify-warmup')){
  const authFile=adapter.file;const hash=()=>require('node:crypto').createHash('sha256').update(fs.readFileSync(authFile)).digest('hex');const beforeHash=hash();
  await refresh();const target=state().accounts.find(p=>!p.active&&p.status==='ready');if(!target)throw Error('NO_INACTIVE_ACCOUNT');const before=target.usage;
  const wait=Math.max(0,(vault.data.profiles[target.key].lastWarmupAttempt||0)+300000-Date.now());if(wait){hub.note='账号凭据正常，等待预热间隔后执行本次验证。';publish();console.log('WARMUP_WAIT_MS '+wait);await new Promise(r=>setTimeout(r,wait+100));}
  await hub.warmupBatch([target.key],warmer,publish);const after=state().accounts.find(p=>p.key===target.key);
  const proof={at:new Date().toISOString(),account:target.name,before,after:after.usage,result:after.warmup,diagnostic:warmer.lastFailure,liveAuthUnchanged:beforeHash===hash()};fs.writeFileSync(path.join(root,'warmup-live-verification.json'),JSON.stringify(proof,null,2));console.log('WARMUP_LIVE '+JSON.stringify(proof));quitting=true;app.exit(proof.liveAuthUnchanged&&after.warmup.status==='success'?0:1);return;
 }
 await refresh();
 await checkQuotaResetReminders();
 if(smoke){await require('./smoke.cjs').verify({windows,hub,root,app,publish,adapter});quitting=true;app.quit();return;}
 if(process.argv.includes('--verify-live')){
  const evidence=path.resolve(__dirname,'../../outputs/codex-live-verification.json');
  const safe={at:new Date().toISOString(),accounts:state().accounts.map(p=>({name:p.name,active:p.active,usage:p.usage,resets:p.resets,error:p.error,paused:p.paused})),authMutation:false};
  console.log('LIVE_CHECK '+JSON.stringify(safe));
 }
 if(process.argv.includes('--verify-stability')){
  const manager=windows.get('manager'),mini=windows.get('mini');
  for(const w of [manager,mini]){if(w.webContents.isLoading())await new Promise(r=>w.webContents.once('did-finish-load',r));await w.webContents.executeJavaScript('window.ready');}
  await manager.webContents.executeJavaScript('window.quota.state().then(render)');
  const ui=await manager.webContents.executeJavaScript("({accounts:document.querySelectorAll('.account').length,schedulesInsideCards:document.querySelectorAll('.account .warmup-schedule').length,schedulesInFooter:document.querySelectorAll('footer .warmup-schedule').length,hiddenControls:![...document.querySelectorAll('footer button')].some(b=>/全选可预热|预热已选|置顶卡片/.test(b.textContent)),inlineErrors:[...document.querySelectorAll('.account .error')].map(n=>n.textContent),noOverflow:document.documentElement.scrollWidth<=innerWidth})");
  makeWindow('mini');mini.minimize();await new Promise(r=>setTimeout(r,350));maintainTopmost();
  const restoreAfterMinimize=mini.isVisible()&&!mini.isMinimized();
  mini.hide();maintainTopmost();const restoreAfterExternalHide=mini.isVisible();
  hideWindow(mini,'mini');maintainTopmost();const explicitHideRespected=!mini.isVisible();makeWindow('mini');
  const proof={at:new Date().toISOString(),version:'11.0.0',ui,restoreAfterMinimize,restoreAfterExternalHide,explicitHideRespected,focusable:mini.isFocusable(),minimizable:mini.isMinimizable(),accounts:state().accounts.map(p=>({name:p.name,status:p.status,active:p.active,usage:p.usage,error:p.error,paused:p.paused})),windowsShowDesktopActualKeyNotTested:true};
  fs.writeFileSync(path.join(root,'v11-stability-proof.json'),JSON.stringify(proof,null,2));
  fs.writeFileSync(path.join(root,'v11-manager.png'),(await manager.webContents.capturePage()).toPNG());
  fs.writeFileSync(path.join(root,'v11-mini.png'),(await mini.webContents.capturePage()).toPNG());
  console.log('STABILITY_CHECK '+JSON.stringify(proof));
 }
 const tick=async()=>{checkReminders();try{await scheduler.tick();await refresh(false);}catch(e){logFailure('scheduled-refresh',e);}};
 await tick();timer=setInterval(tick,30000);const resetTimer=setInterval(()=>{if(Object.values(prefs.warmupSchedules||{}).some(s=>s.enabled&&s.mode==="reset"))scheduler.tick().catch(e=>logFailure("reset-warmup",e));},1000);app.once("before-quit",()=>clearInterval(resetTimer));
}).catch(e=>{if(smoke||verifyUI){console.error('APP_VERIFY_FAILED',e.stack);app.exit(1);return;}dialog.showErrorBox('启动未完成','无法确认安全存储或本机 Codex 路径。没有更改当前登录。');quitting=true;app.quit();});
app.on('before-quit',()=>{clearInterval(timer);clearInterval(topTimer);clearInterval(identityTimer);clearInterval(resetReminderTimer)});
app.on('window-all-closed',()=>{});
process.on('unhandledRejection',error=>logFailure('unhandled-rejection',error));
