// Release smoke: real Chromium + Playwright, no certificate bypass, no mocked network.
// LOCAL runs the actual built app with the existing CI-only placeholder environment.
// LIVE runs the canonical Render deployment without changing data or interacting with accounts.
import { smokeNavigationEvidence } from "./smoke_evidence.mjs";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const playwright = process.env.HORIZON_PLAYWRIGHT_MODULE
  ? await import(pathToFileURL(process.env.HORIZON_PLAYWRIGHT_MODULE).href)
  : require("playwright");
const base = new URL(process.env.HORIZON_SMOKE_BASE ?? "https://horizon-observatory.onrender.com");
const local = base.protocol === "http:" && base.hostname === "127.0.0.1";
if (!local && (base.origin !== "https://horizon-observatory.onrender.com" || base.protocol !== "https:")) throw new Error("Unapproved smoke endpoint");
const routes = ["/", "/desk/markets", "/desk/prediction-engine", "/desk/track-record", "/desk/system-health"];
const browser = await playwright.chromium.launch({executablePath:process.env.CHROME_BIN ?? "/usr/bin/google-chrome",headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
const failures = [];
const safeUrl = value => { try { const u = new URL(value); return u.origin+u.pathname; } catch { return "unavailable"; } };
function safeConsole(value) {
  return value.replace(/https?:\/\/[^\s"']+/g, safeUrl).slice(0,300);
}
try {
  for(const [width,height] of [[390,844],[375,667]]) {
    for(const path of routes) {
      const context=await browser.newContext({viewport:{width,height},ignoreHTTPSErrors:false,isMobile:true,deviceScaleFactor:1,hasTouch:true});
      const page=await context.newPage();
      const consoleErrors=[],networkErrors=[],exceptions=[],interactions=[];
      page.on("console",m=>{if(m.type()==="error")consoleErrors.push(safeConsole(m.text()));});
      page.on("pageerror",e=>exceptions.push(safeConsole(String(e))));
      page.on("requestfailed",r=>networkErrors.push({url:safeUrl(r.url()),error:r.failure()?.errorText}));
      page.on("response",r=>{if(r.status()>=400)networkErrors.push({url:safeUrl(r.url()),status:r.status()});});
      const t=Date.now();
      const response=await page.goto(new URL(path,base).href,{waitUntil:"domcontentloaded",timeout:75000});
      await page.locator("main#workspace-main").waitFor({state:"visible",timeout:15000});
      await page.waitForTimeout(1500);
      if(path==="/desk/system-health") {
        const button=page.getByRole("button",{name:"Show diagnostics",exact:true});
        await button.click(); await page.getByRole("button",{name:"Hide diagnostics",exact:true}).click();
        interactions.push("diagnostics show/hide");
      }
      if(path==="/desk/markets") {
        for(const label of [/Additional crypto/,/ADA, BCH & TON/,/Copper, platinum & palladium/,/Natural gas, Brent & coffee/]) {
          const button=page.getByRole("button",{name:label});
          if(await button.count()===1){await button.click();if(await button.getAttribute("aria-pressed")!=="true")throw new Error("Market group did not select");interactions.push(String(label));}
        }
      }
      const state=await page.evaluate(()=>{
        const visible=e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(e).visibility!=="hidden"&&getComputedStyle(e).display!=="none";};
        const controls=[...document.querySelectorAll('button,select,input,summary,[role="button"]')].filter(visible);
        const small=controls.map(e=>({name:(e.getAttribute("aria-label")||e.textContent||e.tagName).trim().slice(0,80),w:e.getBoundingClientRect().width,h:e.getBoundingClientRect().height})).filter(e=>e.w<44||e.h<44);
        const badges=[...document.querySelectorAll("[data-price-field]")].filter(visible).map(e=>({field:e.getAttribute("data-price-field"),inline:!!e.querySelector(":scope > [data-price-freshness]")}));
        return {width:innerWidth,scrollWidth:Math.max(document.body.scrollWidth,document.documentElement.scrollWidth),controls:controls.length,small,badges};
      });
      const row={scope:local?"LOCAL_CI":"LIVE",path,width,height,http:response?.status(),durationMs:Date.now()-t,...state,interactions,consoleErrors,networkErrors,exceptions,...smokeNavigationEvidence(base,response?.url())};
      console.log(JSON.stringify(row));
      if(row.http!==200||!row.navigationMatchesOrigin||(!local&&row.tlsVerification!==true)||state.width!==width||state.scrollWidth>width||state.small.length||state.badges.some(b=>!b.inline)||consoleErrors.length||networkErrors.length||exceptions.length)failures.push({path,width});
      await context.close();
    }
  }
} finally { await browser.close(); }
console.log(JSON.stringify({scope:local?"LOCAL_CI":"LIVE",routes:10,failed:failures.length,failures}));
if(failures.length)throw new Error("Five-route mobile release gate failed");
