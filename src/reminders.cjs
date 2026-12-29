'use strict';
const day=86400000;
function expiryStatus(sub,now=Date.now()){
 if(!Number.isFinite(sub?.expiresAt))return {stage:'unknown',text:'订阅到期：未设置',eligible:false};
 if(sub.source!=='manual'&&(!sub.checkedAt||now-sub.checkedAt>day||sub.expiresAt<=now))return {stage:'unverified',text:'订阅到期：待核实',eligible:false};
 const delta=sub.expiresAt-now,stage=delta<=0?'expired':delta<=day?'1d':delta<=3*day?'3d':'normal';
 const date=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(sub.expiresAt));
 return {stage,text:'订阅到期：'+date,eligible:stage!=='normal',suffix:stage==='expired'?'已到记录日期':stage==='1d'?'不足 1 天':stage==='3d'?'不足 3 天':''};
}
function scanReminders(accounts,prefs,notify,save,now=Date.now()){
 if(prefs.expiryReminders===false)return;
 prefs.expiryNotified??={};
 for(const p of accounts){const status=expiryStatus(p.subscription,now);if(!status.eligible)continue;
  const key=p.key+'|'+p.subscription.expiresAt+'|'+status.stage;if(prefs.expiryNotified[key])continue;
  const accepted=notify({title:'Codex 订阅到期提醒',body:p.name+' · '+status.text+'（'+status.suffix+'）'});
  if(accepted){prefs.expiryNotified[key]=now;save();}
 }
}
module.exports={expiryStatus,scanReminders};
