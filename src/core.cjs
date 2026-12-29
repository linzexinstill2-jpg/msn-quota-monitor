'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const copy=x=>structuredClone(x);
const {acquireLock}=require('./locks.cjs');
function validate(a){if(!a||typeof a.accountId!=='string'||!a.accountId||typeof a.accessToken!=='string'||!a.accessToken||typeof a.refreshToken!=='string'||!a.refreshToken)throw Error('INVALID_AUTH');}
class Vault{
 constructor(root,codec,live){
  this.root=root;this.codec=codec;this.live=live;fs.mkdirSync(root,{recursive:true});
  this.file=path.join(root,'vault.enc');this.lock=path.join(root,'vault.lock');
  this.data={version:1,active:null,profiles:{},journal:null};this.reload();
 }
 reload(){if(fs.existsSync(this.file)){this.data=JSON.parse(this.codec.open(fs.readFileSync(this.file,'utf8')));if(this.data.version!==1)throw Error('VAULT_VERSION');}}
 persist(){
  const tmp=path.join(this.root,`.vault-${crypto.randomUUID()}.tmp`);
  const encrypted=this.codec.seal(JSON.stringify(this.data));
  let fd;
  try{fd=fs.openSync(tmp,'wx',0o600);fs.writeFileSync(fd,encrypted);fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;fs.renameSync(tmp,this.file);}
  finally{if(fd!==undefined)fs.closeSync(fd);if(fs.existsSync(tmp))fs.unlinkSync(tmp);}
 }
 async exclusive(action,allowRecovery=false){
  const release=acquireLock(this.lock);
  try{this.reload();if(this.data.journal&&!allowRecovery)throw Error('RECOVERY_REQUIRED');return await action();}
  catch(e){this.reload();throw e;}
  finally{release();}
 }
 profile(name){const p=this.data.profiles[name];if(!p)throw Error('PROFILE_NOT_FOUND');if(p.status!=='ready')throw Error('REAUTH_REQUIRED');return p;}
 async recoverSwitch(){return this.exclusive(()=>{
  if(this.live.isRunning())throw Error('CLIENT_RUNNING');
  if(!this.data.journal)return this.view();
  // Recovery adopts the actual live account, never blindly restores an older credential.
  if(this.data.journal.kind!=='switch')throw Error('MANUAL_REFRESH_RECOVERY_REQUIRED');
  const a=this.live.read();if(!a)throw Error('LIVE_AUTH_MISSING');
  this.syncLive();this.data.journal=null;this.persist();return this.view();
 },true);}
 syncLive(){
  const a=this.live.read();if(!a)return;validate(a);
  const match=Object.entries(this.data.profiles).find(([,p])=>p.auth.accountId===a.accountId);
  if(!match)throw Error('UNKNOWN_LIVE');
  const [name,p]=match;if(p.status!=='ready')throw Error('REAUTH_REQUIRED');
  if(JSON.stringify(p.auth)===JSON.stringify(a)&&this.data.active===name)return;
  p.auth=copy(a);this.data.active=name;this.persist();
 }
 async add(name,a){return this.exclusive(()=>{
  if(!/^[A-Za-z0-9_-]{1,40}$/.test(name)||['__proto__','constructor','prototype'].includes(name))throw Error('INVALID_LABEL');validate(a);
  if(Object.hasOwn(this.data.profiles,name))throw Error('DUPLICATE_LABEL');
  if(Object.values(this.data.profiles).some(p=>p.auth.accountId===a.accountId))throw Error('DUPLICATE_IDENTITY');
  this.data.profiles[name]={auth:copy(a),status:'ready',usage:null};this.persist();return this.view();
 });}
 async syncCurrent(){return this.exclusive(()=>{this.syncLive();return this.view()});}
 async remove(name){return this.exclusive(()=>{if(this.live.isRunning())throw Error('CLIENT_RUNNING');this.syncLive();if(name===this.data.active)throw Error('ACTIVE_PROFILE');this.profile(name);this.data.archived??={};this.data.archived[`${name}-${Date.now()}`]=this.data.profiles[name];delete this.data.profiles[name];this.persist();return this.view()});}
 async switchTo(name){return this.exclusive(()=>{
  if(this.live.isRunning())throw Error('CLIENT_RUNNING');this.profile(name);this.syncLive();
  // Resolve target AFTER syncing live. Switching to self must not restore stale auth.
  const target=copy(this.profile(name).auth);
  this.data.journal={kind:'switch',target:name};this.persist();
  this.live.write(target);
  if(JSON.stringify(this.live.read())!==JSON.stringify(target))throw Error('LIVE_VERIFY_FAILED');
  this.data.active=name;this.data.journal=null;this.persist();return this.view();
 });}
 async refreshAndQuery(name,refresh,query){return this.exclusive(async()=>{
  if(this.live.isRunning())throw Error('CLIENT_RUNNING');this.profile(name);this.syncLive();
  const p=this.profile(name),previous=copy(p.auth);
  // A crash or timeout after sending a refresh is ambiguous. Never reuse it automatically.
  p.status='refresh-uncertain';this.persist();
  let updated;
  try{updated=await refresh(copy(previous));validate(updated);if(updated.accountId!==previous.accountId)throw Error('IDENTITY_CHANGED');}
  catch{throw Error('REAUTH_REQUIRED');}
  p.auth=copy(updated);p.status='ready';
  // Durable token rotation commit happens BEFORE live write or subsequent usage request.
  if(this.data.active===name)this.data.journal={kind:'refresh-live',target:name};
  this.persist();
  if(this.data.active===name){this.live.write(copy(updated));if(JSON.stringify(this.live.read())!==JSON.stringify(updated))throw Error('LIVE_VERIFY_FAILED');this.data.journal=null;this.persist();}
  let usage;
  try{usage=await query(copy(updated));}catch{throw Error('USAGE_UNAVAILABLE');}
  p.usage=usage;this.persist();return this.view();
 });}
 view(){return {active:this.data.active,recoveryRequired:!!this.data.journal,profiles:Object.entries(this.data.profiles).map(([name,p])=>({name,status:p.status,usage:p.usage}))};}
}
module.exports={Vault};
