/** Isolated local QA entry. Never imported by App or normal startup. The explicit
 * fixture seed retains a typed original before an actual RPC commit; it never
 * changes server admission or replaces the actual complete publisher/recovery. */
import { createClient } from '@supabase/supabase-js';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { exportExpenseBundleRecovery, restoreExpenseBundleRecovery } from '../../src/integrations/family/expenseBundleRecovery';
import { FamilyPlannerTaskRecovery } from '../../src/integrations/family/FamilyPlannerTaskRecovery';
import { downloadBlob } from '../../src/utils/fileDownload';
import { activateFamilyFrontend } from '../../src/integrations/family/runtime';
import { parseExpenseBundleCommand } from '@family/backend/lib/costs/expenseBundle';
import { parseExpenseBundleReviewOriginal } from '@family/backend/lib/costs/expenseBundleClient';
import { readFamilyExportDocument } from '@family/backend/lib/exports/familyFinancialExport';
import { getSupabaseAnonKey } from '@family/backend/supabase/env';
import { useSyncExternalStore } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { offlineDb } from '../../src/db/offlineDb';
import { TranslationProvider } from '../../src/i18n/TranslationContext';
import { FamilyNewExpenseForm } from '../../src/integrations/family/FamilyNewExpenseForm';
import { currentPlannerBoundaryOwner } from '../../src/integrations/family/plannerBoundaryOwner';
import { FamilyPlannerControllerContext } from '../../src/integrations/family/plannerControllerContext';
import { expenseBundleQueue } from '../../src/integrations/family/expenseBundleOriginal';
import { expenseBundleArchiveSnapshot, preserveExpenseBundleDecision } from '../../src/integrations/family/expenseBundleArchive';
import { useTripStore } from '../../src/store/tripStore';
import { captureWriteSession } from '../../src/sync/writeSession';
import { expensePlannerBrowser as base, expensePlannerBrowserState as current } from './familyExpensePlannerBrowser';

