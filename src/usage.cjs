'use strict';
function windowView(w){if(!w||!Number.isFinite(w.used_percent)||!Number.isFinite(w.reset_at))return null;return {remaining:Math.max(0,Math.min(100,100-w.used_percent)),resetAt:w.reset_at*1000,windowSeconds:w.limit_window_seconds??null};}
function normalizeUsage(a){const r=a.rate_limit;if(!r)throw Error('USAGE_SCHEMA');const windows=[r.primary_window,r.secondary_window].filter(Boolean);return {five:windowView(windows.find(w=>w.limit_window_seconds===18000)),week:windowView(windows.find(w=>w.limit_window_seconds===604800)),planType:typeof a.plan_type==='string'&&a.plan_type.trim()?a.plan_type.trim():null,checkedAt:Date.now()};}
class UsageReader{
 constructor(fetcher=fetch,cooldownMs=30000){this.fetcher=fetcher;this.cooldownMs=cooldownMs;this.cache=new Map();this.blockedUntil=new Map();this.next=new Map();this.lastNetwork=new Map();this.busy=false;}
 async read(auth,options=false){
  const force=typeof options==='boolean'?options:options?.force===true;
  const id=auth.accountId,now=Date.now();if(this.busy)throw Error('BUSY');
  const c=this.cache.get(id);if(force&&now-(this.lastNetwork.get(id)||0)<5000&&c)return {...c,cached:true};
  if((!force||now<(this.blockedUntil.get(id)||0))&&now<(this.next.get(id)||0)){if(c)return {...c,cached:true};throw Error('QUERY_COOLDOWN');}
  this.busy=true;this.next.set(id,now+this.cooldownMs);this.lastNetwork.set(id,now);
  try{
   const r=await this.fetcher('https://chatgpt.com/backend-api/wham/usage',{method:'GET',headers:{Authorization:`Bearer ${auth.accessToken}`,'ChatGPT-Account-Id':id},redirect:'error',signal:AbortSignal.timeout(15000)});
   if(r.status===429){const h=r.headers.get('retry-after');const seconds=Number(h);const delay=h?(Number.isFinite(seconds)?seconds*1000:Date.parse(h)-now):60000;this.next.set(id,now+Math.max(60000,Number.isFinite(delay)?delay:60000));this.blockedUntil.set(id,this.next.get(id));throw Error('RATE_LIMITED');}
   if(r.status===401||r.status===403)throw Error('OFFICIAL_AUTH_REQUIRED');
   if(!r.ok)throw Error('USAGE_UNAVAILABLE');
   const text=await r.text();if(text.length>1024*1024)throw Error('USAGE_TOO_LARGE');
   const result=normalizeUsage(JSON.parse(text));this.cache.set(id,result);return result;
  }finally{this.busy=false;}
 }
}
function normalizeResets(j){
 const count=Number.isInteger(j.available_count)&&j.available_count>=0?j.available_count:null;
 const items=Array.isArray(j.credits)?j.credits.filter(c=>c.status==='available').map(c=>({expiresAt:typeof c.expires_at==='number'?c.expires_at*1000:Date.parse(c.expires_at),supported:c.is_supported_by_plan!==false})).sort((a,b)=>a.expiresAt-b.expiresAt):[];
 return {count,items:items.map(c=>({...c,expiresAt:Number.isFinite(c.expiresAt)?c.expiresAt:null})),checkedAt:Date.now()};
}
class ResetReader extends UsageReader{
 constructor(fetcher=fetch){super(async(url,opts)=>{
  const response=await fetcher('https://chatgpt.com/backend-api/wham/rate-limit-reset-credits',opts);
  return response;
  },300000);}
 async read(auth){
  const id=auth.accountId,now=Date.now();if(this.busy)throw Error('BUSY');
  if(now<(this.next.get(id)||0)){const c=this.cache.get(id);if(c)return {...c,cached:true};throw Error('QUERY_COOLDOWN');}
  this.busy=true;this.next.set(id,now+this.cooldownMs);
  try{const r=await this.fetcher('',{method:'GET',headers:{Authorization:`Bearer ${auth.accessToken}`,'ChatGPT-Account-Id':id},redirect:'error',signal:AbortSignal.timeout(15000)});
   if(r.status===429){const h=r.headers.get('retry-after');const n=Number(h);const ms=h?(Number.isFinite(n)?n*1000:Date.parse(h)-now):60000;this.next.set(id,now+Math.max(60000,Number.isFinite(ms)?ms:60000));this.blockedUntil.set(id,this.next.get(id));throw Error('RATE_LIMITED');}
   if(r.status===401||r.status===403)throw Error('OFFICIAL_AUTH_REQUIRED');if(!r.ok)throw Error('RESETS_UNAVAILABLE');
   const text=await r.text();if(text.length>1048576)throw Error('RESPONSE_TOO_LARGE');const out=normalizeResets(JSON.parse(text));this.cache.set(id,out);return out;
  }finally{this.busy=false;}
 }
}
module.exports={UsageReader,ResetReader,normalizeUsage,normalizeResets};
