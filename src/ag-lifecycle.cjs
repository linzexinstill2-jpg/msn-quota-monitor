'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const { execFile, spawn } = require('node:child_process');
const run = promisify(execFile);

function availableClients() {
  const programs = path.join(process.env.LOCALAPPDATA, 'Programs');
  return [
    { id:'ide', label:'Antigravity IDE', executable:path.join(programs,'Antigravity IDE','Antigravity IDE.exe') },
    { id:'desktop', label:'Antigravity 桌面版', executable:path.join(programs,'antigravity','Antigravity.exe') }
  ].filter(client => fs.existsSync(client.executable));
}

async function restartClient(client) {
  const script = `
$ErrorActionPreference='Stop'
$target=$env:QUOTA_ANTIGRAVITY_TARGET
$name=[IO.Path]::GetFileNameWithoutExtension($target)
function running { Get-Process -Name $name -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $target } }
$live=@(running)
foreach($process in $live) { if($process.MainWindowHandle){ [void]$process.CloseMainWindow() } }
for($i=0;$i -lt 24 -and @(running).Count;$i++) { Start-Sleep -Milliseconds 500 }
if(@(running).Count) { exit 2 }
`;
  await run('powershell.exe', ['-NoProfile','-NonInteractive','-Command',script], {
    env:{...process.env, QUOTA_ANTIGRAVITY_TARGET:client.executable},
    windowsHide:true,timeout:17000
  });
  const child = spawn(client.executable, [], {detached:true,stdio:'ignore',windowsHide:false});
  await new Promise((resolve,reject) => {child.once('spawn',resolve);child.once('error',reject);});
  child.unref();
}

async function ideMatches(appPath, key) {
  const script = fs.readFileSync(path.join(appPath,'ag-read.py'),'utf8').replace(/^\uFEFF/, '');
  const { stdout } = await run('python.exe',['-I','-c',script],{windowsHide:true,timeout:6500});
  return JSON.parse(stdout).some(record => record.key === key);
}

module.exports = { availableClients, restartClient, ideMatches };
