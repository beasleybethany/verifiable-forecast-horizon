// Optional LOCAL SQL test against ephemeral PGlite; synthetic records only.
// Run from a disposable folder containing this file and the SQL, with the
// test-only PGlite package installed. No production connection or writes.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const db=new PGlite();
await db.exec(`CREATE TABLE records(id text,asset text,ticker text,kind text,minute int,window_start timestamptz,
 window_end timestamptz,scheduled_at timestamptz,captured_at timestamptz,missed bool,reference float8,spot float8,
 rules_sha256 text,p_up_baseline float8,inputs jsonb,official_direction text,official_result text,settled_at timestamptz,model_version text);
 CREATE TABLE kalshi_windows(ticker text PRIMARY KEY,series text,asset text,open_time timestamptz,close_time timestamptz,strike float8,rules_sha256 text,result text,yes_direction text,fetched_at timestamptz);
 CREATE TABLE oracle_audit(ticker text,rules_sha256 text,result text,received_at timestamptz);
 CREATE TABLE market_favorite_paper(series text,window_start timestamptz,window_end timestamptz,captured_at timestamptz,skip_reason text,quote_at timestamptz,official_result text,settled_at timestamptz);`);
const start=Date.parse('2027-01-02T10:00:00Z'), cutoff=Date.parse('2027-02-02T10:00:00Z'), hash='a'.repeat(64);
const iso=ms=>new Date(ms).toISOString();
let ids=0;
async function record(asset,w,minute,options={}){
  const at=(options.capturedAt??(w+minute*60000+1000));
  const source=(name)=>({source:name,price:100,eventAt:at-(options.stale&&name==='kraken'?5000:1000),receivedAt:at-500,latencyMs:100});
  const ticker=options.ticker??`KX${asset}15M-${w}`;
  const inputs={sources:[source('coinbase'),source('kraken')],...(options.explicit?{targetReference:{version:'synthetic'}}:{})};
  await db.query(`INSERT INTO records VALUES($1,$2,$3,'prediction',$4,$5,$6,$7,$8,$9,$10,100,$11,$12,$13,'UP','YES',$14,'baseline-gauss')`,
    [`r${++ids}`,asset,ticker,minute,iso(w),iso(w+900000),iso(w+minute*60000),iso(at),options.missed??false,options.reference??100,hash,
      options.missed?null:(options.p??.7),JSON.stringify(inputs),iso(options.settledAt??w+901000)]);
}
async function official(asset,w,options={}){
  const series=`KX${asset}15M`,ticker=`${series}-${w}`;
  await db.query('INSERT INTO kalshi_windows VALUES($1,$2,$3,$4,$5,100,$6,\'yes\',\'UP\',$7)',[ticker,series,asset,iso(w),iso(w+900000),hash,iso(options.fetchedAt??w+901000)]);
  await db.query("INSERT INTO oracle_audit VALUES($1,$2,'YES',$3)",[ticker,hash,iso(options.auditAt??w+902000)]);
}
const w=n=>start+n*900000;
// Good pair, then first label unavailable despite a later eligible/settled mark.
await record('BTC',w(0),3,{p:.6}); await record('BTC',w(0),12,{p:.9}); await official('BTC',w(0));
await record('BTC',w(1),3,{settledAt:cutoff+1000}); await record('BTC',w(1),6); await record('BTC',w(1),12); await official('BTC',w(1));
// Missing 3 -> choose 6. Freshness failure at 3 -> choose 9. Exact target changes block pair.
await record('BTC',w(2),6); await record('BTC',w(2),12); await official('BTC',w(2));
// A mark recorded after cutoff must not change pre-cutoff pair or integrity membership.
await record('BTC',w(2),6,{ticker:'KXBTC15M-late-replay',capturedAt:cutoff+1000,explicit:true});
await record('BTC',w(3),3,{stale:true}); await record('BTC',w(3),9); await record('BTC',w(3),12); await official('BTC',w(3));
await record('BTC',w(4),3); await record('BTC',w(4),12,{reference:101}); await official('BTC',w(4));
// Duplicated marks / mixed ticker / explicit exact target cannot be silently selected.
await record('BTC',w(5),3); await record('BTC',w(5),3,{ticker:'KXBTC15M-other'}); await record('BTC',w(5),12);
await record('DOGE',w(6),3); await record('DOGE',w(6),6,{explicit:true}); await record('DOGE',w(6),12); await official('DOGE',w(6));
await record('DOGE',w(7),3); await record('DOGE',w(7),12); await official('DOGE',w(7));
await record('BTC',w(8),3,{missed:true}); await record('BTC',w(8),12); await official('BTC',w(8));
// Receipt after fixed cutoff -> pair remains selected but unscored.
await record('BTC',w(9),3); await record('BTC',w(9),12); await official('BTC',w(9),{auditAt:cutoff+1000});
// Correct calendar slot but late capture outside cutoff remains recorded-at-export, not captured-by-cutoff.
await record('BTC',cutoff-900000,12,{capturedAt:cutoff+1000});
await db.query("INSERT INTO market_favorite_paper VALUES('KXGOLD15M',$1,$2,$3,NULL,$4,'YES',$5)",[iso(w(0)),iso(w(1)),iso(w(0)+660000),iso(w(0)+659000),iso(w(1)+1000)]);
const sql=await readFile(new URL('./prospective-window-export.sql',import.meta.url),'utf8');
if(Date.now()<cutoff) assert.equal((await db.query(sql)).rows.length,0,'original SQL must refuse pre-cutoff evaluation');
const beforeClock=sql.replace('statement_timestamp() >= end_at',"'2027-02-02 09:59:59+00'::timestamptz >= end_at");
assert.notEqual(sql,beforeClock);
assert.equal((await db.query(beforeClock)).rows.length,0);
// Test-only simulated clock: the sole substitution is the execution-time guard.
const syntheticClock=sql.replace('statement_timestamp() >= end_at',"'2027-02-02 10:00:01+00'::timestamptz >= end_at");
assert.notEqual(sql,syntheticClock);
const result=(await db.query(syntheticClock)).rows;
assert.equal(result.filter(r=>r.record_type==='series_summary').length,21);
const win=(asset,window)=>result.find(r=>r.record_type==='observed_window'&&r.series===`KX${asset}15M`&&new Date(r.window_start).getTime()===window).payload;
assert.deepEqual([win('BTC',w(0)).first_minute,win('BTC',w(0)).pair_y],[3,1]);
assert.deepEqual([win('BTC',w(1)).first_minute,win('BTC',w(1)).prelabel_pair,win('BTC',w(1)).pair_y],[3,true,null]);
assert.deepEqual([win('BTC',w(2)).first_minute,win('BTC',w(3)).first_minute],[6,9]);
assert.deepEqual([win('BTC',w(2)).prelabel_pair,win('BTC',w(2)).ambiguous,win('BTC',w(2)).explicit_target_lineage],[true,false,false]);
assert.equal(win('BTC',w(4)).prelabel_pair,false);
assert.deepEqual([win('BTC',w(5)).first_minute,win('BTC',w(5)).ambiguous],[null,true]);
assert.equal(win('DOGE',w(6)).first_minute,null);
assert.equal(win('DOGE',w(7)).pair_y,1);
assert.deepEqual([win('BTC',w(8)).first_minute,win('BTC',w(8)).prelabel_pair],[12,false]);
assert.deepEqual([win('BTC',w(9)).prelabel_pair,win('BTC',w(9)).pair_y],[true,null]);
assert.equal(win('BTC',cutoff-900000).captured_by_cutoff,false);
const summary=s=>result.find(r=>r.record_type==='series_summary'&&r.series===s).payload;
assert.equal(summary('KXBTC15M').calendar_slots,2976);
assert.equal(summary('KXGOLD15M').favorite_fresh_recorded_settlements,1);
assert.equal(summary('KXGOLD15M').recorded_windows_export,0);
assert.equal(summary('KXADA15M').captured_grid_windows,0);
if(process.argv[2]) await writeFile(process.argv[2],JSON.stringify(result,null,2));
console.log(`synthetic SQL cases passed; ${result.length} summary/window rows`);
await db.close();
