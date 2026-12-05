import { useCallback, useEffect, useRef, useState } from 'react';
import type { useTranslation } from '../../i18n';
import { fileRepo } from '../../repo/fileRepo';
import { currentPlannerFileLifecyclePort } from '../../repo/plannerFileLifecyclePort';
import { useTripStore } from '../../store/tripStore';
import { getApiErrorMessage, type TripFile } from '../../types';
import type { useToast } from '../shared/Toast';
export interface FileTrashOptions { tripId:number;t:ReturnType<typeof useTranslation>['t'];toast:ReturnType<typeof useToast>;onRestored:()=>void;open?:boolean; }
type State={tripId:number;files:TripFile[];loading:boolean;error:string|null};
/** Desktop and phone share truthful errors and one complete retained Trash view. */
export function useFileTrash({tripId,t,toast,onRestored,open}:FileTrashOptions){
 const [state,setState]=useState<State>({tripId,files:[],loading:false,error:null});
 const lifetime=useRef({epoch:0,mounted:true,tripId});
 const snapshot=useTripStore(s=>s.familyFileWorkspace),visibleTrip=useTripStore(s=>s.trip?.id);
 useEffect(()=>{const owner=lifetime.current;owner.mounted=true;owner.tripId=tripId;owner.epoch++;return()=>{owner.mounted=false;owner.epoch++;};},[tripId]);
 const retained=currentPlannerFileLifecyclePort()!==null;
 const files=retained?(snapshot&&String(visibleTrip)===String(tripId)?snapshot.trash:[]):state.tripId===tripId?state.files:[];
 const loading=state.tripId===tripId&&state.loading,error=state.tripId===tripId?state.error:null;
 const load=useCallback(async()=>{
  const owner=lifetime.current,version=++owner.epoch;setState(previous=>({tripId,files:previous.tripId===tripId?previous.files:[],loading:true,error:null}));
  const current=()=>owner.mounted&&owner.epoch===version&&owner.tripId===tripId;
  try{const data=await fileRepo.listTrash(tripId);if(current())setState({tripId,files:data.files??[],loading:false,error:null});}
  catch{if(current())setState(previous=>({tripId,files:previous.tripId===tripId?previous.files:[],loading:false,error:'Trash could not be loaded. Reconnect and retry.'}));}
 },[tripId]);
 useEffect(()=>{const owner=lifetime.current;if(open)void load();return()=>{owner.epoch++;};},[open,load]);
 const refreshRetained=()=>setState(previous=>({...previous,tripId,error:null,loading:false}));
 const restore=async(fileId:number)=>{const port=currentPlannerFileLifecyclePort();try{await fileRepo.restore(tripId,fileId,files.find(f=>f.id===fileId));if(port)refreshRetained();else{setState(previous=>({...previous,files:previous.files.filter(f=>f.id!==fileId)}));onRestored();}toast.success(port?'Restore request confirmed. Current files updated.':t('files.toast.restored'));}catch(e){toast.error(port?getApiErrorMessage(e,'Restore could not be confirmed.'):t('files.toast.restoreError'));}};
 const permanentDelete=async(fileId:number,prepared?:()=>Promise<void>)=>{const port=currentPlannerFileLifecyclePort();try{if(prepared)await prepared();else await fileRepo.permanentDelete(tripId,fileId);if(port)refreshRetained();else setState(previous=>({...previous,files:previous.files.filter(f=>f.id!==fileId)}));toast.success(port?'Deletion requested. The original stays in Trash until cleanup is confirmed.':t('files.toast.deleted'));}catch(e){if(port)refreshRetained();toast.error(port?getApiErrorMessage(e,'Deletion request could not be confirmed.'):t('files.toast.deleteError'));}};
 const emptyTrash=async(prepared?:()=>Promise<void>)=>{const port=currentPlannerFileLifecyclePort();try{if(prepared)await prepared();else await fileRepo.emptyTrash(tripId);if(port)refreshRetained();else setState(previous=>({...previous,files:[]}));toast.success(port?'Deletion requests confirmed. Cleanup is separate.':t('files.toast.trashEmptied'));}catch(e){if(port)refreshRetained();toast.error(port?getApiErrorMessage(e,'The original selection is retained.'):t('files.toast.deleteError'));}};
 const preparePermanentDelete=async(fileId:number)=>{const port=currentPlannerFileLifecyclePort();const run=port?await port.prepareChange(tripId,[fileId],'purge'):undefined;return()=>permanentDelete(fileId,run);};
 const prepareEmptyTrash=async()=>{const port=currentPlannerFileLifecyclePort();if(port&&(snapshot!==useTripStore.getState().familyFileWorkspace||files!==snapshot?.trash))throw Error('Reload Trash before confirming this selection.');const run=port?await port.prepareChange(tripId,files.map(f=>f.id),'purge'):undefined;return()=>emptyTrash(run);};
 return {files,loading,error,load,restore,permanentDelete,emptyTrash,preparePermanentDelete,prepareEmptyTrash,retained};
}
