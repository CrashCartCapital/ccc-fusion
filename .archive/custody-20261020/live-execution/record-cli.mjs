import { writeFile, stat } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { runInstalledFnProcess } from '/Users/ryanpappal/03_CODE/ccc-fusion/.worktrees/request-to-code-v3/scripts/lib/ccc-installed-cli.mjs';
const root='/private/tmp/ccc-planning-i2-20261019-clock-rescue-terminal';
const [label,...args]=process.argv.slice(2);
if(!label||!/^[-a-z0-9]+$/u.test(label)||!args.length)throw Error('bounded record label and CLI arguments required');
const path=root+'/evidence/live-20261020/executed/'+label+'.json';
try{await stat(path);throw Error('record already exists')}catch(e){if(e.code!=='ENOENT')throw e}
const executablePath=root+'/install/node_modules/.bin/fn';const t=performance.now();
const result=await runInstalledFnProcess({executablePath,args,home:root+'/home',cwd:root+'/target',timeoutMs:30000,parentEnv:{PATH:'/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin',LANG:'en_US.UTF-8'},extraEnv:{DATABASE_URL:'postgresql://postgres@127.0.0.1:50656/fusion',TMPDIR:root+'/tmp'}});
const row={at:new Date().toISOString(),command:[executablePath,...args],elapsedMs:Math.round(performance.now()-t),...result};
await writeFile(path,JSON.stringify(row,null,2)+'\n',{flag:'wx'});
process.stdout.write(JSON.stringify(row)+'\n');process.exitCode=result.exitCode;
