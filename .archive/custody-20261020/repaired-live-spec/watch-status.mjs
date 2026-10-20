import {writeFile} from 'node:fs/promises';import {runInstalledFnProcess} from '/Users/ryanpappal/03_CODE/ccc-fusion/.worktrees/request-to-code-v3/scripts/lib/ccc-installed-cli.mjs';
const root='/private/tmp/ccc-planning-i2-20261020-repaired-cmRHNE',id='ccc-plan:ecc21d321d8e8e143de0813d',label=process.argv[2];if(!/^watch-[0-9]{3}$/u.test(label??''))throw new Error('bounded unique watch label required');
const args=['plan','status',id,'--project','proj_dab7461ea0e642b4','--json'];let lastProjection='';
for(let n=1;n<=18;n++){
 const at=new Date().toISOString(),start=Date.now(),r=await runInstalledFnProcess({executablePath:root+'/install/node_modules/.bin/fn',args,home:root+'/home',cwd:root+'/target',timeoutMs:15000,parentEnv:{PATH:'/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin',LANG:'C',LC_ALL:'C'},extraEnv:{DATABASE_URL:'postgresql://postgres@127.0.0.1:54860/fusion',TMPDIR:root+'/tmp'}});
 const record={at,command:[root+'/install/node_modules/.bin/fn',...args],elapsedMs:Date.now()-start,...r};await writeFile(root+'/evidence/live-spec-20261020/'+label+'-status-'+String(n).padStart(3,'0')+'.json',JSON.stringify(record,null,2)+'\n',{flag:'wx'});
 const line=JSON.parse(r.stdout.trim());const summary={at,exitCode:r.exitCode,state:line.state??line.code,revision:line.revision,planningSpent:line.status?.budgets.planning.spent,researchFetches:line.status?.budgets.researchFetches.spent,stages:line.status?.stages.filter(s=>s.status==='committed').map(s=>s.stageId),unreconciled:line.status?.unreconciled.length};
 const projection=JSON.stringify({...summary,at:null});if(projection!==lastProjection){console.log(JSON.stringify(summary));lastProjection=projection;}
 if(r.exitCode!==0||!['admitted','running'].includes(line.state)||n===18){await writeFile(root+'/evidence/live-spec-20261020/'+label+'-result.json',JSON.stringify({at,...summary,stoppedReason:r.exitCode!==0?'cli_refusal':!['admitted','running'].includes(line.state)?'operator_or_terminal_boundary':'bounded_observation_complete',polls:n},null,2)+'\n',{flag:'wx'});break;}
 await new Promise(resolve=>setTimeout(resolve,20000));
}
