// Read-only production browser smoke test, using Chrome already present on GitHub runners.
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const url = "https://verifiable-forecast-horizon.lovable.app/";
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
  const call=(method,params={})=>new Promise((resolve,reject)=>{
    const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));
    setTimeout(()=>{if(pending.delete(id))reject(Error("Browser command timeout: "+method));},15000).unref();
  });
  const evaluate=async expression=>{
    const r=await call("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
    if(r.exceptionDetails)throw Error("Browser evaluation failed");return r.result.value;
  };
  await call("Page.enable");await call("Runtime.enable");
  for(const [width,height,mobile] of [[1440,900,false],[390,844,true]]) {
    exceptions.length=0;
    await call("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile});
    await call("Page.navigate",{url});
    let state;
    for(let attempt=0;attempt<30;attempt++){
      await sleep(1000);
      try {
        state=await evaluate(`(() => ({ title: document.title, ready: document.readyState, main: !!document.querySelector("main"), expected: document.body?.textContent.toLowerCase().includes("15-minute closing predictions"), errorPage: document.body?.innerText.includes("This page didn't load") }))()`);
        if(state.ready==="complete"&&state.main&&state.expected)break;
      }catch{}
    }
    console.log(JSON.stringify({width,height,renderState:state ? {ready:state.ready,main:state.main,expected:state.expected,errorPage:state.errorPage,kalshiTitle:state.title.toLowerCase().includes("kalshi")} : null,uncaughtExceptions:exceptions.length}));
    if(!state?.main||!state.expected||state.errorPage||!state.title.toLowerCase().includes("kalshi"))throw Error("Expected current-contract research desk did not render");
    await sleep(2000);
    const result=await evaluate(`(() => {
      const visible=e=>e.getClientRects().length>0 && getComputedStyle(e).visibility!=="hidden";
      const name=e=>(e.getAttribute("aria-label")||e.innerText||e.getAttribute("title")||"").trim() || (e.getAttribute("aria-labelledby")||"").split(/\\s+/).map(id=>document.getElementById(id)?.textContent||"").join(" ").trim();
      return { viewport:document.documentElement.clientWidth, contentWidth:document.documentElement.scrollWidth,
        language:document.documentElement.lang, unnamedButtons:[...document.querySelectorAll("button")].filter(e=>visible(e)&&!name(e)).length,
        unnamedLinks:[...document.querySelectorAll("a[href]")].filter(e=>visible(e)&&!name(e)).length,
        missingImageAlt:[...document.querySelectorAll("img")].filter(e=>visible(e)&&!e.hasAttribute("alt")).length,
        mainCount:document.querySelectorAll("main").length, tableCount:document.querySelectorAll("table").length };
    })()`);
    // Public anonymous browser only: log structural identifiers, not page content or values.
    const diagnostic=await evaluate(`(() => Array.from(document.querySelectorAll("button")).filter(e=>e.getClientRects().length>0 && getComputedStyle(e).visibility!=="hidden" && !(e.getAttribute("aria-label")||e.innerText||e.getAttribute("title")||"").trim() && !(e.getAttribute("aria-labelledby")||"").split(/\\s+/).map(id=>document.getElementById(id)?.textContent||"").join(" ").trim()).map(e=>({tag:e.tagName,type:e.type,className:e.className,section:e.closest("section")?.getAttribute("aria-label"),closedDetails:!!e.closest("details:not([open])"),textLength:e.textContent?.trim().length,innerTextLength:e.innerText?.trim().length,checkVisibility:e.checkVisibility?.({contentVisibilityAuto:true,visibilityProperty:true}),html:e.outerHTML.replace(/value="[^"]*"/g,'value="[redacted]"').slice(0,500)})))()`);
    const ax=await call("Accessibility.getFullAXTree");
    const unnamedAX=ax.nodes.filter(n=>!n.ignored&&n.role?.value==="button"&&!String(n.name?.value??"").trim());
    console.log(JSON.stringify({width,height,unnamedButtonDiagnostics:diagnostic,unnamedAXButtons:unnamedAX.map(n=>({backendDOMNodeId:n.backendDOMNodeId,role:n.role?.value}))}));
    console.log(JSON.stringify({width,height,mobile,...result,uncaughtExceptions:exceptions.length}));
    if(!result.language||result.mainCount!==1||!result.tableCount||result.contentWidth>result.viewport+2||result.unnamedButtons||result.unnamedLinks||result.missingImageAlt||exceptions.length) throw Error("Browser smoke or basic accessibility checks failed");
  }
  console.log("PASS: Desktop and emulated mobile render, no document overflow, basic accessible names and image alt checks, no uncaught JS exceptions. Not WCAG certification or exact SHA attestation.");
} finally {ws?.close();chrome.kill();await sleep(500);await rm(profile,{recursive:true,force:true});}
