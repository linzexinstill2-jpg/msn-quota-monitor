'use strict';
const crypto = require('node:crypto');
const messages = {
 WARMUP_ACTIVE:'当前账号正在使用，无需预热。',
 WARMUP_COOLDOWN:'此账号刚刚预热过，请间隔 5 分钟再试。',
 WARMUP_TIMEOUT:'预热超时，已停止请求；凭据待核对，请勿连续重试。',
 WARMUP_RATE_LIMITED:'此账号额度或请求受限，未重试，不会提前重置额度。',
 WARMUP_AUTH_REQUIRED:'预热认证失败，需要重新核对官方登录。',
 WARMUP_IDENTITY_UNCERTAIN:'临时凭据身份未通过核对，已停止使用。',
 WARMUP_FAILED:'预热请求未完成，已保留本地凭据。',
 WARMUP_NO_REPLY:'未收到预期回复，不能确认预热成功。',
 CLIENT_RUNNING:'请保存工作并完全关闭 Codex / ChatGPT 及 Codex 终端后再切换。不会强制关闭。',
 CLIENT_EXIT_TIMEOUT:'Codex 后台未能完全退出，未切换账号。请退出残留后台后再试，详情已记录。',
 PROCESS_CHECK_FAILED:'无法检查后台进程，已停止切换。',
 UNSUPPORTED_CLIENT:'检测到无法确认归属的 Codex / ChatGPT 进程，未关闭它；请手动退出后再切换。',
 CODEX_LAUNCH_FAILED:'无法定位 Codex 启动入口，未执行重启切换。',
 OFFICIAL_AUTH_REQUIRED:'需要官方客户端更新凭据；本账号查询已暂停，不会反复登录。',
 RATE_LIMITED:'接口限流，已延后查询；以下可能是上次数据。',
 QUERY_COOLDOWN:'查询冷却中，以下为上次数据。',
 RECOVERY_REQUIRED:'上次操作未完成，请关闭 Codex 后点击核对恢复。',
 UNKNOWN_LIVE:'当前账号尚未保存，请先保存当前账号。',
 ACTIVE_PROFILE:'不能移除当前账号，请先切换到其他账号。',
 DUPLICATE_IDENTITY:'该账号已经保存，未覆盖。请不要重复授权相同账号。',
 DUPLICATE_LABEL:'账号名称已经存在。',
 NON_FILE_AUTH_STORE:'当前采用系统凭据存储，不允许直接切换文件。',
 LIVE_CHANGED:'检测到凭据或进程变化，已停止操作。',
 REAUTH_REQUIRED:'凭据状态不确定，已停止自动使用，需要人工核对。',
 AUTH_PERMISSIONS_FAILED:'无法保留登录文件权限，已停止切换，当前登录未改动。',
 LIVE_VERIFY_FAILED:'切换结果尚未通过核对，请使用“核对恢复”，不要反复切换。',
 BUSY:'正在执行查询或账号操作，请稍后。',
 MANAGED_AUTH_REQUIRES_REVIEW:'检测到账号管理限制，暂不允许切换。'
};
const explain = error => messages[error.message] || '操作未完成，已保留账号；请停止重复尝试并反馈。';
class Hub {
 constructor(vault,adapter,usage,resets){Object.assign(this,{vault,adapter,usage,resets});this.data=new Map();this.warmResults=new Map();this.suspended=new Map();this.operationErrors=new Map();this.busy=false;this.note='当前账号约每 30 秒自动同步，支持 Codex 与 Antigravity 额度查看。';}
 identity(){try{return this.adapter.read().accountId;}catch{return null;}}
 snapshot(){
  this.vault.reload();const id=this.identity();
  if(id!==this.observedIdentity){
   const current=Object.entries(this.vault.data.profiles).find(([,p])=>p.auth.accountId===id);
   if(current){const stale=[messages.CLIENT_RUNNING,messages.LIVE_CHANGED,messages.UNKNOWN_LIVE];for(const [key,error] of this.operationErrors)if(stale.includes(error))this.operationErrors.delete(key);if(stale.includes(this.note))this.note='已识别当前登录：'+current[0].replace(/^Account-0?/,'账号 ')+'。';}
   this.observedIdentity=id;
  }
  const accounts=Object.entries(this.vault.data.profiles).map(([key,p])=>{const saved=this.data.get(p.auth.accountId)||{};const blocked=p.status&&p.status!=='ready';return {key,name:key.replace(/^Account-0?/,'账号 '),active:p.auth.accountId===id,status:p.status,warmup:this.warmResults.get(key)||(p.lastWarmup?{status:'success',at:p.lastWarmup,text:'上次预热成功'}:null),...saved,error:this.operationErrors.get(key)||saved.error||(blocked?'上次预热或凭据操作未完成，请点击“核对账号”；不会自动重新登录。':null),paused:blocked||saved.paused};});
  return {accounts,active:accounts.find(p=>p.active)?.key??null,busy:this.busy,note:this.note,recoveryRequired:this.vault.view().recoveryRequired,theme:this.theme||'dark'};
 }
 async operation(fn){if(this.busy)throw Error('BUSY');this.busy=true;try{return await fn();}finally{this.busy=false;}}
 async refresh(force=false){return this.operation(async()=>{
  this.vault.reload();
  const live=this.adapter.read();
  const known=Object.values(this.vault.data.profiles).some(p=>p.auth.accountId===live.accountId);
  if(known&&!this.vault.view().recoveryRequired)await this.vault.syncCurrent();
  for(const p of Object.values(this.vault.data.profiles)){
   if(p.status&&p.status!=='ready')continue;
   const auth=p.auth.accountId===live.accountId?live:p.auth;
   const fp=crypto.createHash('sha256').update(auth.accessToken).digest('hex');
   if(this.suspended.get(auth.accountId)===fp)continue;
   const previous=this.data.get(auth.accountId)||{},active=auth.accountId===live.accountId;
   let usage=previous.usage,resets=previous.resets,error=null;
   const usageDue=active||!usage?.checkedAt||Date.now()-usage.checkedAt>=300000;
   if(usageDue)try{usage=await this.usage.read(auth,force&&active);}catch(e){error=explain(e);if(e.message==='OFFICIAL_AUTH_REQUIRED')this.suspended.set(auth.accountId,fp);}
   if(!this.suspended.has(auth.accountId)||this.suspended.get(auth.accountId)!==fp){
    this.suspended.delete(auth.accountId);
    try{resets=await this.resets.read(auth);}catch(e){error=explain(e);if(e.message==='OFFICIAL_AUTH_REQUIRED')this.suspended.set(auth.accountId,fp);}
   }
   this.data.set(auth.accountId,{usage,resets,error,paused:this.suspended.get(auth.accountId)===fp});
  }
  return this.snapshot();
 });}
 async warmupBatch(keys,service,notify=()=>{}){return this.operation(async()=>{
  if(!Array.isArray(keys)||keys.length<1||keys.length>100||keys.some(k=>typeof k!=='string')||new Set(keys).size!==keys.length)throw Error('INVALID_LABEL');
  this.vault.reload();for(const key of keys)if(!Object.hasOwn(this.vault.data.profiles,key))throw Error('UNKNOWN_LIVE');
  let done=0,failed=0;
  for(const key of keys){
   this.warmResults.set(key,{status:'running',text:'正在预热…'});this.note='批量预热 '+(done+failed+1)+' / '+keys.length;notify();
   try{
    const result=await service.start(key);this.vault.reload();const auth=this.vault.data.profiles[key].auth;
    this.suspended.delete(auth.accountId);
    let previous=this.data.get(auth.accountId)||{},queryError=null;
    try{previous={...previous,usage:await this.usage.read(auth,{force:true}),resets:await this.resets.read(auth,{force:true}),error:null,paused:false};}catch(e){queryError=explain(e);previous={...previous,error:queryError};}
    this.data.set(auth.accountId,previous);this.warmResults.set(key,{status:'success',at:result.at,text:queryError?'预热成功，额度查询未完成':'预热成功 · 额度已查询'});done++;
   }catch(e){let text=explain(e);if(service.verify)try{const checked=await service.verify(key);if(checked?.ok){const p=this.vault.data.profiles[key];this.data.set(p.auth.accountId,{...(this.data.get(p.auth.accountId)||{}),usage:checked.usage,error:null,paused:false});this.operationErrors.delete(key);text='预热未确认；凭据已核对正常，可以切换。';}}catch{}this.warmResults.set(key,{status:'error',text});failed++;}
   notify();
  }
  this.note='预热结束：成功 '+done+'，未完成 '+failed+'。不会提前重置额度。';return this.snapshot();
 });}
 async switchTo(key){return this.operation(async()=>{await this.vault.switchTo(key);this.note='凭据已切换，请打开 Codex 并确认官方账号身份。无需另行登录悬浮窗口。';return this.snapshot();});}
 async recover(){return this.operation(async()=>{await this.vault.recoverSwitch();this.note='已按当前实际凭据核对恢复，没有回写旧凭据。';return this.snapshot();});}
 async save(){return this.operation(async()=>{this.vault.reload();const auth=this.adapter.read();if(Object.values(this.vault.data.profiles).some(p=>p.auth.accountId===auth.accountId))await this.vault.syncCurrent();else await this.vault.add(this.nextName(),auth);this.note='当前账号已加密保存并同步，当前登录未更改。';return this.snapshot();});}
 nextName(){let i=1;while(Object.hasOwn(this.vault.data.profiles,`Account-${String(i).padStart(2,'0')}`))i++;return `Account-${String(i).padStart(2,'0')}`;}
 async remove(key){return this.operation(async()=>{await this.vault.remove(key);this.note='账号已移出列表，凭据保留在本地加密归档中。';return this.snapshot();});}
}
module.exports={Hub,explain};
