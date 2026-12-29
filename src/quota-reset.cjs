'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const rules={'Account-01':['week'],'Account-02':['week','five']};
const label={week:'周额度',five:'5 小时额度'};
const local=ms=>new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(ms));
class QuotaResetReminders{
 constructor({file,send,now=Date.now}){Object.assign(this,{file,send,now});this.running=false;this.data=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{version:1,enabled:true,windows:{}};if(this.data.version!==1)throw Error('RESET_REMINDER_VERSION');}
 save(){fs.mkdirSync(path.dirname(this.file),{recursive:true});const tmp=this.file+'.'+process.pid+'.tmp';fs.writeFileSync(tmp,JSON.stringify(this.data,null,2));fs.renameSync(tmp,this.file);}
 async tick(accounts){if(this.running||!this.data.enabled)return;this.running=true;try{
  const now=this.now();
  for(const account of accounts)for(const kind of rules[account.key]||[]){
   if(!account.identity)continue;
   const id=crypto.createHash('sha256').update(account.identity+'|'+kind).digest('hex').slice(0,24);
   const window=account.usage?.[kind];
   const valid=Number.isFinite(window?.resetAt)&&window.resetAt>0;
   let old=this.data.windows[id];
   if(!old){if(valid){this.data.windows[id]={account:account.name,kind,resetAt:window.resetAt,notified:window.resetAt<now,observedAt:now};this.save();}continue;}
   if(!old.notified&&now>=old.resetAt){
    const confirmed=valid&&window.resetAt>old.resetAt&&(account.usage.checkedAt||0)>=old.resetAt&&!account.error&&!account.paused;
    const eventKey='codex-quota-reset-'+id+'-'+old.resetAt;
    const text='Codex 额度刷新提醒\n'+account.name+' · '+label[kind]+(confirmed?'已刷新':'已到重置时间')+'\n官方重置时间：'+local(old.resetAt)+'（北京时间）\n'+(confirmed?'最新查询剩余：'+window.remaining+'%。':'最新剩余额度以额度面板查询为准。');
    const result=await this.send({eventKey,text});
    if(!result?.accepted)throw Error('REMINDER_QUEUE_NOT_ACCEPTED');
    old.notified=true;old.queuedAt=now;old.eventKey=eventKey;this.save();
   }
   if(valid&&window.resetAt!==old.resetAt&&(old.notified||old.resetAt>now)){
    this.data.windows[id]={account:account.name,kind,resetAt:window.resetAt,notified:window.resetAt<now,observedAt:now};this.save();
   }
  }
 }finally{this.running=false;}}
}
module.exports={QuotaResetReminders};
