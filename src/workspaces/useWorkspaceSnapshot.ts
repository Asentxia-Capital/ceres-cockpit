import { useEffect, useState } from 'react';
import type { BridgeSnapshot } from '../bridge/useBridge';
import { advanceWorkspaceLease, leasedWorkspaceSnapshot, leaseRemaining } from './lease';
/** A lease belongs to this window, not to a research tab or a history array. */
export function useWorkspaceSnapshot(snap: BridgeSnapshot): BridgeSnapshot {
  const [state,setState]=useState(()=>advanceWorkspaceLease(null,snap,Date.now(),performance.now()));
  const [tick,setTick]=useState(0);
  const next=advanceWorkspaceLease(state,snap,Date.now(),performance.now());
  if (next!==state) setState(next);
  useEffect(()=>{
    const wake=()=>setTick(value=>value+1);
    const remaining=leaseRemaining(state.lease,Date.now(),performance.now());
    const timer=remaining>0?setTimeout(wake,Math.min(remaining+1,2147483647)):null;
    window.addEventListener('focus',wake);document.addEventListener('visibilitychange',wake);
    return ()=>{if(timer!==null)clearTimeout(timer);window.removeEventListener('focus',wake);document.removeEventListener('visibilitychange',wake);};
  },[state,tick]);
  return leasedWorkspaceSnapshot(snap,next.blocked?null:next.lease,Date.now(),performance.now());
}
