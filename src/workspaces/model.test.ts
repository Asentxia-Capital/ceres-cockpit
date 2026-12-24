import { describe, expect, it } from 'vitest';
import { frame, health } from '../bridge/fixtures';
import type { BridgeSnapshot } from '../bridge/useBridge';
import type { OhlcvBarV2 } from '../bridge/v2';
import { nsLabel, reviewWindow, scannerRow, viewAge, workspaceEvidence, workspaceRoute, workspaceUrl } from './model';
function snapshot(patch: Partial<BridgeSnapshot> = {}): BridgeSnapshot {
  return {pill:'Live Bridge',health:health(),state:frame(),ladder:null,plan:null,gate:{closed:false,reasons:[],showLadder:false,showPlan:false},error:null,epoch:'epoch:fixture',revision:'1',marketGeneration:'1',asOfUtc:'1760000000000000000',expiresAtUtc:null,invalidationReason:null,invalidationReasons:[],resnapshotMinRevision:null,authRequired:false,isSynthetic:true,evidenceSources:['synthetic-live'],chartPurgeSeq:0,verifiedBars:[bar(0)],barsProvenance:'committed-storage',...patch};
}
function bar(index: number): OhlcvBarV2 { return {schema_version:'2.0.0',bar_id:`bar:${index}`,start_time_utc:String(1000000000+index*300000000000),end_time_utc:String(301000000000+index*300000000000),available_time_utc:'999999999999999',open:'100',high:'102',low:'99',close:String(101+index),volume:'0',source:'synthetic-live'}; }

describe('secondary workspace authority projection',()=>{
  it.each(['gate','auth','health','frame','symbol','demo'])('withholds all prices and bars for %s',caseName=>{
    const snap=snapshot();
    if(caseName==='gate')snap.gate={...snap.gate,closed:true};
    if(caseName==='auth')snap.authRequired=true;
    if(caseName==='health')snap.health=health('RED');
    if(caseName==='frame')snap.state=frame({sentinel:'RED'});
    if(caseName==='symbol')snap.state=frame({market_state:{...frame().market_state!,primary_symbol:'SPY'}});
    expect(workspaceEvidence(snap,caseName==='demo').frame).toBeNull();
    expect(workspaceEvidence(snap,caseName==='demo').bars).toEqual([]);
    expect(scannerRow(snap,caseName==='demo',Date.now())).toBeNull();
  });
  it('requires committed provenance for review and never substitutes diagnostic bars',()=>{
    const snap=snapshot({barsProvenance:'none'});
    expect(workspaceEvidence(snap,false).frame).not.toBeNull();
    expect(workspaceEvidence(snap,false).bars).toEqual([]);
  });
  it('changes review scope on epoch, generation and purge boundaries',()=>{
    const scope=workspaceEvidence(snapshot(),false).scope;
    for(const patch of [{epoch:'new'},{marketGeneration:'2'},{chartPurgeSeq:1}])expect(workspaceEvidence(snapshot(patch),false).scope).not.toBe(scope);
  });
  it('selects the absolute nearest barrier, not the first resistance',()=>{
    const snap=snapshot();snap.state=frame({spx_price:'100',levels:{swings:[],orb_high:'110',orb_low:'99.999999999999999999',orb_width:'10.000000000000000001',noise_upper:null,noise_lower:null,prior_day:null}});
    const row=scannerRow(snap,false,Date.now())!;
    expect(row.nearest?.side).toBe('support');expect(row.nearest?.distance).toBe('-0.000000000000000001');expect(row.change).toBeNull();
  });
  it('uses only an admitted prior close for exact signed point change',()=>{expect(scannerRow(snapshot(),false,0)?.change).toBe('+1.25');});
});
describe('review cursor boundaries',()=>{
  const bars=Array.from({length:100},(_,index)=>bar(index));
  it('never reveals future bar values and bounds rendered rows to20',()=>{
    expect(reviewWindow(bars,0).map(value=>value.bar_id)).toEqual(['bar:0']);
    const rows=reviewWindow(bars,35);expect(rows).toHaveLength(20);expect(rows[0]?.bar_id).toBe('bar:16');expect(rows.at(-1)?.bar_id).toBe('bar:35');expect(rows.some(value=>value.bar_id==='bar:36')).toBe(false);
  });
  it.each([-1,0.5,100,Infinity,NaN])('rejects invalid cursor %s',cursor=>expect(reviewWindow(bars,cursor)).toEqual([]));
});
describe('local UI routes and truthful clocks',()=>{
  it('accepts only workspace choices and no symbol, endpoint or credential transport',()=>{
    expect(workspaceRoute('?workspace=scanner&secondary=1&symbol=SPY&endpoint=https://example.com')).toEqual({workspace:'Scanner',secondary:true});
    expect(workspaceRoute('?workspace=https://example.com')).toEqual({workspace:'Desk',secondary:false});
    expect(workspaceUrl('Research',true)).toBe('/?workspace=research&secondary=1');
  });
  it('labels fixture clocks without pretending they are current market ticks',()=>{
    expect(viewAge('1760000000000000000',true,Date.now())).toBe('Fixture timeline');
    expect(viewAge('1000000000',false,4000)).toBe('3s');
    expect(viewAge('5000000000',false,4000)).toBe('Clock mismatch');
    expect(viewAge(null,false,0)).toBe('Unavailable');
    expect(nsLabel('not-a-clock')).toBe('Unavailable');
    expect(nsLabel('1000000000')).toBe('1970-01-01T00:00:01.000Z');
  });
});
