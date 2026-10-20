import {readFile,writeFile,readdir,lstat,readlink} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {runInstalledFnProcess} from '/Users/ryanpappal/03_CODE/ccc-fusion/.worktrees/request-to-code-v3/scripts/lib/ccc-installed-cli.mjs';
import {canonicalCccPrdJson,computeCccPlanningAuthorityReceiptDigest} from '/Users/ryanpappal/03_CODE/ccc-fusion/.worktrees/request-to-code-v3/packages/core/dist/index.js';
const root='/private/tmp/ccc-planning-i2-20261020-research-clean-0GRUTd';
const env={GIT_OPTIONAL_LOCKS:'0',PATH:'/opt/homebrew/opt/postgresql@16/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin',HOME:root+'/home',LANG:'C',LC_ALL:'C',TMPDIR:root+'/tmp'};
const run=promisify(execFile);
const sha=b=>createHash('sha256').update(b).digest('hex');
const readJson=async p=>JSON.parse(await readFile(p,'utf8'));
const target=await readJson(root+'/evidence/disposable-target.json');
const runtime=await readJson(root+'/evidence/installed-runtime.json');
const request=await readFile(root+'/request/spec-request.md');
const body=await readJson('/private/tmp/ccc-planning-i2-20261019-clock-rescue-terminal/evidence/authority-template.json');
const now=Date.now();
Object.assign(body,{receiptId:'r2c-negative-20261020-research',issuedAt:new Date(now).toISOString(),notBefore:new Date(now).toISOString(),deadlineAt:new Date(now+43200000).toISOString(),expiresAt:new Date(now+172800000).toISOString(),project:{projectId:'proj_64aeb4ef176d4a80'},target:{class:'owned_disposable',scratchRoot:root,repositoryRealpath:target.repositoryRealpath,baseCommit:target.baseCommit,baseTree:target.baseTree,ownershipMarker:target.ownershipMarker,remotes:[],admittedFusionPaths:['test/**','Taskfile.yml']},request:{sha256:sha(request),byteLength:request.length},runtime:{installedRuntimeReceiptSha256:sha(await readFile(root+'/evidence/installed-runtime.json')),packageVersion:runtime.packageVersion,distManifestSha256:runtime.distManifestSha256},operatorConfirmation:''});
const invalidConfirmation='a'.repeat(64);
const cases=[
{name:'model',expected:'CCC_PLANNING_REJECTED_MODEL_IDENTITY',change:r=>{r.models.glm53='glm/glm-5.3:latest';}},
{name:'permission',expected:'CCC_PLANNING_AUTHORITY_RECEIPT_INVALID',change:r=>{r.permittedProtectedActions=[{kind:'merge',release:'controller_within_receipt'}];}},
{name:'budget',expected:'CCC_PLANNING_AUTHORITY_RECEIPT_INVALID',change:r=>{r.budgetProfile='tiny';}},
{name:'tamper',expected:'G0_AUTHORITY_MISMATCH',change:r=>{r.operatorConfirmation=invalidConfirmation;}}
];
for(const c of cases){const r=structuredClone(body);r.receiptId+='-'+c.name;c.change(r);if(computeCccPlanningAuthorityReceiptDigest(r)===invalidConfirmation)throw new Error('constant unexpectedly matches');c.path=root+'/authority/negative-v2-'+c.name+'.json';await writeFile(c.path,canonicalCccPrdJson(r)+'\n',{flag:'wx'});}
async function inventory(dir){const out=[];async function walk(p,relative){const st=await lstat(p);const entry={path:relative,mode:st.mode,mtimeMs:st.mtimeMs};if(st.isSymbolicLink()){entry.kind='symlink';entry.link=await readlink(p);}else if(st.isFile()){entry.kind='file';entry.bytes=st.size;entry.sha256=sha(await readFile(p));}else if(st.isDirectory()){entry.kind='directory';}else if(st.isSocket()){entry.kind='socket';}else if(st.isFIFO()){entry.kind='fifo';}else throw new Error('unexpected entry '+p);out.push(entry);if(st.isDirectory())for(const name of (await readdir(p)).sort()){if(['_KELSEY','_secrets','.obsidian'].includes(name))throw new Error('protected name encountered');await walk(p+'/'+name,relative+'/'+name);}}await walk(dir,'.');return out;}
async function snapshot(){const result={};for(const name of ['target','home','tmp'])result[name]=await inventory(root+'/'+name);result.git={};for(const [name,args]of Object.entries({head:['rev-parse','HEAD'],tree:['rev-parse','HEAD^{tree}'],refs:['show-ref'],status:['status','--porcelain=v1','--untracked-files=all'],remotes:['remote','-v']}))result.git[name]=(await run('git',args,{cwd:root+'/target',env})).stdout;result.pg=(await run('psql',[target.postgres.databaseUrl,'-X','-A','-t','-c',"SELECT 'planningRuns',count(*) FROM project.ccc_planning_runs UNION ALL SELECT 'tasks',count(*) FROM project.tasks UNION ALL SELECT 'effectTurns',count(*) FROM project.ccc_effect_turns"],{env})).stdout;return result;}
const before=await snapshot();await writeFile(root+'/evidence/refusal-v2-before.json',JSON.stringify(before,null,2)+'\n',{flag:'wx'});
const results=[];
for(const c of cases){const args=['plan','start','--project','proj_64aeb4ef176d4a80','--request-file',root+'/request/spec-request.md','--mode','spec','--budget-profile','standard','--authority-receipt',c.path,'--confirm-authority',invalidConfirmation,'--json'];const at=new Date().toISOString(),started=Date.now();const result=await runInstalledFnProcess({executablePath:runtime.executablePath,args,home:root+'/home',cwd:root+'/target',timeoutMs:15000,parentEnv:env,extraEnv:{DATABASE_URL:target.postgres.databaseUrl,TMPDIR:root+'/tmp'}});const lines=result.stdout.trim().split('\n');const json=lines.length===1?JSON.parse(lines[0]):null;const record={name:c.name,expected:c.expected,command:[runtime.executablePath,...args],at,elapsedMs:Date.now()-started,...result,passed:result.exitCode===1&&json?.kind==='refusal'&&json?.code===c.expected};results.push(record);await writeFile(root+'/evidence/refusal-v2-'+c.name+'.json',JSON.stringify(record,null,2)+'\n',{flag:'wx'});if(!record.passed)throw new Error('refusal failed: '+c.name);}
const after=await snapshot();await writeFile(root+'/evidence/refusal-v2-after.json',JSON.stringify(after,null,2)+'\n',{flag:'wx'});
const unchanged=canonicalCccPrdJson(before)===canonicalCccPrdJson(after);
const report={schema:'ccc-planning.installed-refusal-qualification.v1',runtimeDistManifestSha256:runtime.distManifestSha256,at:new Date().toISOString(),invalidConfirmationIsNotAGrant:true,cases:results,stateUnchanged:unchanged,planningRuns:0,productModelCalls:0,noDaemonStarted:true};
await writeFile(root+'/evidence/installed-refusals-v2.json',JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({passed:results.every(r=>r.passed)&&unchanged,stateUnchanged:unchanged,pg:after.pg,cases:results.map(r=>({name:r.name,code:r.expected,elapsedMs:r.elapsedMs}))}));
if(!unchanged||after.pg!=='planningRuns|0\ntasks|0\neffectTurns|0\n')throw new Error('state changed or nonzero rows');
