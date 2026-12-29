'use strict';
const fs=require('node:fs'),path=require('node:path'),child=require('node:child_process');
function findOfficialCli(base,run=child.execFileSync){
 const root=fs.realpathSync(base),prefix=root.endsWith(path.sep)?root:root+path.sep;
 const valid=[];
 for(const entry of fs.readdirSync(root,{withFileTypes:true})){
  if(!entry.isDirectory())continue;
  const candidate=path.join(root,entry.name,'codex.exe');
  try{
   const stat=fs.lstatSync(candidate);if(!stat.isFile()||stat.isSymbolicLink())continue;
   const resolved=fs.realpathSync(candidate);if(!resolved.startsWith(prefix))continue;
   const version=String(run(resolved,['--version'],{encoding:'utf8',timeout:5000,windowsHide:true})).trim();
   if(!/^codex-cli\s+\d/.test(version))continue;
   valid.push({resolved,mtime:stat.mtimeMs});
  }catch{}
 }
 valid.sort((a,b)=>b.mtime-a.mtime);if(!valid.length)throw Error('CODEX_EXECUTABLE_MISSING');return valid[0].resolved;
}
module.exports={findOfficialCli};
