import { execFile as exec } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { beginCccCampaignProofAttemptDispatch, canonicalCccPrdJson, drizzleSql as sql, importCccPrdBundle,
  inspectCccPrdProductStatus, reserveCccCampaignProofAttempt, settleCccCampaignProofAttempt,
  type CccPrdProofV2, type SettleCccCampaignProofAttemptInput, type SupervisedChild, type WorkflowIrNode } from "@fusion/core";
import { admitCccPrdImportTestProductBundle, createCccPrdImportTestProductBundle,
  createCccPrdImportTestProductExecutionPolicy, rehashCccPrdImportTestBundle } from "../../../core/src/__test-utils__/ccc-prd-import-fixture.js";
import { createSharedPgTaskStoreTestHarness, pgDescribe } from "../../../core/src/__test-utils__/pg-test-harness.js";
import { TASK_BIN } from "../../../core/src/__test-utils__/proof-host-tools.js";
import { createCccCampaignProofSuiteHandler } from "../ccc-campaign-proof-execution.js";
import { runCccSemanticProofSandboxedProcess } from "../ccc-campaign-proof-sandbox.js";
import { applyCccCampaignOperatorControl } from "../ccc-campaign-operator-control.js";
import { processDueWorkflowWorkItem, stopOwnedCccPlanningBuild } from "../workflow-work-processor.js";
import type { WorkflowTaskRuntime } from "../workflow-task-runtime.js";

