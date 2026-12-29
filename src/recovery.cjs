'use strict';
const fs=require('node:fs'),path=require('node:path');
const {parseAuth}=require('./windows.cjs');
async function recoverInterruptedWarmups(vault,usage,root,{isRunning=()=>false}={}){
 if(isRunning())return [];
 return vault.exclusive(async()=>{
  const results=[];
  for(const [key,profile] of Object.entries(vault.data.profiles)){
   if(!['warmup-pending','warmup-uncertain'].includes(profile.status))continue;
   let auth=profile.auth;
   try{
    if(profile.warmupDir){
     if(!/^warmup-[0-9a-f-]+$/.test(profile.warmupDir))throw Error('WARMUP_IDENTITY_UNCERTAIN');
     const file=path.join(root,profile.warmupDir,'auth.json');
     if(fs.existsSync(file))auth=parseAuth(fs.readFileSync(file,'utf8'));
     if(auth.accountId!==profile.auth.accountId)throw Error('WARMUP_IDENTITY_UNCERTAIN');
    }
    const live=vault.live.read();if(live.accountId===auth.accountId)auth=live;
    const checked=await usage.read(auth,{force:true});
    profile.auth=structuredClone(auth);profile.status='ready';profile.lastWarmup=null;
    profile.lastRecovery={at:Date.now(),reason:'verified-official-usage'};
    delete profile.warmupDir;vault.persist();results.push({key,ok:true,usage:checked});
   }catch(e){results.push({key,ok:false,error:e.message});}
  }
  return results;
 });
}
module.exports={recoverInterruptedWarmups};
