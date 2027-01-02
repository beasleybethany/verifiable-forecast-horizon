// LOCAL disposable PostgreSQL-compatible PGlite fixture. No production connection.
// Validate index shape, unchanged result sets and query plans, NOT concurrent
// production lock behavior. The test uses the same physical B-tree with ordinary
// CREATE INDEX because the fixture has one isolated session and no live writers.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const db=new PGlite();
await db.exec(`CREATE TABLE public.records(
 id uuid PRIMARY KEY,asset text NOT NULL,ticker text NOT NULL,kind text NOT NULL,minute smallint NOT NULL,
 window_start timestamptz NOT NULL,window_end timestamptz NOT NULL,scheduled_at timestamptz NOT NULL,
 captured_at timestamptz NOT NULL,missed boolean NOT NULL,reference float8,rules_sha256 text,
 official_result text NOT NULL,settled_at timestamptz,inputs jsonb);
 CREATE INDEX records_asset_settled_idx ON public.records(asset,settled_at DESC);
 CREATE INDEX records_pending_idx ON public.records(official_result) WHERE official_result='PENDING';
 CREATE UNIQUE INDEX records_unique_mark ON public.records(ticker,minute,kind);
 CREATE INDEX records_window_end_idx ON public.records(window_end DESC);`);
const base=Date.parse('2026-12-20T00:00:00Z');
await db.exec(`INSERT INTO records
 SELECT md5(w::text||a||m::text)::uuid,a,'KX'||a||'15M-synthetic-'||w,CASE WHEN m=11 THEN 'paper' ELSE 'prediction' END,m,
 '2026-12-20 00:00:00+00'::timestamptz+(w-1)*interval '15 minutes',
 '2026-12-20 00:00:00+00'::timestamptz+w*interval '15 minutes',
 '2026-12-20 00:00:00+00'::timestamptz+(w-1)*interval '15 minutes'+m*interval '1 minute',
 '2026-12-20 00:00:00+00'::timestamptz+(w-1)*interval '15 minutes'+m*interval '1 minute'+interval '1 second',
 false,100,repeat('a',64),CASE WHEN w>845 THEN 'PENDING' ELSE 'YES' END,
 CASE WHEN w>845 THEN NULL ELSE '2026-12-20 00:00:00+00'::timestamptz+w*interval '15 minutes'+interval '1 minute' END,
 jsonb_build_object('synthetic_width_only',(SELECT string_agg(md5(w::text||a||m::text||g::text),'') FROM generate_series(1,36) g))
 FROM generate_series(1,850) w CROSS JOIN unnest(ARRAY['BTC','ETH','SOL','XRP','DOGE']) a CROSS JOIN unnest(ARRAY[3,6,9,11,12]) m
 ORDER BY w,a,m;
 ANALYZE records;`);
const iso=(w)=>new Date(base+(w-1)*900000).toISOString();
// Model the exact existing receipt lookup, not a rewritten predicate.
const query=`SELECT asset,ticker,kind,minute,window_start,window_end,scheduled_at,captured_at,missed,reference,rules_sha256
 FROM public.records WHERE window_start=$1 AND kind IN ('prediction','paper') AND minute<=$2 LIMIT $3`;
const cases=[{name:'old mark3',params:[iso(70),3,6],expected:5},
 {name:'recent mark6',params:[iso(840),6,11],expected:10},
 {name:'recent mark9',params:[iso(849),9,16],expected:15},
 {name:'newest mark12',params:[iso(850),12,26],expected:25}];
