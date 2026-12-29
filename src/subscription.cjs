'use strict';
function timestamp(v){if(v==null||v==='')return null;const n=typeof v==='number'?(v<1e12?v*1000:v):Date.parse(v);return Number.isFinite(n)&&n>0?n:null;}
function subscription(auth,override){
 if(override)return {expiresAt:timestamp(override),source:'manual',checkedAt:null};
 for(const token of [auth.raw?.tokens?.id_token,auth.accessToken]){
  try{const c=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString())['https://api.openai.com/auth']||{};const expiresAt=timestamp(c.chatgpt_subscription_active_until);if(expiresAt)return {expiresAt,source:'login',checkedAt:timestamp(c.chatgpt_subscription_last_checked)};}catch{}
 }
 return {expiresAt:null,source:null,checkedAt:null};
}
function formatPlan(raw){if(!raw||typeof raw!=='string')return null;const v=raw.trim().toLowerCase();const map={plus:'Plus',pro:'Pro',team:'Team',enterprise:'Enterprise',free:'Free',edu:'Edu'};return map[v]||(raw.trim().charAt(0).toUpperCase()+raw.trim().slice(1));}
function planType(auth){
 for(const token of [auth?.raw?.tokens?.id_token,auth?.accessToken]){
  if(!token||typeof token!=='string')continue;
  try{const c=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString())['https://api.openai.com/auth']||{};const p=formatPlan(c.chatgpt_plan_type);if(p)return p;}catch{}
 }
 return null;
}
function validateDate(value){if(value==='')return '';if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)||!timestamp(value))throw Error('INVALID_SUBSCRIPTION_DATE');const d=new Date(value);const pad=n=>String(n).padStart(2,'0');const round=d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())+'T'+pad(d.getHours())+':'+pad(d.getMinutes());if(round!==value)throw Error('INVALID_SUBSCRIPTION_DATE');return value;}
module.exports={subscription,validateDate,planType,formatPlan};
