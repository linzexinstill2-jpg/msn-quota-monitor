'use strict';
const path=require('node:path');const fs=require('node:fs');const crypto=require('node:crypto');const {spawn}=require('node:child_process');const {parseAuth,secureDirectory}=require('./windows.cjs');
// Only invoked by an explicit user action. This never uses the live CODEX_HOME.
class Enrollment{
 constructor({root,executable,vault,spawnProcess=spawn,secure=secureDirectory}){Object.assign(this,{root,executable,vault,spawnProcess,secure});this.busy=false;}
 async start(name){
  if(this.busy)throw Error('LOGIN_BUSY');if(!/^[A-Za-z0-9_-]{1,40}$/.test(name))throw Error('INVALID_LABEL');
  if(this.vault.view().profiles.some(p=>p.name===name))throw Error('DUPLICATE_LABEL');
  this.busy=true;const dir=path.join(this.root,`enroll-${crypto.randomUUID()}`);
  try{
   this.secure(dir);
   // A minimal new home has no projects, history, plugins or shared config.
   await new Promise((resolve,reject)=>{
    const child=this.spawnProcess(this.executable,['-c','cli_auth_credentials_store="file"','login'],{cwd:dir,env:{...process.env,CODEX_HOME:dir},windowsHide:true,stdio:['ignore','ignore','ignore']});
    const timer=setTimeout(()=>{child.kill();reject(Error('LOGIN_TIMEOUT'))},5*60*1000);
    child.once('error',()=>{clearTimeout(timer);reject(Error('LOGIN_START_FAILED'))});
    child.once('exit',code=>{clearTimeout(timer);code===0?resolve():reject(Error('LOGIN_NOT_COMPLETED'))});
   });
   const file=path.join(dir,'auth.json');const auth=parseAuth(fs.readFileSync(file,'utf8'));
   // Duplicate account identity is rejected by the vault, not silently substituted.
   await this.vault.add(name,auth);
   // Only remove the exact staging credential after durable encrypted saving succeeds.
   fs.unlinkSync(file);
   return this.vault.view();
  }finally{this.busy=false;}
 }
}
module.exports={Enrollment};
