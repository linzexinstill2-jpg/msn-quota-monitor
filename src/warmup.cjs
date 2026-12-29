'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {spawn,execFile}=require('node:child_process');
const {parseAuth,serializeAuth,secureDirectory}=require('./windows.cjs');
const {applyProxy}=require('./network.cjs');
class Warmup {
 constructor({root,executable,vault,secure=secureDirectory,run,now=Date.now,proxyUrl}){Object.assign(this,{root,executable,vault,secure,now,proxyUrl});this.run=run||this.execute.bind(this);}
 async execute(dir, authHome=dir){const proxyUrl=this.proxyUrl?await this.proxyUrl():null;return new Promise((resolve,reject)=>{
  const diagnostic=(phase,stderr='')=>{const reason=stderr.replace(/Bearer\s+\S+|eyJ[A-Za-z0-9_.-]+/gi,'[redacted]').replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,'[email]').slice(-5000);this.lastFailure={phase,reason};try{fs.writeFileSync(path.join(this.root,'warmup-diagnostic.json'),JSON.stringify({at:new Date().toISOString(),phase,reason},null,2));}catch{}};
  const env=applyProxy({...process.env,CODEX_HOME:authHome,CODEX_SQLITE_HOME:dir},proxyUrl);
  for(const k of Object.keys(env))if((/^CODEX_/i.test(k)&&!['CODEX_HOME','CODEX_SQLITE_HOME'].includes(k))||/^OPENAI_/i.test(k)||k==='ELECTRON_RUN_AS_NODE')delete env[k];
  const args=['--ask-for-approval','never','-c','cli_auth_credentials_store="file"','-c','forced_login_method="chatgpt"','-c','model_reasoning_effort="low"','exec','--ignore-user-config','--ignore-rules','--ephemeral','--skip-git-repo-check','--sandbox','read-only','--cd',path.join(dir,'work'),'--output-last-message',path.join(dir,'reply.txt'),'Reply exactly OK. Do not use tools, read files, or run commands.'];
  const child=spawn(this.executable,args,{cwd:path.join(dir,'work'),env,windowsHide:true,stdio:['ignore','ignore','pipe']});
  let stderr='',timedOut=false,hardTimer;diagnostic('spawned');child.stderr.on('data',b=>{stderr=(stderr+b.toString()).slice(-16000);diagnostic('running',stderr)});
  const timer=setTimeout(()=>{timedOut=true;diagnostic('timeout',stderr);hardTimer=setTimeout(()=>reject(Error('WARMUP_TIMEOUT')),5000);if(process.platform==='win32')execFile('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true},()=>{});else child.kill('SIGKILL');},90000);
  child.once('error',()=>{clearTimeout(timer);reject(Error('WARMUP_START_FAILED'))});
  child.once('close',code=>{clearTimeout(timer);clearTimeout(hardTimer);this.lastFailure=code===0?null:{code,reason:stderr.split(/\r?\n/).filter(l=>/error|invalid|unsupported|failed|model/i.test(l)).join(' ').replace(/Bearer\s+\S+/gi,'Bearer [redacted]').replace(/eyJ[A-Za-z0-9_.-]+/g,'[redacted]').replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,'[email]').slice(-2500)};if(timedOut)return reject(Error('WARMUP_TIMEOUT'));if(code!==0)return reject(Error(/429|usage limit|rate.limit/i.test(stderr)?'WARMUP_RATE_LIMITED':/401|refresh.token|authenticat|log.?in/i.test(stderr)?'WARMUP_AUTH_REQUIRED':'WARMUP_FAILED'));try{if(fs.readFileSync(path.join(dir,'reply.txt'),'utf8').trim()!=='OK')throw Error();resolve();}catch{reject(Error('WARMUP_NO_REPLY'));}});
 });}
 async start(key, allowActive=false){return this.vault.exclusive(async()=>{
  const p=this.vault.profile(key);const active=this.vault.live.read().accountId===p.auth.accountId;if(active&&!allowActive)throw Error('WARMUP_ACTIVE');
  const now=this.now();if(p.lastWarmupAttempt&&now-p.lastWarmupAttempt<300000)throw Error('WARMUP_COOLDOWN');
  const dir=path.join(this.root,'warmup-'+crypto.randomUUID());this.secure(dir);fs.mkdirSync(path.join(dir,'work'));
  if(active){
   p.lastWarmupAttempt=now;this.vault.persist();
   try {
    await this.run(dir,this.vault.live.home);
    const live=this.vault.live.read();
    if(live.accountId!==p.auth.accountId)throw Error('WARMUP_IDENTITY_UNCERTAIN');
    p.auth=live;p.lastWarmup=this.now();this.vault.persist();
    return {at:p.lastWarmup};
   } finally {fs.rmSync(dir,{recursive:true,force:true});}
  }
  const authPath=path.join(dir,'auth.json');fs.writeFileSync(authPath,serializeAuth(p.auth),{flag:'wx',mode:0o600});
  p.lastWarmupAttempt=now;p.lastWarmup=null;p.status='warmup-pending';p.warmupDir=path.basename(dir);this.vault.persist();
  let error;try{await this.run(dir);}catch(e){error=e;}
  let updated;try{updated=parseAuth(fs.readFileSync(authPath,'utf8'));if(updated.accountId!==p.auth.accountId)throw Error();}catch{p.status='warmup-uncertain';this.vault.persist();throw Error('WARMUP_IDENTITY_UNCERTAIN');}
  // Save any official token rotation even if the model request failed. Never write live auth.
  p.auth=updated;p.status=error&&['WARMUP_TIMEOUT','WARMUP_START_FAILED'].includes(error.message)?'warmup-uncertain':'ready';p.lastWarmup=error?null:this.now();this.vault.persist();
  if(error)throw error;
  delete p.warmupDir;this.vault.persist();
  // Exact freshly-generated child directory only; its parent is the configured private root.
  const resolved=path.resolve(dir);if(path.dirname(resolved)!==path.resolve(this.root)||!/^warmup-[0-9a-f-]+$/.test(path.basename(resolved)))throw Error('WARMUP_CLEANUP_FAILED');
  fs.rmSync(resolved,{recursive:true,force:true});return {at:p.lastWarmup};
 });}
}
module.exports={Warmup};
