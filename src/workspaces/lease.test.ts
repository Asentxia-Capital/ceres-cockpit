import { describe, expect, it } from 'vitest';
import type { BridgeSnapshot } from '../bridge/useBridge';
import { health, frame } from '../bridge/fixtures';
import { advanceWorkspaceLease, leasedWorkspaceSnapshot, makeWorkspaceLease, leaseRemaining } from './lease';
function snap(patch: Partial<BridgeSnapshot>={}): BridgeSnapshot {
  return {pill:'Live Bridge',health:health(),state:frame(),ladder:null,plan:null,gate:{closed:false,showLadder:false,showPlan:false,reasons:[]},error:null,epoch:'epoch:fixture',revision:'1',marketGeneration:'1',asOfUtc:'1000000000',expiresAtUtc:'5000000000',invalidationReason:null,invalidationReasons:[],resnapshotMinRevision:null,authRequired:false,isSynthetic:false,evidenceSources:[],chartPurgeSeq:0,verifiedBars:[],barsProvenance:'committed-storage',...patch};
}
describe('per-window workspace expiry and disconnect boundaries',()=>{
  it('withholds immediately on socket close even when a GREEN frame was retained',()=>{
    const current=snap(),lease=makeWorkspaceLease(current,2000,100)!;
    expect(leasedWorkspaceSnapshot({...current,pill:'Reconnecting'},lease,2001,101).state).toBeNull();
    expect(leasedWorkspaceSnapshot({...current,pill:'Bridge Offline'},lease,2001,101).verifiedBars).toEqual([]);
  });
  it('expires a silent apparently open connection at the earlier real or monotonic deadline',()=>{
    const current=snap(),lease=makeWorkspaceLease(current,2000,100)!;
    expect(leaseRemaining(lease,2000,100)).toBe(3000);
    expect(leasedWorkspaceSnapshot(current,lease,4999,3099).state).not.toBeNull();
    expect(leasedWorkspaceSnapshot(current,lease,5000,3100).state).toBeNull();
    expect(leasedWorkspaceSnapshot(current,lease,0,3100).state).toBeNull();
  });
  it('uses a bounded relative synthetic lease without pretending fixture dates are real',()=>{
    const current=snap({isSynthetic:true}),lease=makeWorkspaceLease(current,9999999999999,100)!;
    expect(leaseRemaining(lease,9999999999999,100)).toBe(4000);
    expect(leasedWorkspaceSnapshot(current,lease,9999999999999,4100).state).toBeNull();
    expect(leasedWorkspaceSnapshot(current,lease,9999999999999,400).state).not.toBeNull();
  });
  it('does not renew an expired view merely because it reconnects; a new verified key is required',()=>{
    const current=snap({isSynthetic:true}),lease=makeWorkspaceLease(current,0,0)!;
    expect(leasedWorkspaceSnapshot(current,lease,0,5000).state).toBeNull();
    const replacement=snap({isSynthetic:true,revision:'2'});
    expect(leasedWorkspaceSnapshot(replacement,lease,0,1000).state).toBeNull();
    const fresh=makeWorkspaceLease(replacement,0,5000)!;
    expect(leasedWorkspaceSnapshot(replacement,fresh,0,5001).state).not.toBeNull();
  });
  it.each([null,'not-a-clock','1000000000','999999999'])('refuses missing, malformed or nonadvancing deadline %s',expiresAtUtc=>expect(makeWorkspaceLease(snap({expiresAtUtc}),2000,0)).toBeNull());
  it('refuses an expired real view and a future real view clock',()=>{
    expect(makeWorkspaceLease(snap(),6000,0)).toBeNull();
    expect(makeWorkspaceLease(snap(),500,0)).toBeNull();
  });
});


describe('connection fence requires new admitted evidence after a close',()=>{
  it('does not redisplay an old still-unexpired frame merely because a socket opened',()=>{
    const current=snap({isSynthetic:true});
    let state=advanceWorkspaceLease(null,current,0,0);
    state=advanceWorkspaceLease(state,{...current,pill:'Reconnecting'},0,100);
    state=advanceWorkspaceLease(state,current,0,200);
    expect(state.blocked).toBe(true);
    expect(leasedWorkspaceSnapshot(current,state.blocked?null:state.lease,0,200).state).toBeNull();
    const fresh={...current,revision:'2'};
    state=advanceWorkspaceLease(state,fresh,0,300);
    expect(state.blocked).toBe(false);
    expect(leasedWorkspaceSnapshot(fresh,state.lease,0,300).state).not.toBeNull();
  });
  it('allows the initial HTTP view to finish its first connection without treating startup as a disconnect',()=>{
    const initial=snap({isSynthetic:true,pill:'Reconnecting'});
    let state=advanceWorkspaceLease(null,initial,0,0);
    state=advanceWorkspaceLease(state,{...initial,pill:'Live Bridge'},0,100);
    expect(state.blocked).toBe(false);expect(state.connected).toBe(true);
  });
});
