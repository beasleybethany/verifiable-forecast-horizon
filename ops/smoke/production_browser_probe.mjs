// Read-only production browser smoke test, using Chrome already present on GitHub runners.
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const url = "https://horizon-observatory.onrender.com/";
const profile = await mkdtemp(join(tmpdir(), "forecast-smoke-"));
const chrome = spawn("google-chrome", ["--headless=new","--no-sandbox","--disable-dev-shm-usage","--disable-background-networking","--remote-debugging-port=9222", "--user-data-dir="+profile,"about:blank"], {stdio:"ignore"});
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
let ws;
try {
  let tabs;
  for(let i=0;i<30;i++) {
    try { const r=await fetch("http://127.0.0.1:9222/json/list",{signal:AbortSignal.timeout(1000)}); tabs=await r.json(); if(tabs.find(x=>x.type==="page"))break; } catch {}
    await sleep(500);
  }
  const page=tabs?.find(x=>x.type==="page");
  if(!page)throw Error("Browser unavailable");
  ws=new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{ws.addEventListener("open",resolve,{once:true});ws.addEventListener("error",reject,{once:true});});
  let seq=0;
  const pending=new Map(), exceptions=[];
  ws.addEventListener("message",event=>{
    const msg=JSON.parse(event.data);
    if(msg.id){const cb=pending.get(msg.id);if(cb){pending.delete(msg.id);msg.error?cb.reject(Error(msg.error.message)):cb.resolve(msg.result);}}
    if(msg.method==="Runtime.exceptionThrown")exceptions.push("Uncaught page exception");
  });
  const call=(method,params={},timeoutMs=15000)=>new Promise((resolve,reject)=>{
    const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));
    setTimeout(()=>{if(pending.delete(id))reject(Error("Browser command timeout: "+method));},timeoutMs).unref();
  });
  const evaluate=async expression=>{
    const r=await call("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
    if(r.exceptionDetails)throw Error("Browser evaluation failed");return r.result.value;
  };
  await call("Page.enable");await call("Runtime.enable");
  for(const [width,height,mobile] of [[1440,900,false],[390,844,true],[375,667,true]]) {
    exceptions.length=0;
    await call("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile});
    // A free Render service can legitimately take about a minute to wake.
    await call("Page.navigate",{url},75000);
    let state;
    for(let attempt=0;attempt<60;attempt++){
      await sleep(1000);
      try {
        state=await evaluate(`(() => ({ title: document.title, currentUrl: location.origin + location.pathname, ready: document.readyState, main: !!document.querySelector("main#workspace-main"), expected: !!document.querySelector('section[aria-label="Current forecast"] dl[aria-label="Current contract"]') && !!document.querySelector('a[href="/desk/track-record"]') && !!document.querySelector('a[href="/desk/system-health"]'), errorPage: document.body?.innerText.includes("This page didn't load") }))()`);
        if(state.ready==="complete"&&state.main&&state.expected)break;
      }catch{}
    }
    console.log(JSON.stringify({width,height,renderState:state ? {ready:state.ready,main:state.main,expected:state.expected,errorPage:state.errorPage,expectedTitle:state.title==="Horizon Observatory | Kalshi Research",canonical:state.currentUrl===url} : null,uncaughtExceptions:exceptions.length}));
    if(!state?.main||!state.expected||state.errorPage||state.title!=="Horizon Observatory | Kalshi Research"||state.currentUrl!==url)throw Error("Expected current-contract research desk did not render");
    await sleep(2000);
    // Use Chromium's actual accessible-name computation, not innerText from collapsed details.
    for(const expanded of [false,true]) {
      if(expanded) await evaluate(`(() => {const d=document.querySelector('section[aria-label="Current forecast"] details');if(d)d.open=true;return !!d;})()`);
      const result=await evaluate(`(() => {
        const visible=e=>{
          // A closed details still renders its first summary. Its descendants
          // are visible there, but never content within a closed outer details.
          for(let parent=e.closest("details:not([open])");parent;parent=parent.parentElement?.closest("details:not([open])")){
            const summary=parent.querySelector(":scope > summary");
            if(!summary?.contains(e))return false;
          }
          return e.getClientRects().length>0 && getComputedStyle(e).visibility!=="hidden" && (e.checkVisibility?.({contentVisibilityAuto:true,visibilityProperty:true}) ?? true);
        };
        return { viewport:document.documentElement.clientWidth, contentWidth:document.documentElement.scrollWidth,
          language:document.documentElement.lang,
          visibleButtons:[...document.querySelectorAll("button")].filter(visible).length,
          visibleAssetChooser:[...document.querySelectorAll("select")].some(visible),
          visibleForecastDetails:[...document.querySelectorAll('section[aria-label="Current forecast"] summary')].some(visible),
          missingImageAlt:[...document.querySelectorAll("img")].filter(e=>visible(e)&&!e.hasAttribute("alt")).length,
          mainCount:document.querySelectorAll("main").length,tableCount:document.querySelectorAll("table").length };
      })()`);
      const ax=await call("Accessibility.getFullAXTree");
      const controls=ax.nodes.filter(n=>!n.ignored&&["button","link","combobox","DisclosureTriangle"].includes(n.role?.value));
      const unnamed=controls.filter(n=>!String(n.name?.value??"").trim());
      const unnamedDiagnostics=[];
      for(const n of unnamed) {
        let descriptor={role:n.role?.value,backendDOMNodeId:n.backendDOMNodeId};
        if(n.backendDOMNodeId)try {
          const d=await call("DOM.describeNode",{backendNodeId:n.backendDOMNodeId});
          descriptor={...descriptor,tag:d.node.nodeName,attributes:(d.node.attributes??[]).filter((_,i,a)=>i%2===0?["id","type","class","role"].includes(a[i]):["id","type","class","role"].includes(a[i-1]))};
        }catch{}
        unnamedDiagnostics.push(descriptor);
      }
      const unnamedButtons=unnamed.filter(n=>n.role?.value==="button").length;
      const unnamedLinks=unnamed.filter(n=>n.role?.value==="link").length;
      console.log(JSON.stringify({width,height,mobile,expanded,...result,axControls:controls.length,unnamedButtons,unnamedLinks,unnamedDiagnostics,uncaughtExceptions:exceptions.length}));
      if(!result.language||result.mainCount!==1||!result.visibleAssetChooser||!result.visibleForecastDetails||!controls.length||result.contentWidth>result.viewport+2||unnamed.length||result.missingImageAlt||exceptions.length)throw Error("Browser smoke or basic accessibility checks failed");
    }
  }
  console.log("PASS: Desktop and emulated mobile render, no document overflow, basic accessible names and image alt checks, no uncaught JS exceptions. Not WCAG certification or exact SHA attestation.");
} finally {ws?.close();chrome.kill();await sleep(500);await rm(profile,{recursive:true,force:true});}