let files: string[], prepared: any, root: Root | undefined;
const boot = base.boot.bind(base);
function desired(total='10.01') {
  const {actor}=current();return {format:'family.expense-aggregate.v1' as const,name:'Owned compound expense',category:'food',currency_code:'USD',total,
    expense_date:null,note:null,reservation_id:null,exchange_rate:'1',split_mode:'equal' as const,
    shares:[{person_id:actor.personId,amount:null}],payers:[{person_id:actor.personId,amount:total}],items:[]};
}
async function rpc(name:string,args:Record<string,unknown>) {
  const {sdk,source}=current();if(source!=='http://127.0.0.1:58071')throw Error('Owned loopback fixture required');
  const result=await sdk.rpc(name,args);if(result.error)throw result.error;return result.data;
}
Object.assign(base,{
  async boot(a:any){activateFamilyFrontend();files=[...a.files].sort();return boot({...a,receipts:true,bundles:true});},
  async bundleState(){const s=await base.state();return {...s,budgets:useTripStore.getState().budgetItems.map(r=>({id:r.id,name:r.name,total:r.total_price,receipts:r.receipts})),uploads:await offlineDb.familyFileUploads.count(),selections:await offlineDb.familyExpenseUploads.count()};},
  async prepareBundle(publication:'direct'|'propose'='direct',total='10.01'){
    const {cohort,selected}=current(),workspace=await cohort.expenseWorkspace!.open(selected),bundle=workspace.bundles;
    if(!bundle)throw Error('Actual bundle workspace required');
    const c=await bundle.observe({expense_id:crypto.randomUUID(),currency_code:'USD',reservation_id:null,file_ids:files});
    const original=bundle.prepare(c,{publication,desired:desired(total)});prepared={original,context:c,workspace:bundle};
    return {operation:original.command.operation_id,expense:original.command.expense_id,admission:c.admission};
  },
  async closedBundleSubmit(){try{await prepared.workspace.submit(prepared.original);return false;}catch{return true;}},
  async preflight(){const {cohort,selected}=current();return (await cohort.expenseWorkspace!.open(selected)).bundles!.preflight({expense_id:crypto.randomUUID(),currency_code:'USD',reservation_id:null,publication:'direct'});},
  async seedBundle(commit=true){
    const {repo,selected}=current(),original=prepared.original;
    await expenseBundleQueue.retain(captureWriteSession(),original,(await repo.views()).ids.register('trip',selected));
    const response=commit?await rpc('save_family_expense_bundle_v1',{p_command:original.command}):null;
    return {operation:original.command.operation_id,expense:original.command.expense_id,proposal:response?.proposal_id};
  },
  async armBundleWithdrawal(operation:string){const owner=captureWriteSession(),before=await expenseBundleArchiveSnapshot(owner),entry=before.entries.find(e=>e.id===operation);
    if(!entry||entry.state!=='proposed')throw Error('Original proposed bundle required');await preserveExpenseBundleDecision(owner,before,entry.row,null);},
  async seedBundleReview(a:any,accept=true,commit=true){
    const {source,selected}=current(),author=createClient(source,getSupabaseAnonKey(),{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
    try{
      const signed=await author.auth.signInWithPassword({email:a.email,password:a.password});if(signed.error)throw signed.error;
      const mfa=await author.auth.mfa.challengeAndVerify({factorId:a.factor,code:a.code});if(mfa.error)throw mfa.error;
      const r=await author.rpc('get_family_expense_bundle_context_v1',{p_trip_id:selected,p_expense_id:crypto.randomUUID(),p_currency_code:'USD',p_reservation_id:null,p_file_ids:files});if(r.error)throw r.error;
      const c=r.data,payload={...desired(),note:accept&&commit?'Approved shared expense note':'Other author private original note',shares:[{person_id:a.person,amount:null}],payers:[]};
      const command=parseExpenseBundleCommand({format:'family.expense-bundle-command.v1',operation_id:crypto.randomUUID(),expense_id:c.expense_id,scope:c.scope,action:'create',publication:'propose',targets:c.targets,observation:c.observation,receipt_files:c.receipt_files,desired:payload});
      const saved=await author.rpc('save_family_expense_bundle_v1',{p_command:command});if(saved.error)throw saved.error;
      return retainReview(saved.data.proposal_id,accept,commit);
    }finally{await author.auth.signOut({scope:'local'});}
  },
  async resolveBundleProposal(proposal:string){return retainReview(proposal,false,true);},
  async bundleProposals(){return rpc('get_family_expense_bundle_proposals_v1',{p_trip_id:current().selected});},
  async showClosedForm(){
    const boundary=currentPlannerBoundaryOwner();if(!boundary?.get())throw Error('Complete planner required');
    root?.unmount();document.getElementById('owned-expense-form')?.remove();const host=document.createElement('div');host.id='owned-expense-form';document.body.appendChild(host);root=createRoot(host);root.render(<ClosedForm/>);
  },
  closeForm(){root?.unmount();root=undefined;document.getElementById('owned-expense-form')?.remove();},
  async bundleHistory(){const s=await base.state();return {expense_bundles:s.domains?.expense_bundles??[],expense_bundle_reviews:s.domains?.expense_bundle_reviews??[]};},
  async downloadBundleHistory(){const owner=captureWriteSession(),target=await recoveryView();const file=await exportExpenseBundleRecovery(owner,target,()=>owner.assertCurrent());file.assertCurrent();downloadBlob(new Blob([file.text],{type:'application/json'}),'owned-bundle-history.json');},
  async restoreBundleHistory(text:string){const owner=captureWriteSession();return restoreExpenseBundleRecovery(owner,await recoveryView(),text,()=>owner.assertCurrent());},
  async seedLargeImport(){
    const bytes=new Uint8Array(17*1024*1024).fill(83);bytes.set(new TextEncoder().encode('%PDF-1.4\nOwned retained source\n'));
    await offlineDb.importFiles.put({jobId:'owned-bundle-portability',fileName:'retained-source.pdf',createdAt:1,blob:new Blob([bytes],{type:'application/pdf'})});
    return {bytes:bytes.length,sha256:await digest(bytes)};
  },
  async preservedState(){return {queue:await offlineDb.mutationQueue.toArray(),history:await(base as any).bundleHistory(),imports:await Promise.all((await offlineDb.importFiles.toArray()).map(async r=>({job:r.jobId,name:r.fileName,bytes:r.blob.size,sha256:await digest(await r.blob.arrayBuffer())})))};},
  showRecovery(){
    const problem=currentPlannerBoundaryOwner()?.getProblem();if(!problem?.taskRecovery)throw Error('Actual startup recovery required');
    root?.unmount();document.getElementById('owned-expense-form')?.remove();const host=document.createElement('div');host.id='owned-expense-form';document.body.appendChild(host);root=createRoot(host);
    root.render(<MemoryRouter><TranslationProvider><FamilyPlannerTaskRecovery problem={problem} recovery={problem.taskRecovery}/></TranslationProvider></MemoryRouter>);
  },
  async parseExport(text:string){const r=readFamilyExportDocument(text);if(!r.exactFinancial||r.schemaVersion!==4)throw Error('Format4 required');return {schema:r.schemaVersion,expenses:r.expenses.length,holds:r.bundleEvidence?.proposalHolds.length,own:r.requesterUserId,exact:r.expenses.some(e=>e.total_minor==='9007199254740993'),privateParents:r.financialTables.expense_proposal_references_v1.every(p=>!('command'in p)&&typeof p.operation_id==='string')};},
  async downloadExport(family:string,job:string){
    const {sdk,source}=current();const response=await sdk.functions.invoke('get-family-export-download',{body:{family_id:family,job_id:job}});if(response.error)throw response.error;
    const d=response.data,u=new URL(d.signed_url);if(u.origin!=='http://proxy:9000'||!u.pathname.startsWith('/storage/v1/object/sign/family-exports/'))throw Error('Owned Storage signer required');
    const downloaded=await fetch(source+u.pathname+u.search,{redirect:'error'});if(!downloaded.ok)throw Error('Signed download refused');
    const bytes=await downloaded.arrayBuffer(),digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');
    if(bytes.byteLength!==d.byte_size||digest!==d.sha256)throw Error('Exact export integrity failed');
    return {bytes:bytes.byteLength,sha256:digest,parsed:await (base as any).parseExport(new TextDecoder().decode(bytes))};
  },
});
function ClosedForm(){
  const boundary=currentPlannerBoundaryOwner()!,publication=useSyncExternalStore(boundary.subscribe,boundary.get,boundary.get),{repo,selected,actor}=current();
  const tripId=repo.knownViews()!.ids.register('trip',selected);
  return <MemoryRouter><TranslationProvider><FamilyPlannerControllerContext.Provider value={{owner:boundary,publication,gov:null as any}}>
    <FamilyNewExpenseForm tripId={tripId} initial={desired()} people={[{id:actor.personId,name:'Owned actor'}]} currencies={[{code:'USD',minorUnit:2}]} onClose={()=> (base as any).closeForm()} onSaved={()=>{throw Error('Closed form unexpectedly saved');}}/>
  </FamilyPlannerControllerContext.Provider></TranslationProvider></MemoryRouter>;
}
async function retainReview(proposal:string,accept:boolean,commit:boolean){
  const {source,selected,repo,cohort}=current(),workspace=(await cohort.expenseWorkspace!.open(selected)).bundles!;
  const detail=await workspace.reviews.detail(proposal);if(detail.admission.dispatch||detail.native_controls)throw Error('Normal bundle review must remain closed');
  const original=parseExpenseBundleReviewOriginal({format:'family.expense-bundle-review-intent.v1',source_url:source,proposal:detail,
    command:{format:'family.expense-bundle-review.v1',operation_id:crypto.randomUUID(),scope:detail.scope,proposal_id:proposal,command_sha256:detail.command_sha256,accept,note:null}});
  await expenseBundleQueue.retain(captureWriteSession(),original,(await repo.views()).ids.register('trip',selected));
  if(commit)await rpc('review_family_expense_bundle_v1',{p_command:original.command});return {operation:original.command.operation_id,proposal};
}

async function digest(bytes:BufferSource){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');}
async function recoveryView(){const {source,selected,actor,repo}=current(),identity=await stayAuthIdentity();return {source_url:source,native_trip:(await repo.views()).ids.register('trip',selected),scope:{version:1 as const,layer:'published' as const,trip_id:selected,family_id:actor.familyId,person_id:actor.personId,user_id:actor.userId,session_id:identity.session_id}};}
