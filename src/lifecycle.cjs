'use strict';
const {execFile,spawn}=require('node:child_process');
const {promisify}=require('node:util');
const runFile=promisify(execFile);
const ps=async script=>(await runFile('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,timeout:15000,maxBuffer:1048576})).stdout.trim();
function approved(p){return Number.isSafeInteger(p.id)&&p.id>0&&/^\d+$/.test(p.started)&&(/\\WindowsApps\\OpenAI\.Codex_[^\\]+\\app\\ChatGPT\.exe$/i.test(p.path)||/\\AppData\\Local\\OpenAI\\Codex\\bin\\[^\\]+\\codex\.exe$/i.test(p.path));}
async function query(){
 const raw=await ps("$ErrorActionPreference='Stop'; @(Get-Process | Where-Object {$_.ProcessName -match '^(codex|ChatGPT)$'} | ForEach-Object {$client=$_;try{if(-not $client.HasExited){$clientPath=$client.Path;$started=$client.StartTime.ToUniversalTime().Ticks.ToString();if(-not $clientPath){throw 'CLIENT_PATH_UNAVAILABLE'};@{id=$client.Id;path=$clientPath;started=$started}}}catch{$still=Get-Process -Id $client.Id -ErrorAction SilentlyContinue;if($still -and -not $still.HasExited){throw}}}) | ConvertTo-Json -Compress");
 const rows=raw?JSON.parse(raw):[];return Array.isArray(rows)?rows:[rows];
}
async function stop(rows,force){
 if(rows.some(p=>!approved(p)))throw Error('UNSUPPORTED_CLIENT');if(!rows.length)return;
 const payload=Buffer.from(JSON.stringify(rows),'utf8').toString('base64');
 // One process batch: tolerate exit races, check both PID lifetime and exact path before every operation.
 return ps(`$ErrorActionPreference='Stop'; $rows=ConvertFrom-Json ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${payload}')));foreach($row in $rows){$client=Get-Process -Id $row.id -ErrorAction SilentlyContinue;if(-not $client){continue};try{if(-not $client.HasExited -and $client.StartTime.ToUniversalTime().Ticks.ToString() -eq $row.started -and $client.Path -eq $row.path){${force?'Stop-Process -InputObject $client -Force -ErrorAction Stop':'[void]$client.CloseMainWindow()'}}}catch{continue}};exit 0`);
}
async function discover(){const root=await ps("$ErrorActionPreference='Stop'; (Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1).InstallLocation");if(!root)throw Error('CODEX_LAUNCH_FAILED');return require('node:path').join(root,'app','ChatGPT.exe');}
function activationTarget(executable,pkg){
 const path=require('node:path');
 if(!pkg||!/^OpenAI\.Codex_[a-z0-9]+$/i.test(pkg.PackageFamilyName||'')||typeof pkg.InstallLocation!=='string'||path.resolve(executable).toLowerCase()!==path.join(pkg.InstallLocation,'app','ChatGPT.exe').toLowerCase())throw Error('CODEX_LAUNCH_FAILED');
 return 'shell:AppsFolder\\'+pkg.PackageFamilyName+'!App';
}
async function launchTarget(executable){const raw=await ps("$ErrorActionPreference='Stop'; Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1 InstallLocation,PackageFamilyName | ConvertTo-Json -Compress");return activationTarget(executable,raw?JSON.parse(raw):null);}
async function launch(executable){const target=await launchTarget(executable);await new Promise((resolve,reject)=>{const child=spawn('explorer.exe',[target],{detached:true,stdio:'ignore',windowsHide:true});child.once('error',reject);child.once('spawn',()=>{child.unref();resolve();});});}
class CodexLifecycle{
 constructor(options={}){this.query=options.query||query;this.stop=options.stop||stop;this.discover=options.discover||discover;this.launch=options.launch||launch;this.wait=options.wait||((ms)=>new Promise(r=>setTimeout(r,ms)));}
 async close(){
  const rows=await this.query();if(rows.some(p=>!approved(p)))throw Error('UNSUPPORTED_CLIENT');
  this.executable=rows.find(p=>/ChatGPT\.exe$/i.test(p.path))?.path||await this.discover();
  const seen=new Map(rows.map(p=>[p.id,p.started]));
  const validate=items=>{for(const p of items){if(!approved(p))throw Error('UNSUPPORTED_CLIENT');if(seen.has(p.id)&&seen.get(p.id)!==p.started)throw Error('LIVE_CHANGED');seen.set(p.id,p.started);}};
  if(rows.length){await this.stop(rows,false);await this.wait(2000);}
  // Re-scan after each force batch, including new official background children. Require two empty scans.
  let empty=0;
  for(let pass=0;pass<10;pass++){
   const remaining=await this.query();validate(remaining);
   if(!remaining.length){if(++empty===2)return;await this.wait(400);continue;}
   empty=0;await this.stop(remaining,true);await this.wait(500);
  }
  throw Error('CLIENT_EXIT_TIMEOUT');
 }
 async open(){await this.launch(this.executable||await this.discover());}
}
async function restartSwitch({key,vault,lifecycle,notify=()=>{}}){await lifecycle.close();await vault.switchTo(key);notify();try{await lifecycle.open();return {reopened:true};}catch{return {reopened:false};}}
module.exports={CodexLifecycle,restartSwitch,approved,stop,activationTarget,launchTarget};
