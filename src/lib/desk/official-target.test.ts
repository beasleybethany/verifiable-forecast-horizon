import { test } from "vitest";
import assert from "node:assert/strict";
import {resolveOfficialTarget,formatExactTarget,corroborateOfficialSettlement} from "./official-target";
const rule="If the index is at least the prior level, the market resolves to Yes.";
const doge={ticker:"KXDOGE15M-26DEC311245-45",market_type:"binary",strike_type:"greater_or_equal",rules_primary:rule,
  floor_strike:0.046034,custom_strike:{strike_type:"greater_or_equal",floor_strike:"0.0460346",round_digits:"7"},
  yes_sub_title:"Target Price: $0.0460346",no_sub_title:"Target price: TBD",expiration_value:"0.0459759",result:"no",settlement_value_dollars:"0.0000"};
const target=()=>resolveOfficialTarget(doge,"KXDOGE15M");
test("official DOGE payload resolves exact custom 7dp; top-level differs",()=>{
  const x=target();assert.deepEqual(x,{ok:true,exact:"0.0460346",units:"460346",decimals:7,source:"CUSTOM_VERIFIED",comparator:"greater_or_equal"});
  assert.equal(formatExactTarget(x),"$0.0460346");
  assert.equal(corroborateOfficialSettlement(x,doge.expiration_value,doge.result,doge.settlement_value_dollars),true);
});
test("synthetic between truncated and exact threshold remains NO; exact tie YES",()=>{
  const x=target();assert.equal(corroborateOfficialSettlement(x,"0.0460345","no","0.0000"),true);
  assert.equal(corroborateOfficialSettlement(x,"0.0460345","yes","1.0000"),false);
  assert.equal(corroborateOfficialSettlement(x,"0.0460346","yes","1.0000"),true);
  assert.equal(corroborateOfficialSettlement(x,"0.0460346","yes","0.0000"),false);
  assert.equal(corroborateOfficialSettlement(x,"0.0460346","no","0.0000"),false);
});
test("equal top/custom value with trailing zero preserves 7dp",()=>{
  const x=resolveOfficialTarget({...doge,custom_strike:{...doge.custom_strike,floor_strike:"0.0460340"},yes_sub_title:"Target Price: $0.0460340"},"KXDOGE15M");
  assert.equal(formatExactTarget(x),"$0.0460340");
});
const bad=[{floor_strike:0.046035},{floor_strike:0.0460341},{floor_strike:null},{floor_strike:"0.046034"},{floor_strike:Infinity},
  {custom_strike:null},{custom_strike:{round_digits:"7"}},{custom_strike:{...doge.custom_strike,round_digits:"6"}},
  {custom_strike:{...doge.custom_strike,round_digits:7}},{custom_strike:{...doge.custom_strike,floor_strike:"4.60346e-2"}},
  {custom_strike:{...doge.custom_strike,floor_strike:"0.046034"}},{custom_strike:{...doge.custom_strike,floor_strike:"0.0460346 "}},
  {custom_strike:{...doge.custom_strike,floor_strike:"-0.0460346"}},{custom_strike:{...doge.custom_strike,floor_strike:"0.0460356"}},
  {custom_strike:{...doge.custom_strike,strike_type:"less"}},{strike_type:"less"},{yes_sub_title:"Target Price: $0.0460345"},
  {yes_sub_title:"Target Price: $0.046034"},{yes_sub_title:"Target Price: TBD"},{no_sub_title:"Target Price: $0.0460345"},
  {rules_primary:"Rule unknown"},{market_type:"scalar"},{ticker:"KXSOL15M-26DEC311245-45"}];
