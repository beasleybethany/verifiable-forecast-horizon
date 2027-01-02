import { test } from "node:test";
import assert from "node:assert/strict";
import { smokeNavigationEvidence } from "./smoke_evidence.mjs";
const local="http://127.0.0.1:4186";
const live="https://horizon-observatory.onrender.com";
test("localhost HTTP records TLS as not applicable, not verified",()=>{
  assert.deepEqual(smokeNavigationEvidence(local,local+"/desk/markets"),{browserEngine:"chromium",navigationMatchesOrigin:true,transport:"http:",tlsVerification:null});
});
test("same-origin HTTPS navigation reports TLS with certificate checks enabled",()=>{
  assert.equal(smokeNavigationEvidence(live,live+"/desk/markets").tlsVerification,true);
});
test("missing, downgrade, and cross-origin responses never attest live TLS",()=>{
  for(const actual of [null,"http://horizon-observatory.onrender.com/","https://other.example/"]){
    const evidence=smokeNavigationEvidence(live,actual);
    assert.equal(evidence.navigationMatchesOrigin,false);
    assert.equal(evidence.tlsVerification,false);
  }
});
