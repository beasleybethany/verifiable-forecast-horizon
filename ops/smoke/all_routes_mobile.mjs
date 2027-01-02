// All 14 public workspace shells, two phone viewports. Run only against the built local app.
// No authenticated actions, alerts, order paths, setting changes or additional production polling.
import { smokeNavigationEvidence } from "./smoke_evidence.mjs";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const playwright = process.env.HORIZON_PLAYWRIGHT_MODULE
  ? await import(pathToFileURL(process.env.HORIZON_PLAYWRIGHT_MODULE).href)
  : require("playwright");
const base = new URL(process.env.HORIZON_SMOKE_BASE ?? "http://127.0.0.1:4186");
if (base.protocol !== "http:" || base.hostname !== "127.0.0.1") throw Error("Local built app only");
const routes = ["/","/desk/markets","/desk/prediction-engine","/desk/minute-intelligence","/desk/track-record",
  "/desk/research-laboratory","/desk/paper-trading-ev","/desk/evidence-archive","/desk/system-health",
  "/desk/ai-research-assistant","/desk/alerts-notifications","/methodology","/desk/settings","/desk/owner-administration"];
const browser = await playwright.chromium.launch({executablePath:process.env.CHROME_BIN ?? "/usr/bin/google-chrome",headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
const failures = [];
const safeUrl = value => { try { const u = new URL(value); return u.origin+u.pathname; } catch { return "unavailable"; } };
const safe = value=>value.replace(/https?:\/\/[^\s"']+/g,safeUrl).slice(0,250);
try {
  for(const [width,height] of [[390,844],[375,667]]) {
    for(const path of routes) {
      const context=await browser.newContext({viewport:{width,height},ignoreHTTPSErrors:false,isMobile:true,deviceScaleFactor:1,hasTouch:true});
      const page=await context.newPage();
      const consoleErrors=[],networkErrors=[],exceptions=[];
      page.on("console",m=>{if(m.type()==="error")consoleErrors.push(safe(m.text()));});
      page.on("pageerror",e=>exceptions.push(safe(String(e))));
      page.on("requestfailed",r=>networkErrors.push({url:safeUrl(r.url()),error:r.failure()?.errorText}));
      page.on("response",r=>{if(r.status()>=400)networkErrors.push({url:safeUrl(r.url()),status:r.status()});});
      const t=Date.now();
      try {
        const response=await page.goto(new URL(path,base).href,{waitUntil:"domcontentloaded",timeout:30000});
        await page.locator("main#workspace-main").waitFor({state:"visible",timeout:15000});
        await page.waitForTimeout(1500);
        const state=await page.evaluate(()=>{
          const visible=e=>{const r=e.getBoundingClientRect(),k=getComputedStyle(e);return r.width>0&&r.height>0&&k.visibility!=="hidden"&&k.display!=="none"&&!e.closest("[inert],[aria-hidden='true']");};
          const controls=[...document.querySelectorAll('button,select,input,summary,[role="button"],nav a[href]')].filter(visible);
          const checked=controls.map(e=>{
            // An associated visible label actually activates native checkboxes/radios;
            // measure it as the effective target, not arbitrary adjacent text.
            let target=e;
            if(e instanceof HTMLInputElement && ["checkbox","radio"].includes(e.type)) {
              const label=[...(e.labels??[])].find(l=>visible(l)&&l.getBoundingClientRect().width>=44&&l.getBoundingClientRect().height>=44);
              if(label) target=label;
            }
            const r=target.getBoundingClientRect();
            return {name:(e.getAttribute("aria-label")||e.textContent||e.getAttribute("name")||e.tagName).trim().slice(0,80),w:r.width,h:r.height};
          });
          return {viewport:innerWidth,scrollWidth:Math.max(document.body.scrollWidth,document.documentElement.scrollWidth),controls:checked.length,small:checked.filter(e=>e.w<44||e.h<44),heading:document.querySelector("main h1, main h2")?.textContent?.trim().slice(0,100)??null};
        });
        const row={scope:"LOCAL_CI",path,width,height,http:response?.status(),durationMs:Date.now()-t,...state,consoleErrors,networkErrors,exceptions,...smokeNavigationEvidence(base,response?.url())};
        console.log(JSON.stringify(row));
        if(row.http!==200||!row.navigationMatchesOrigin||state.viewport!==width||state.scrollWidth>width||!state.heading||state.small.length||consoleErrors.length||networkErrors.length||exceptions.length)failures.push({path,width});
      } catch(error) {
        console.log(JSON.stringify({scope:"LOCAL_CI",path,width,height,error:safe(String(error)),consoleErrors,networkErrors,exceptions}));
        failures.push({path,width});
      } finally { await context.close(); }
    }
  }
} finally { await browser.close(); }
console.log(JSON.stringify({scope:"LOCAL_CI",routes:routes.length*2,failed:failures.length,failures}));
if(failures.length)throw Error("Full workspace phone audit failed");
