// Local fixture only. Every browser RPC, external request and exchange socket
// is intercepted; no public provider, authenticated request or order is made.
import {pathToFileURL} from "node:url";
import {createRequire} from "node:module";
import {createHash} from "node:crypto";
const require=createRequire(import.meta.url);
const playwright=process.env.HORIZON_PLAYWRIGHT_MODULE
  ?await import(pathToFileURL(process.env.HORIZON_PLAYWRIGHT_MODULE).href):require("playwright");
const base=new URL(process.env.HORIZON_SMOKE_BASE??"http://127.0.0.1:3000");
if(base.protocol!=="http:"||base.hostname!=="127.0.0.1"||base.username||base.password)
  throw new Error("BTC fixture requires a loopback-only built application");
// Frozen TanStack build IDs are SHA256 of filename--extracted handler name.
const readRpcFunctions=[["src/lib/desk.functions.ts","getSelectedDeskState"],["src/lib/desk.functions.ts","getCandles"],["src/lib/desk-data.functions.ts","getPublicHistoricalCoverage"]];
const readRpcNames=readRpcFunctions.map(([,name])=>name);
const readRpcs=new Map(readRpcFunctions.map(([file,name])=>["/_serverFn/"+createHash("sha256").update(file+"--"+name+"_createServerFn_handler").digest("hex"),name]));
const expectedSockets=["wss://ws-feed.exchange.coinbase.com","wss://ws.kraken.com/v2","wss://ws.bitstamp.net"].sort();
const isStaticPath=path=>path==="/desk/prediction-engine"||path==="/favicon.ico"||path==="/manifest.webmanifest"||path==="/sw.js"||
  /^\/assets\/[A-Za-z0-9._-]+$/.test(path)||/^\/icons\/[A-Za-z0-9._-]+$/.test(path);
const browser=await playwright.chromium.launch({executablePath:process.env.CHROME_BIN??"/usr/bin/google-chrome",headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
try {
  for(const [width,height] of [[390,844],[375,667]]) {
    const context=await browser.newContext({viewport:{width,height},ignoreHTTPSErrors:false,isMobile:true,deviceScaleFactor:1,hasTouch:true,serviceWorkers:"block"});
    const page=await context.newPage();
    const exceptions=[],unexpected=[],blockedReads=[];
    page.on("pageerror",e=>exceptions.push(e.name));
    await context.addInitScript(()=>{
      window.__btcFixtureSockets=[];
      window.WebSocket=class OfflineWebSocket extends EventTarget {
        static CONNECTING=0; static OPEN=1; static CLOSING=2; static CLOSED=3;
        constructor(url){super();this.url=String(url);this.readyState=0;window.__btcFixtureSockets.push(this.url);}
        send(){}
        close(){this.readyState=3;}
      };
    });
    await context.route("**/*",route=>{
      const request=route.request(),url=new URL(request.url());
      if(url.origin===base.origin&&request.method()==="GET"&&readRpcs.has(url.pathname)) {
        blockedReads.push(readRpcs.get(url.pathname));
        return route.fulfill({status:503,contentType:"application/json",body:JSON.stringify({error:"OFFLINE_FIXTURE"})});
      }
      if(url.origin===base.origin&&request.method()==="GET"&&isStaticPath(url.pathname)&&!["fetch","xhr"].includes(request.resourceType()))
        return route.continue();
      unexpected.push({method:request.method(),origin:url.origin,path:url.pathname});
      return route.abort();
    });
    const response=await page.goto(new URL("/desk/prediction-engine",base).href,{waitUntil:"domcontentloaded",timeout:75000});
    const region=page.getByRole("region",{name:"BTC 60-second rolling exchange proxy",exact:true});
    await region.waitFor({state:"visible",timeout:15000});
    await page.waitForTimeout(1500);
    const summary=region.locator("summary");
    const dimensions=await summary.boundingBox();
    const state=await page.evaluate(()=>({width:innerWidth,scrollWidth:Math.max(document.body.scrollWidth,document.documentElement.scrollWidth),sockets:[...window.__btcFixtureSockets].sort()}));
    const noTarget=await region.locator("[data-proxy-target-line]").count()===0;
    const noTimer=await region.getByRole("timer").count()===0;
    const noSamples=await region.getByText(/0\/60 retained valid one-second samples/).isVisible();
    const noChart=await region.getByText(/Waiting for fresh, independently observed exchange trade snapshots/).isVisible();
    const noContract=await region.getByText(/Waiting for a fresh, verified BTC contract/).isVisible();
    const result={scope:"LOCAL_CI_OFFLINE_FIXTURE",width,height,http:response?.status(),...state,blockedReads,unexpected,noTarget,noTimer,noSamples,noChart,noContract,summarySize:dimensions&&{width:dimensions.width,height:dimensions.height},exceptions};
    console.log(JSON.stringify(result));
    if(result.http!==200||state.width!==width||state.scrollWidth>width||JSON.stringify(state.sockets)!==JSON.stringify(expectedSockets)||unexpected.length||readRpcNames.some(name=>!blockedReads.includes(name))||!dimensions||dimensions.width<44||dimensions.height<44||!noTarget||!noTimer||!noSamples||!noChart||!noContract||exceptions.length)
      throw new Error("BTC proxy offline fixture gate failed");
    await context.close();
  }
} finally {await browser.close();}
