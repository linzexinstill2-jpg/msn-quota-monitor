'use strict';
const validTime = time => typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
function nextDaily(time, now = Date.now()) {
 if (!validTime(time)) throw Error('INVALID_WARMUP_TIME');
 const next = new Date(now); const [hour, minute] = time.split(':').map(Number);
 next.setHours(hour, minute, 0, 0);
 if (next.getTime() <= now) next.setDate(next.getDate() + 1);
 return next.getTime();
}
function saveSchedule(prefs, identity, value, now = Date.now()) {
 if (!value || typeof value.enabled !== 'boolean' || !validTime(value.time)) throw Error('INVALID_WARMUP_TIME');
 prefs.warmupSchedules ??= {};
 const old = prefs.warmupSchedules[identity] || {};
 return prefs.warmupSchedules[identity] = {...old, enabled:value.enabled, time:value.time,
  nextAt:old.mode === "reset" ? (value.enabled && old.enabled ? old.nextAt : null) : value.enabled ? nextDaily(value.time, now) : null};
}
function scheduleView(schedule) {
 if (!schedule) return {enabled:false, time:'09:00', nextAt:null};
 return {...schedule};
}
class WarmupScheduler {
 constructor({prefs, accounts, busy, run, save, publish=()=>{}, now=Date.now}) {
  Object.assign(this,{prefs,accounts,busy,run,save,publish,now}); this.running=false;
 }
 async tick() {
  if (this.running || this.busy()) return;
  this.running=true;
  try {
   for (const account of this.accounts()) {
    const schedule=this.prefs.warmupSchedules?.[account.identity];
    const now=this.now();
    if (schedule?.enabled && schedule.mode === 'reset') {
     const observed = account.usage?.five?.resetAt;
     if (!schedule.nextAt && Number.isFinite(observed) && observed > (schedule.handledReset || 0)) {
      schedule.nextAt = observed;
      this.save(); this.publish();
     }
     if (!schedule.nextAt || now < schedule.nextAt || account.paused ||
         (account.status && account.status !== 'ready') || this.busy()) continue;
     const due = schedule.nextAt;
     schedule.handledReset = due;
     schedule.nextAt = null;
     schedule.lastAt = now;
     schedule.lastStatus = 'running';
     schedule.lastText = '额度已重置，正在预热…';
     this.save(); this.publish();
     try {
      const result = await this.run(account.key, true);
      schedule.lastStatus = result.status;
      schedule.lastText = result.status === 'success' ? '额度重置后预热成功' : result.text;
     } catch { schedule.lastStatus = 'error'; schedule.lastText = '预热失败，请检查账号'; }
     this.save(); this.publish();
     continue;
    }
    if (!schedule?.enabled || !validTime(schedule.time) || !Number.isFinite(schedule.nextAt) || schedule.nextAt>now) continue;
    if (this.busy()) break;
    const due=schedule.nextAt;
    schedule.lastAt=now; schedule.nextAt=nextDaily(schedule.time,now);
    let skip;
    if (now-due>600000) skip='错过执行时间，已安排下一次';
    if (account.active) skip='当前账号正在使用，本次已跳过';
    else if (account.paused || (account.status && account.status!=='ready')) skip='账号待核对，本次已跳过';
    else if (account.lastWarmupAttempt && now-account.lastWarmupAttempt<300000) skip='刚刚预热过，本次已跳过';
    if (skip) { schedule.lastStatus='skipped';schedule.lastText=skip;this.save();this.publish();continue; }
    schedule.lastStatus='running';schedule.lastText='正在自动预热…';this.save();this.publish();
    try {
     const result=await this.run(account.key);
     schedule.lastStatus=result.status==='success'?'success':'error';
     schedule.lastText=result.status==='success'?'自动预热成功':result.text||'自动预热未完成，请检查账号';
    } catch { schedule.lastStatus='error';schedule.lastText='自动预热未完成，请检查账号'; }
    this.save();this.publish();
   }
  } finally { this.running=false; }
 }
}
module.exports={nextDaily,saveSchedule,scheduleView,WarmupScheduler};
