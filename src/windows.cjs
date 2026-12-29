'use strict';
const fs=require('node:fs');const path=require('node:path');const {execFileSync}=require('node:child_process');const crypto=require('node:crypto');
function parseAuth(raw){
 let a;try{a=JSON.parse(raw)}catch{throw Error('AUTH_INVALID_JSON')}
 const t=a.tokens;if(!t||!t.account_id||!t.access_token||!t.refresh_token||!t.id_token||a.OPENAI_API_KEY)throw Error('CHATGPT_FILE_AUTH_REQUIRED');
 return {accountId:t.account_id,accessToken:t.access_token,refreshToken:t.refresh_token,raw:a};
}
function serializeAuth(a){if(!a.raw)throw Error('AUTH_RAW_REQUIRED');const raw=structuredClone(a.raw);raw.tokens={...raw.tokens,account_id:a.accountId,access_token:a.accessToken,refresh_token:a.refreshToken};return JSON.stringify(raw,null,2)+'\n';}
function runningClients(){
 if(process.platform!=='win32')throw Error('WINDOWS_REQUIRED');
 // No command lines, environment or credentials are returned.
 const script="$ErrorActionPreference='Stop'; @(Get-Process -ErrorAction Stop | Where-Object { $_.ProcessName -match '^(codex|ChatGPT)$' } | ForEach-Object { @{ id=$_.Id; name=$_.ProcessName } }) | ConvertTo-Json -Compress";
 let raw;try{raw=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{encoding:'utf8',windowsHide:true,timeout:10000,stdio:['ignore','pipe','pipe']})}catch{throw Error('PROCESS_CHECK_FAILED')}
 const result=raw.trim()?JSON.parse(raw):[];return Array.isArray(result)?result:[result];
}
function warmupRunning(root){
 const prefix=path.join(root,'warmup-').replace(/'/g,"''");
 const script="$ErrorActionPreference='Stop'; $found=@(Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'codex.exe' -and $_.CommandLine -like '*"+prefix+"*' }); if($found.Count){'yes'}else{'no'}";
 return execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{encoding:'utf8',windowsHide:true,timeout:10000,stdio:['ignore','pipe','pipe']}).trim()==='yes';
}
function secureDirectory(dir){
 if(process.platform!=='win32')throw Error('WINDOWS_REQUIRED');
 fs.mkdirSync(dir,{recursive:true});
 const sid=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command','[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value'],{encoding:'utf8',windowsHide:true,timeout:10000}).trim();
 if(!/^S-1-5-\d+(?:-\d+)+$/.test(sid))throw Error('SID_INVALID');
 execFileSync('icacls.exe',[dir,'/inheritance:r','/grant:r',`*${sid}:(OI)(CI)F`,'*S-1-5-18:(OI)(CI)F'],{windowsHide:true,timeout:10000,stdio:'pipe'});
}
function copyAcl(source,target){
 if(process.platform!=='win32')return;
 const quote=s=>"'"+s.replace(/'/g,"''")+"'";
 const script=`$ErrorActionPreference='Stop'; [System.IO.File]::SetAccessControl(${quote(target)}, [System.IO.File]::GetAccessControl(${quote(source)}))`;
 try{execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,timeout:10000,stdio:'pipe'});}catch(e){throw Error('AUTH_PERMISSIONS_FAILED',{cause:e});}
}
class FileAuthAdapter{
 constructor(home,{processes=runningClients,allowWrite=false}={}){this.home=path.resolve(home);this.file=path.join(this.home,'auth.json');this.processes=processes;this.allowWrite=allowWrite;}
 guard(){
  const stat=fs.lstatSync(this.file);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>1024*1024)throw Error('AUTH_FILE_UNSUPPORTED');
 }
 read(){this.guard();return parseAuth(fs.readFileSync(this.file,'utf8'));}
 isRunning(){return this.processes().length>0;}
 write(a){
  if(!this.allowWrite)throw Error('LIVE_WRITE_NOT_ENABLED');if(this.isRunning())throw Error('CLIENT_RUNNING');this.guard();
  const cfg=path.join(this.home,'config.toml');
  if(fs.existsSync(cfg)){const text=fs.readFileSync(cfg,'utf8');const mode=text.match(/^\s*cli_auth_credentials_store\s*=\s*["']([^"']+)["']/m);if(mode&&mode[1]!=='file')throw Error('NON_FILE_AUTH_STORE');if(/^\s*forced_(login_method|chatgpt_workspace_id)\s*=/m.test(text))throw Error('MANAGED_AUTH_REQUIRES_REVIEW');}
  const before=fs.readFileSync(this.file);const tmp=path.join(this.home,`.auth-switch-${crypto.randomUUID()}.tmp`);
  let fd;
  try{fd=fs.openSync(tmp,'wx',0o600);fs.closeSync(fd);fd=undefined;copyAcl(this.file,tmp);fd=fs.openSync(tmp,'r+');fs.writeFileSync(fd,serializeAuth(a));fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;
   if(this.isRunning()||!before.equals(fs.readFileSync(this.file)))throw Error('LIVE_CHANGED');
   fs.renameSync(tmp,this.file);
  }finally{if(fd!==undefined)fs.closeSync(fd);if(fs.existsSync(tmp))fs.unlinkSync(tmp);}
 }
}
module.exports={parseAuth,serializeAuth,runningClients,warmupRunning,secureDirectory,FileAuthAdapter};