const execFile=promisify(exec);
const FAR="2999-01-01T00:00:00.000Z";
const sha="a".repeat(64);
const git=async(root:string,...args:string[])=>(await execFile("git",["-C",root,...args])).stdout.trim();
pgDescribe("semantic proof cancellation custody (PostgreSQL)",()=>{
  const h=createSharedPgTaskStoreTestHarness({prefix:"fusion_proof_cancel"});
  beforeAll(h.beforeAll); beforeEach(h.beforeEach); afterEach(h.afterEach); afterAll(h.afterAll);
  async function fixture(suffix:string){
    const legacy=createCccPrdImportTestProductBundle(h.rootDir(),suffix);
    const {bundle,semanticProofToolchainPaths}=await admitCccPrdImportTestProductBundle(rehashCccPrdImportTestBundle({
      ...legacy,bounds:{...legacy.bounds,maxDurationMs:60_000}}),suffix);
    const imported=await importCccPrdBundle({bundle,semanticProofToolchainPaths,idempotencyKey:suffix,store:h.store(),layer:h.layer(),
      rootDir:h.rootDir(),executionPolicy:createCccPrdImportTestProductExecutionPolicy(bundle)});
    const product=(await inspectCccPrdProductStatus({layer:h.layer(),rootDir:h.rootDir(),idempotencyKey:suffix}))!;
    const workItem=product.workItems[0]!;
    const semanticTask=bundle.tasks.find(task=>task.proofIds.some(id=>bundle.proofs.some(proof=>proof.id===id&&proof.phases.includes("task"))))!;
    const rows=await h.layer().db.execute(sql`SELECT native_id FROM project.ccc_prd_import_entities WHERE import_id=${imported.importId}
      AND entity_type='task' AND entity_id=${semanticTask.id}`) as unknown as {native_id:string}[];
    const taskId=rows[0]!.native_id; const proof=bundle.proofs.find(p=>semanticTask.proofIds.includes(p.id)&&p.phases.includes("task"))!;
    const workflowFence={workItemId:workItem.id,runId:workItem.runId,originTaskId:workItem.taskId,attempt:1,leaseOwner:"cancel-owner"};
    const activate=()=>h.store().transitionWorkflowWorkItem(workItem.id,"running",{expectedState:"runnable",attempt:1,
      leaseOwner:workflowFence.leaseOwner,leaseExpiresAt:FAR});
    async function reserve(){
      const attempt=await reserveCccCampaignProofAttempt({layer:h.layer(),rootDir:h.rootDir(),taskId,proofId:proof.id,
        attemptContractVersion:"v2",phase:"task",sourceCommit:bundle.targetRepository.baseCommit,
        sourceTree:await git(h.rootDir(),"rev-parse","HEAD^{tree}"),workItemFence:workflowFence,
        verifierClosureSha256:proof.admission.verifierClosureSha256,candidateInputsSha256:proof.admission.candidateInputsSha256,
        executionToolchainSha256:proof.admission.executionToolchainSha256});
      await beginCccCampaignProofAttemptDispatch({layer:h.layer(),attemptKey:attempt.attemptKey,controllerToken:attempt.controllerToken});
      return attempt;
    }
    const attempts=()=>h.layer().db.execute(sql`SELECT attempt_key,state,source_commit,terminal_envelope FROM project.ccc_campaign_proof_attempts
      WHERE import_id=${imported.importId} ORDER BY created_at,attempt_key`) as unknown as Promise<{attempt_key:string;state:string;source_commit:string;terminal_envelope:unknown}[]>;
    const envelope=(attempt:Awaited<ReturnType<typeof reserve>>)=>({schema:"ccc-prd.proof-terminal-envelope.v2",kind:"execution_refused",code:"killed",
      proofId:proof.id,phase:"task",sourceCommit:attempt.sourceCommit,sourceTree:attempt.sourceTree,exitCode:null,durationMs:1,
      stdoutSha256:sha,stderrSha256:sha,changedPathsSha256:sha,stdoutTail:"",stderrTail:"",timedOut:false,killed:true,warnings:[]} as const);
    return {bundle,product,workItem,taskId,semanticTask,proof,workflowFence,activate,reserve,attempts,envelope};
  }
  it("refuses a cancellation settlement after lease takeover without changing unknown proof custody",async()=>{
    const f=await fixture("cancel-stale"); await f.activate(); const attempt=await f.reserve();
    await h.layer().db.execute(sql`UPDATE project.workflow_work_items SET lease_owner='new-owner' WHERE id=${f.workItem.id}`);
    await expect(settleCccCampaignProofAttempt({layer:h.layer(),attemptKey:attempt.attemptKey,controllerToken:attempt.controllerToken,
      workflowFence:f.workflowFence,terminalEnvelope:f.envelope(attempt)})).rejects.toThrow(/workflow.*fence/iu);
    expect(await f.attempts()).toMatchObject([{state:"dispatched_unknown",terminal_envelope:null}]);
  });
  it("waits for the native anchor lock then refuses a takeover committed during settlement",async()=>{
    const f=await fixture("cancel-race"); await f.activate(); const attempt=await f.reserve();
    let release!:()=>void; const barrier=new Promise<void>(resolve=>{release=resolve;});
    let locked!:()=>void; const acquired=new Promise<void>(resolve=>{locked=resolve;});
    const takeover=h.layer().transactionImmediate(async tx=>{
      await tx.execute(sql`UPDATE project.workflow_work_items SET lease_owner='new-owner' WHERE id=${f.workItem.id}`);
      locked(); await barrier;
    });
    await acquired; let pid=0; let started!:()=>void; const entered=new Promise<void>(resolve=>{started=resolve;});
    let completed=false;
    const settlement=h.layer().transactionImmediate(async tx=>{
      const rows=await tx.execute(sql`SELECT pg_backend_pid() AS pid`) as unknown as {pid:number}[]; pid=rows[0]!.pid; started();
      return settleCccCampaignProofAttempt({layer:h.layer(),tx,attemptKey:attempt.attemptKey,controllerToken:attempt.controllerToken,
        workflowFence:f.workflowFence,terminalEnvelope:f.envelope(attempt)});
    }).then(value=>{completed=true;return value;},error=>{completed=true;throw error;});
    const observed=settlement.catch((error:unknown)=>error); await entered;
    let waiting=false;
    try{
      for(let n=0;n<20&&!completed;n++){
        const rows=await h.adminDb().execute(sql`SELECT wait_event_type FROM pg_stat_activity WHERE pid=${pid}`) as unknown as {wait_event_type:string|null}[];
        if(rows[0]?.wait_event_type==="Lock"){waiting=true;break;}
        await new Promise(resolve=>setTimeout(resolve,10));
      }
    }finally{release();await takeover;}
    const result=await observed;
    expect(waiting).toBe(true); expect(result).toBeInstanceOf(Error); expect(String(result)).toMatch(/workflow.*fence/iu);
    expect(await f.attempts()).toMatchObject([{state:"dispatched_unknown",terminal_envelope:null}]);
  });
  it("samples late cancellation after blocked custody reads and stores only a nonpassing terminal envelope",async()=>{
    const f=await fixture("cancel-late");await f.activate();const attempt=await f.reserve();const controller=new AbortController();
    const evidence={schema:"ccc-prd.proof-evidence.v2",proofId:f.proof.id,phase:"task",sourceCommit:attempt.sourceCommit,sourceTree:attempt.sourceTree,
      passed:true,clauseResults:f.proof.clauseIds.map(clauseId=>({clauseId,passed:true})),
      positiveCaseResults:f.proof.positiveCases.map(c=>({caseId:c.id,passed:true})),negativeControlResults:f.proof.negativeControls.map(c=>({controlId:c.id,passed:true}))} as const;
    const terminalEnvelope={...f.envelope(attempt),kind:"verified",passed:true,evidence,
      evidenceSha256:createHash("sha256").update(canonicalCccPrdJson(evidence)).digest("hex"),exitCode:0,killed:false} as const;
    const {code:_code,...verified}=terminalEnvelope;
    let release!:()=>void;const barrier=new Promise<void>(resolve=>{release=resolve;});
    let locked!:()=>void;const acquired=new Promise<void>(resolve=>{locked=resolve;});
    const custodyLock=h.layer().transactionImmediate(async tx=>{
      await tx.execute(sql`LOCK TABLE project.ccc_prd_imports IN ACCESS EXCLUSIVE MODE`);locked();await barrier;
    });await acquired;
    let pid=0;let started!:()=>void;const entered=new Promise<void>(resolve=>{started=resolve;});
    const pending=h.layer().transactionImmediate(async tx=>{
      const rows=await tx.execute(sql`SELECT pg_backend_pid() AS pid`) as unknown as {pid:number}[];pid=rows[0]!.pid;started();
      return settleCccCampaignProofAttempt({layer:h.layer(),tx,attemptKey:attempt.attemptKey,controllerToken:attempt.controllerToken,
        workflowFence:f.workflowFence,signal:controller.signal,terminalEnvelope:verified});
    });const observed=pending.catch((error:unknown)=>error);await entered;let waiting=false;
    try{
      for(let n=0;n<20;n++){
        const rows=await h.adminDb().execute(sql`SELECT wait_event_type FROM pg_stat_activity WHERE pid=${pid}`) as unknown as {wait_event_type:string|null}[];
        if(rows[0]?.wait_event_type==="Lock"){waiting=true;break;}await new Promise(resolve=>setTimeout(resolve,10));
      }
      controller.abort(new Error("operator pause during custody read"));
    }finally{release();await custodyLock;}
    const result=await observed;expect(waiting).toBe(true);
    expect(result).toMatchObject({state:"proved_failed",terminalEnvelope:{kind:"execution_refused",code:"sandbox_refused"},result:{success:false}});
    expect(result).not.toHaveProperty("proofEvidence");
    const stored=result as Awaited<ReturnType<typeof settleCccCampaignProofAttempt>>;
    expect(stored.terminalEnvelopeSha256).toBe(createHash("sha256").update(canonicalCccPrdJson(stored.terminalEnvelope)).digest("hex"));
    expect(await f.attempts()).toMatchObject([{state:"proved_failed",terminal_envelope:{kind:"execution_refused"}}]);
  });
  it("flushes native cancellation before pause and resumes without duplicate proof dispatch then proves a repaired source",async()=>{
    const f=await fixture("cancel-resume"); const store=h.store();
    const worktree=join(h.rootDir(),".fusion","cancel-proof-worktree");
    await git(h.rootDir(),"worktree","add","-b","cancel-proof",worktree,f.bundle.targetRepository.baseCommit);
    const candidate=f.proof.candidateInputs[0]!;
    const commit=async(value:string)=>{
      await mkdir(dirname(join(worktree,candidate)),{recursive:true}); await writeFile(join(worktree,candidate),value);
      await git(worktree,"add","--",candidate); await git(worktree,"commit","-m","test: owned proof candidate");
    };
    const nativeTask={...await store.getTask(f.taskId),worktree,branch:"cancel-proof",baseCommitSha:f.bundle.targetRepository.baseCommit};
    await commit("first candidate\n"); let repairOnReplay=false; let dispatches=0; let sleeperPid=0; let child:SupervisedChild|undefined;
    const trace:string[]=[]; let ready!:()=>void; const sleeping=new Promise<void>(resolve=>{ready=resolve;});
    const handler=createCccCampaignProofSuiteHandler({rootDir:h.rootDir(),store:{
      getTask:async(id:string)=>id===f.taskId?nativeTask:store.getTask(id),
      getCccCampaignContextForTask:(id:string)=>store.getCccCampaignContextForTask(id),getAsyncLayer:()=>h.layer(),
      assertCccCampaignWorkflowLeaseFence:input=>store.assertCccCampaignWorkflowLeaseFence(input),
    },semanticProofAttempts:{reserve:reserveCccCampaignProofAttempt,begin:beginCccCampaignProofAttemptDispatch,
      settle:async input=>{const result=await settleCccCampaignProofAttempt(input);trace.push(`terminal:${result.state}`);return result;}},
    materializeSemanticProof:async({outputRoot,sourceCommit})=>{
      const proofRoot=join(outputRoot,"proof"); const scratchRoot=join(outputRoot,"scratch"); await mkdir(proofRoot);await mkdir(scratchRoot);
      const evidence={schema:"ccc-prd.proof-evidence.v2",proofId:f.proof.id,passed:true,
        clauseResults:f.proof.clauseIds.map(clauseId=>({clauseId,passed:true})),
        positiveCaseResults:f.proof.positiveCases.map(c=>({caseId:c.id,passed:true})),
        negativeControlResults:f.proof.negativeControls.map(c=>({controlId:c.id,passed:true}))};
      await writeFile(join(proofRoot,"proof.mjs"),repairOnReplay
        ? `console.log(${JSON.stringify(canonicalCccPrdJson({...evidence,phase:"task",sourceCommit,sourceTree:await git(worktree,"rev-parse","HEAD^{tree}")}))});\n`
        : "process.on('SIGTERM',()=>{});console.log('PROOF_SLEEPING:'+process.pid);await new Promise(resolve=>setTimeout(resolve,10000));\n");
      return {proofRoot,scratchRoot,taskTarget:"verify:cancel",taskArgv:["proof.mjs"],
        closureSha256:f.proof.admission.verifierClosureSha256,candidateInputsSha256:f.proof.admission.candidateInputsSha256,
        sealedToolchain:{taskExecutable:TASK_BIN,nodeExecutable:process.execPath,proofHostExecutable:process.execPath},
        sealedExecutionToolchain:{...f.proof.executionToolchain,task:{...f.proof.executionToolchain.task,executablePath:TASK_BIN},
          node:{...f.proof.executionToolchain.node,executablePath:process.execPath}}};
    },verifySemanticProofToolchain:async()=>{},preflightSemanticProofSandbox:async()=>{},
    runSemanticProofSandbox:async input=>{
      dispatches++;
      return runCccSemanticProofSandboxedProcess({...input,executable:process.execPath,onSpawn:owned=>{
        child=owned;void owned.waitExit().then(()=>{trace.push("native-exit");});
        owned.child.stdout?.on("data",chunk=>{const pid=/PROOF_SLEEPING:(\d+)/u.exec(String(chunk));if(pid){sleeperPid=Number(pid[1]);ready();}});
      }});
    }});
    const node={id:"cancel-proof",kind:"gate",config:{cccProofGate:true,cccProofPhase:"task",cccProofIds:[f.proof.id],
      cccPrdTaskId:f.semanticTask.id,cccNativeTaskId:f.taskId}} as WorkflowIrNode;
    let replayedFailure=false;
    const runtime={run:async(task:unknown,_settings:unknown,invocation:{signal:AbortSignal;workItemFence:unknown})=>{
      const context={task:nativeTask,settings:{verificationCommandTimeoutMs:30_000},context:{},signal:invocation.signal,
        execution:{originTaskId:f.workItem.taskId,semanticTaskId:f.semanticTask.id,nativeTaskId:f.taskId,semanticTask:nativeTask,
          runId:f.workItem.runId,executionFence:invocation.workItemFence}};
      let result=await handler(node,context as never);
      if(repairOnReplay){
        expect(result).toMatchObject({outcome:"failure",value:`ccc-proof-failed:${f.proof.id}`});replayedFailure=true;expect(dispatches).toBe(1);
        await commit("repaired candidate\n");result=await handler(node,context as never);
      }
      return {disposition:result.outcome==="success"?"completed":"failed",outcome:result.outcome,visitedNodeIds:[node.id],context:{},reason:result.value};
    }} as unknown as WorkflowTaskRuntime;
    const transition=store.transitionWorkflowWorkItem.bind(store);
    vi.spyOn(store,"transitionWorkflowWorkItem").mockImplementation(async(id,state,patch)=>{
      if(state==="held"){
        expect(await f.attempts()).toMatchObject([{state:"proved_failed",terminal_envelope:{kind:"execution_refused",code:"killed"}}]);
        expect(()=>process.kill(child!.pid!,0)).toThrow();expect(()=>process.kill(sleeperPid,0)).toThrow();trace.push("held-write");
      }
      return transition(id,state,patch);
    });
    try{
      const running=processDueWorkflowWorkItem(store,runtime,undefined,{leaseOwner:"cancel-owner",leaseDurationMs:60_000,campaignRequired:true}).catch((error:unknown)=>error);
      await sleeping;
      expect(await stopOwnedCccPlanningBuild(store,{workItemId:f.workItem.id,request:"pause"})).toBe(true);
      await running;
      expect(await store.getWorkflowWorkItem(f.workItem.id)).toMatchObject({state:"held",attempt:1,leaseOwner:null});
      expect(trace.indexOf("native-exit")).toBeLessThan(trace.indexOf("terminal:proved_failed"));
      expect(trace.indexOf("terminal:proved_failed")).toBeLessThan(trace.indexOf("held-write"));
      repairOnReplay=true;
      const product=(await inspectCccPrdProductStatus({layer:h.layer(),rootDir:h.rootDir(),idempotencyKey:"cancel-resume"}))!;
      await applyCccCampaignOperatorControl({store,status:product,action:"resume"});
      const resumed=await processDueWorkflowWorkItem(store,runtime,undefined,{leaseOwner:"cancel-owner",leaseDurationMs:60_000,campaignRequired:true});
      expect(resumed.runtime).toMatchObject({disposition:"completed",outcome:"success"});expect(replayedFailure).toBe(true);expect(dispatches).toBe(2);
      const attempts=await f.attempts();expect(attempts.map(a=>a.state).sort()).toEqual(["committed","proved_failed"]);
      expect(new Set(attempts.map(a=>a.attempt_key)).size).toBe(2);expect(new Set(attempts.map(a=>a.source_commit)).size).toBe(2);
      expect(await store.getWorkflowWorkItem(f.workItem.id)).toMatchObject({state:"succeeded",attempt:1});
    }finally{vi.restoreAllMocks();await git(h.rootDir(),"worktree","remove",worktree);}
  });
});
