import {runInstalledFnProcess} from '/Users/ryanpappal/03_CODE/ccc-fusion/.worktrees/request-to-code-v3/scripts/lib/ccc-installed-cli.mjs';
import {writeFile} from 'node:fs/promises';
const root="/private/tmp/ccc-planning-i2-20261020-research-clean-0GRUTd";
const profile=[];
for (const id of ['fusion-plugin-dependency-graph','fusion-plugin-grok-runtime']) {
 for (const args of [['plugin','install',root+'/install/node_modules/@runfusion/fusion/dist/plugins/'+id+'/bundled.js','--project','proj_64aeb4ef176d4a80'],['plugin','disable',id,'--project','proj_64aeb4ef176d4a80']]) {
  const at=new Date().toISOString(), start=Date.now();
  const result=await runInstalledFnProcess({executablePath:root+'/install/node_modules/.bin/fn',args,home:root+'/home',cwd:root+'/target',timeoutMs:60000,parentEnv:{PATH:'/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin',LANG:'C',LC_ALL:'C'},extraEnv:{DATABASE_URL:'postgresql://postgres@127.0.0.1:60041/fusion',TMPDIR:root+'/tmp'}});
  const record={command:[root+'/install/node_modules/.bin/fn',...args],at,elapsedMs:Date.now()-start,...result};
  await writeFile(root+'/evidence/'+id+'-'+args[1]+'.json',JSON.stringify(record,null,2)+String.fromCharCode(10),{flag:'wx'});
  profile.push(record);
  console.log(JSON.stringify({plugin:id,action:args[1],exitCode:result.exitCode,stdout:result.stdout,elapsedMs:record.elapsedMs}));
  if(result.exitCode!==0) throw new Error('plugin profile command failed');
 }
}
const args=['plugin','list','--project','proj_64aeb4ef176d4a80'];
const listing=await runInstalledFnProcess({executablePath:root+'/install/node_modules/.bin/fn',args,home:root+'/home',cwd:root+'/target',timeoutMs:30000,parentEnv:{PATH:'/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin',LANG:'C',LC_ALL:'C'},extraEnv:{DATABASE_URL:'postgresql://postgres@127.0.0.1:60041/fusion',TMPDIR:root+'/tmp'}});
await writeFile(root+'/evidence/plugin-profile.json',JSON.stringify({schema:'ccc-planning.proof-plugin-profile.v1',projectId:'proj_64aeb4ef176d4a80',commands:profile,listing},null,2)+String.fromCharCode(10),{flag:'wx'});
console.log(JSON.stringify(listing));
if(listing.exitCode!==0) throw new Error('plugin list failed');
