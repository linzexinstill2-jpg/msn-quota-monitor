'use strict';
const fs=require('node:fs'),crypto=require('node:crypto');
function alive(pid){try{process.kill(pid,0);return true;}catch(e){return e.code!=='ESRCH';}}
function acquireLock(file,isAlive=alive){
 const owner=JSON.stringify({pid:process.pid,nonce:crypto.randomUUID(),at:Date.now()});
 for(let attempt=0;attempt<2;attempt++){
  let fd;
  try{fd=fs.openSync(file,'wx',0o600);fs.writeFileSync(fd,owner);fs.fsyncSync(fd);fs.closeSync(fd);return ()=>{if(fs.existsSync(file)&&fs.readFileSync(file,'utf8')===owner)fs.unlinkSync(file);};}
  catch(e){if(fd!==undefined)try{fs.closeSync(fd)}catch{};if(e.code!=='EEXIST')throw e;
   let raw,previous;try{raw=fs.readFileSync(file,'utf8');previous=JSON.parse(raw);}catch{throw Error('BUSY');}
   if(!Number.isInteger(previous.pid)||previous.pid<=0||!previous.nonce||isAlive(previous.pid))throw Error('BUSY');
   if(fs.readFileSync(file,'utf8')!==raw)throw Error('BUSY');
   const abandoned=file+'.abandoned-'+crypto.randomUUID();fs.renameSync(file,abandoned);fs.unlinkSync(abandoned);
  }
 }
 throw Error('BUSY');
}
module.exports={acquireLock};
