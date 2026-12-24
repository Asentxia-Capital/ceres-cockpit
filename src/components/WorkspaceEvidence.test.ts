import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { BridgeSnapshot } from '../bridge/useBridge';
import { frame, health } from '../bridge/fixtures';
import { leasedWorkspaceSnapshot, makeWorkspaceLease } from '../workspaces/lease';
import { WorkspaceDataStatus } from './WorkspaceEvidence';
function snapshot(): BridgeSnapshot {
  return {pill:'Live Bridge',health:health(),state:frame(),ladder:null,plan:null,gate:{closed:false,reasons:[],showLadder:false,showPlan:false},error:null,epoch:'fixture',revision:'1',marketGeneration:'1',asOfUtc:'1000000000',expiresAtUtc:'5000000000',invalidationReason:null,invalidationReasons:[],resnapshotMinRevision:null,authRequired:false,isSynthetic:false,evidenceSources:[],chartPurgeSeq:0,verifiedBars:[],barsProvenance:'committed-storage',connectionGeneration:0,viewConnectionGeneration:0};
}
const render = (snap: BridgeSnapshot, demo=false) => renderToStaticMarkup(createElement(WorkspaceDataStatus,{snap,demo}));
describe('secondary footer admission status',()=>{
  it.each(['expired','reconnecting','coalesced-reconnect'])('withholds a retained GREEN real-mode view after %s',mode=>{
    const raw=snapshot(),lease=makeWorkspaceLease(raw,2000,100);
    // The raw retained receiver still has its frame and GREEN gate.
    if(mode==='reconnecting')raw.pill='Reconnecting';
    if(mode==='coalesced-reconnect')raw.connectionGeneration=1;
    const guarded=leasedWorkspaceSnapshot(raw,lease,mode==='expired'?5000:2001,mode==='expired'?3100:101);
    expect(raw.state).not.toBeNull();expect(raw.gate.closed).toBe(false);
    expect(guarded.state).toBeNull();expect(render(guarded)).toBe('Market data withheld');
  });
  it('distinguishes admitted, synthetic and explicit demo states without rendering prices',()=>{
    const current=snapshot();expect(render(current)).toBe('Admitted bridge view');
    expect(render({...current,isSynthetic:true})).toBe('Offline synthetic');
    expect(render(current,true)).toBe('Market data withheld');
  });
});