async function mutationFixture(){
 // Preserve malformed evidence: a valid window_start with wrong window_end must
 // still reach existing caller validation rather than be hidden by a rewrite.
 await db.query(`UPDATE records SET window_end=window_end+interval '1 minute' WHERE window_start=$1 AND asset='DOGE' AND minute=3`,[iso(40)]);
 // A missing earlier mark must stay missing and prompt normal recovery.
 await db.query(`DELETE FROM records WHERE window_start=$1 AND asset='ETH' AND minute=3`,[iso(41)]);
 // A duplicate asset/mark with a different ticker is allowed by DB ticker key,
 // and must remain visible. The guard checks count and rejects extra evidence.
 await db.query(`INSERT INTO records SELECT md5('duplicate-mark')::uuid,asset,ticker||'-other',kind,minute,window_start,window_end,scheduled_at,captured_at,missed,reference,rules_sha256,official_result,settled_at,inputs FROM records WHERE window_start=$1 AND asset='DOGE' AND minute=3`,[iso(42)]);
 // Two extra rows cause LIMIT truncation; SQL order is unspecified, but any
 // expected+1 result count remains a mandatory recovery, regardless of ordering.
 await db.query(`INSERT INTO records SELECT md5('surplus'||id::text)::uuid,asset,ticker||'-extra',kind,minute,window_start,window_end,scheduled_at,captured_at,missed,reference,rules_sha256,official_result,settled_at,inputs FROM records WHERE window_start=$1 AND asset IN ('BTC','ETH') AND minute=3`,[iso(43)]);
 await db.exec('ANALYZE records');
 cases.push({name:'wrong close remains visible',params:[iso(40),3,6],expected:5,wrongClose:true},
 {name:'missing earlier receipt',params:[iso(41),6,11],expected:9},
 {name:'exactly one duplicate',params:[iso(42),3,6],expected:6},
 {name:'surplus truncated count fail closed',params:[iso(43),3,6],expected:6,countOnly:true});
}
await mutationFixture();
const key=r=>`${r.ticker}|${r.minute}|${r.kind}`;
const ordered=rows=>[...rows].sort((a,b)=>key(a).localeCompare(key(b)));
const flatten=(node)=>[node,...(node.Plans??[]).flatMap(flatten)];
async function inspect(c){
 const rows=(await db.query(query,c.params)).rows;
 const result=(await db.query('EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) '+query,c.params)).rows[0]['QUERY PLAN'][0];
 const plan=result.Plan,nodes=flatten(plan);
 assert.equal(rows.length,c.expected,c.name);
 if(c.wrongClose) assert(rows.some(r=>new Date(r.window_end)-new Date(r.window_start)!==900000));
 return {rows:ordered(rows),plan:{nodes:nodes.map(n=>n['Node Type']),index_names:nodes.flatMap(n=>n['Index Name']?[n['Index Name']]:[]),
   shared_hit_blocks:plan['Shared Hit Blocks']??0,shared_read_blocks:plan['Shared Read Blocks']??0,
   removed_rows:nodes.reduce((acc,n)=>acc+(n['Rows Removed by Filter']??0),0),
   execution_ms:result['Execution Time'],planning_ms:result['Planning Time']}};
}
const before=[]; for(const c of cases) before.push(await inspect(c));
const proposal=await readFile(new URL('./records-window-start-index.proposal.sql',import.meta.url),'utf8');
assert.equal(proposal.match(/CREATE INDEX CONCURRENTLY records_window_start_idx ON public\.records USING btree \(window_start\);/g)?.length,1);
await db.exec(proposal.replace('CREATE INDEX CONCURRENTLY','CREATE INDEX'));
const after=[]; for(const c of cases) after.push(await inspect(c));
for(let i=0;i<cases.length;i++){
 const c=cases[i];
 if(!c.countOnly) assert.deepEqual(after[i].rows,before[i].rows,c.name);
 else assert.equal(after[i].rows.length,before[i].rows.length,'surplus still returns expected+1, so recovery unchanged');
 assert(after[i].plan.index_names.includes('records_window_start_idx'),`${c.name}: expected new index in local plan`);
 assert(after[i].plan.shared_hit_blocks+after[i].plan.shared_read_blocks<before[i].plan.shared_hit_blocks+before[i].plan.shared_read_blocks,`${c.name}: expected fewer local buffer accesses`);
}
const size=(await db.query(`SELECT count(*)::int row_count,pg_relation_size('public.records')::int heap_bytes,
 pg_relation_size('public.records_window_start_idx')::int new_index_bytes,pg_relation_size('public.records_window_end_idx')::int existing_end_index_bytes
 FROM records`)).rows[0];
// Parse/execute the read-only verification file against the disposable schema,
// adding nullable probability columns solely for its invariant queries.
await db.exec('ALTER TABLE records ADD probability float8, ADD p_up_baseline float8, ADD p_up_calibrated float8');
const verify=await readFile(new URL('./records-window-start-index.verify.sql',import.meta.url),'utf8');
const checked=await db.exec(verify);
assert(checked.length>=8,'verification SQL did not execute all local statements');
const report={synthetic:true,verify_sql_executed_locally:true,index_command:'ordinary local CREATE INDEX of same B-tree; production concurrency not tested',size,cases:cases.map((c,i)=>({name:c.name,rows:c.expected,comparison:c.countOnly?'identical rejecting count':'identical complete result set',before:before[i].plan,after:after[i].plan}))};
console.log(JSON.stringify(report,null,2));
if(process.argv[2]) await writeFile(process.argv[2],JSON.stringify(report,null,2)+'\n');
await db.close();
