import {writeFile,stat} from 'node:fs/promises';import {performance} from 'node:perf_hooks';
import {runInstalledFnProcess} from '/Users/ryanpappal/03_CODE/ccc-fusion/.worktrees/request-to-code-v3/scripts/lib/ccc-installed-cli.mjs';
const root='/private/tmp/ccc-planning-i2-20261020-repaired-cmRHNE', [label,...args]=process.argv.slice(2);
if(!label||!/^[-a-z0-9]+$/u.test(label)||args[0]!=='plan'||!['start','status','answer'].includes(args[1]))throw new Error('only this spec proof start/status/answer are admitted');
if(args.includes('--mode')&&args[args.indexOf('--mode')+1]!=='spec')throw new Error('build remains blocked');
if(args.includes('--project')&&args[args.indexOf('--project')+1]!=='proj_dab7461ea0e642b4')throw new Error('project outside current scope');
const path=root+'/evidence/live-spec-20261020/'+label+'.json';try{await stat(path);throw new Error('record already exists');}catch(e){if(e.code!=='ENOENT')throw e;}
const executablePath=root+'/install/node_modules/.bin/fn', at=new Date().toISOString(),start=performance.now();
const result=await runInstalledFnProcess({executablePath,args,home:root+'/home',cwd:root+'/target',timeoutMs:30000,parentEnv:{PATH:'/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin',LANG:'C',LC_ALL:'C'},extraEnv:{DATABASE_URL:'postgresql://postgres@127.0.0.1:54860/fusion',TMPDIR:root+'/tmp'}});
const record={at,command:[executablePath,...args],elapsedMs:Math.round(performance.now()-start),...result};await writeFile(path,JSON.stringify(record,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(record));process.exitCode=result.exitCode;
