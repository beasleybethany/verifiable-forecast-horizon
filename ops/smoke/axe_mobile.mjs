// CI-only accessibility diagnostics for the actual built application.
// The existing strict 44px mobile gate remains separate and unchanged.
import {pathToFileURL} from "node:url";
import {createRequire} from "node:module";
const require=createRequire(import.meta.url);
const playwright=process.env.HORIZON_PLAYWRIGHT_MODULE
  ? await import(pathToFileURL(process.env.HORIZON_PLAYWRIGHT_MODULE).href):require("playwright");
const {AxeBuilder}=process.env.HORIZON_AXE_MODULE
  ? await import(pathToFileURL(process.env.HORIZON_AXE_MODULE).href):require("@axe-core/playwright");
const base=new URL(process.env.HORIZON_SMOKE_BASE??"http://127.0.0.1:4186");
if(base.protocol!=="http:"||base.hostname!=="127.0.0.1")throw Error("Local built app only");
const tags=["wcag2a","wcag2aa","wcag21a","wcag21aa","wcag22aa"];
const routes=["/","/desk/markets","/desk/prediction-engine","/desk/track-record","/desk/system-health"];
const browser=await playwright.chromium.launch({executablePath:process.env.CHROME_BIN??"/usr/bin/google-chrome",headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
const failed=[];
try {
 for(const [width,height] of [[390,844],[375,667]])for(const path of routes){
   const context=await browser.newContext({viewport:{width,height},ignoreHTTPSErrors:false,isMobile:true,deviceScaleFactor:1,hasTouch:true});
   try {
     const page=await context.newPage();
     const response=await page.goto(new URL(path,base).href,{waitUntil:"domcontentloaded",timeout:30000});
     await page.locator("main#workspace-main").waitFor({state:"visible",timeout:15000});
     await page.waitForTimeout(1500);
     const results=await new AxeBuilder({page}).withTags(tags).analyze();
     const summary=items=>items.map(r=>({id:r.id,impact:r.impact,nodes:r.nodes.length,targets:r.nodes.map(n=>n.target).slice(0,20)}));
     const violations=summary(results.violations), incomplete=summary(results.incomplete);
     console.log(JSON.stringify({scope:"LOCAL_CI",path,width,height,http:response?.status(),tags,violations,incomplete,passedRules:results.passes.length}));
     if(response?.status()!==200||violations.length)failed.push({path,width});
   } finally {await context.close();}
 }
} finally {await browser.close();}
console.log(JSON.stringify({scope:"LOCAL_CI",checked:routes.length*2,failed:failed.length,failures:failed,note:"Automated checks only; incomplete findings need manual review."}));
if(failed.length)throw Error("Axe mobile accessibility violations");