for(const [i, patch] of bad.entries())test("fails closed on invalid evidence case "+(i+1),()=>{
  assert.equal(resolveOfficialTarget({...doge,...patch},"KXDOGE15M").ok,false);
});
for(const [series,digits,floor,subtitle,expected] of [
  ["KXBTC15M","2",49060.29,"Target Price: $49,060.29","$49060.29"],
  ["KXETH15M","2",1582.22,"Target Price: $1,582.22","$1582.22"],
  ["KXSOL15M","4",59.4052,"Target Price: $59.4052","$59.4052"],
  ["KXXRP15M","4",0.7334,"Target Price: $0.7334","$0.7334"],
] as const) test("verified fallback and precision: "+series,()=>{
  const row={...doge,ticker:series+"-26DEC311245-45",floor_strike:floor,custom_strike:{round_digits:digits},yes_sub_title:subtitle};
  const x=resolveOfficialTarget(row,series);assert.equal(formatExactTarget(x),expected);
  assert.equal(resolveOfficialTarget({...row,custom_strike:{round_digits:digits,floor_strike:String(floor)}},series).ok,false);
  assert.equal(resolveOfficialTarget({...row,yes_sub_title:"Target Price: $9,99.12"},series).ok,false);
});
test("preserves immutable historical target and confines output to new evidence",()=>{
  const captured=Object.freeze({reference:0.046034,ticker:doge.ticker});
  const x=resolveOfficialTarget(doge,"KXDOGE15M");assert.equal(x.ok,true);
  assert.equal(captured.reference,0.046034);assert.deepEqual(captured,{reference:doge.floor_strike,ticker:doge.ticker});
  assert.equal(resolveOfficialTarget(doge,"KXCOFFEE15M").ok,false);
  assert.doesNotThrow(()=>JSON.stringify(x)); // JSON-safe integer units as strings, not raw BigInt.
});

// Redacted target-field fixtures from the official Dec 31 17:45 UTC finalized batch.
// All 17 active series returned inclusive comparison and the displayed target
// corroborated the custom precision. Do not extrapolate to unavailable series.
const activeTargetFields=[
 ["KXBTC15M",2,49171.98,"49,171.98"],
 ["KXETH15M",2,1583.29,"1,583.29"],
 ["KXSOL15M",4,59.4052,"59.4052"],
 ["KXXRP15M",4,.7335,"0.7335"],
 ["KXDOGE15M",7,.046034,"0.0460346"],
 ["KXZEC15M",4,1021.9885,"1,021.9885"],
 ["KXHYPE15M",4,69.6864,"69.6864"],
 ["KXBNB15M",2,461.94,"461.94"],
 ["KXNEAR15M",4,2.53,"2.5300"],
 ["KXWTI15M",2,80.97,"80.97"],
 ["KXGOLD15M",2,3577.34,"3,577.34"],
 ["KXSILVER15M",3,42.357,"42.357"],
 ["KXCOPPER15M",5,6.0305,"6.03050"],
 ["KXPLATINUM15M",3,1456.86,"1,456.860"],
 ["KXPALLADIUM15M",3,953.538,"953.538"],
 ["KXNATGAS15M",5,2.67347,"2.67347"],
 ["KXBRENT15M",2,89.99,"89.99"],
] as const;
for(const [series,decimals,floor,subtitle] of activeTargetFields)test("official target-field fixture: "+series,()=>{
 const row={ticker:series+"-26DEC311245-45",market_type:"binary",strike_type:"greater_or_equal",
  rules_primary:"The price is at least the earlier reference, then the market resolves to Yes.",
  floor_strike:floor,custom_strike:series==="KXDOGE15M"?{strike_type:"greater_or_equal",floor_strike:subtitle,round_digits:String(decimals)}:{round_digits:String(decimals)},
  yes_sub_title:"Target Price: $"+subtitle,no_sub_title:"Target price: TBD"};
 const x=resolveOfficialTarget(row,series);
 assert.equal(x.ok,true);
 if(x.ok){assert.equal(x.exact,subtitle.replaceAll(",",""));assert.equal(x.decimals,decimals);}
 assert.equal(resolveOfficialTarget({...row,cap_strike:99},series).ok,false);
 assert.equal(resolveOfficialTarget({...row,functional_strike:"unrecognized"},series).ok,false);
});
for(const series of ["KXADA15M","KXBCH15M","KXTON15M","KXCOFFEE15M"])test("unavailable series stays unverified: "+series,()=>{
 assert.equal(resolveOfficialTarget({ticker:series+"-not-verified"},series).ok,false);
});
