import {startCccPlanningServeLane} from '/Users/ryanpappal/03_CODE/ccc-fusion/.worktrees/request-to-code-v3/scripts/lib/ccc-planning-serve-lane.mjs';
import {readFile,writeFile} from 'node:fs/promises';
const root='/private/tmp/ccc-planning-i2-20261020-repaired-cmRHNE';
const handle=(await readFile(root+'/pg/postmaster.pid','utf8')).split('\n');
if(handle[0]!=='12191'||handle[1]!==root+'/pg'||handle[3]!=='54860')throw new Error('owned PG handle drift');
const input={executablePath:root+'/install/node_modules/.bin/fn',targetDir:root+'/target',home:root+'/home',tmpDir:root+'/tmp',pathEnv:'/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin',databaseUrl:'postgresql://postgres@127.0.0.1:54860/fusion',projectId:'proj_dab7461ea0e642b4',group:'ccc-r2c-live-20261016',label:'ccc-repaired-spec-20261020-confirmed'};
const lane=await startCccPlanningServeLane(input);
await writeFile(root+'/evidence/live-spec-20261020/serve-lane.json',JSON.stringify({at:new Date().toISOString(),input,...lane},null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(lane));
