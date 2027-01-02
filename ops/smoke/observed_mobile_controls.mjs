// Built-app only: measure the specific previously undersized controls on both phone viewports.
// No real account interactions, alerts, setting changes or additional production polling.
import { smokeNavigationEvidence } from "./smoke_evidence.mjs";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const playwright = process.env.HORIZON_PLAYWRIGHT_MODULE
  ? await import(pathToFileURL(process.env.HORIZON_PLAYWRIGHT_MODULE).href)
  : require("playwright");
const base = new URL(process.env.HORIZON_SMOKE_BASE ?? "http://127.0.0.1:4186");
if (base.protocol !== "http:" || base.hostname !== "127.0.0.1") throw Error("This targeted test must use the local built app");
const routes = [
  ["/", page => [["How Horizon works", page.getByRole("link", {name:"How Horizon works",exact:true})]]],
  ["/desk/settings", page => [["Appearance", page.getByRole("combobox", {name: "Appearance"})]]],
  ["/desk/alerts-notifications", page => [["Appearance", page.getByRole("combobox", {name: "Appearance"})], ["Owner sign-in",page.getByRole("link",{name:"Owner sign-in required to send a test.",exact:true})]]],
  ["/desk/paper-trading-ev", page => [["Forecast and cost details", page.locator("summary").filter({hasText: "Forecast and cost details"})]]],
  ["/desk/owner-administration", page => [
    ["Owner sign-in disclosure", page.locator("summary#owner-sign-in")],
    ["Email", page.getByRole("textbox", {name: "Email"})],
    ["Send sign-in link", page.getByRole("button", {name: "Send sign-in link"})],
    ["Sign in with Lovable", page.getByRole("button", {name: "Sign in with Lovable"})],
  ]],
  ["/methodology", page => [["Back to methodology top", page.getByRole("link", {name: "Back to methodology top"})], ["Back to research desk",page.getByRole("link",{name:"← Back to research desk",exact:true})], ["Results evidence",page.getByRole("link",{name:"View Results and the market-favorite benchmark",exact:true})], ["Model validation evidence",page.getByRole("link",{name:"Review model validation evidence",exact:true})]]],
  ["/not-a-page", page => [["404 Go home",page.getByRole("link",{name:"Go home",exact:true})]],404],
];
const browser = await playwright.chromium.launch({executablePath:process.env.CHROME_BIN ?? "/usr/bin/google-chrome",headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
const failures = [];
try {
  for (const [width,height] of [[390,844],[375,667]]) {
    for (const [path, controls, expectedHttp=200] of routes) {
      const context = await browser.newContext({viewport:{width,height},ignoreHTTPSErrors:false,isMobile:true,deviceScaleFactor:1,hasTouch:true});
      try {
        const page = await context.newPage();
        const exceptions = [];
        page.on("pageerror", () => exceptions.push("uncaught page exception"));
        const response = await page.goto(new URL(path,base).href,{waitUntil:"domcontentloaded",timeout:30000});
        if (expectedHttp===200) await page.locator("main#workspace-main").waitFor({state:"visible",timeout:15000});
        else await page.getByRole("heading",{name:"Page not found",exact:true}).waitFor({state:"visible",timeout:15000});
        const measured = [];
        for (const [label,locator] of controls(page)) {
          await locator.first().waitFor({state:"visible",timeout:10000});
          for (const element of await locator.all()) {
            const rect = await element.boundingBox();
            measured.push({label,w:rect?.width??null,h:rect?.height??null});
          }
        }
        const overflow = await page.evaluate(() => Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth);
        const row = {scope:"LOCAL_CI",path,width,height,http:response?.status(),overflow,measured,exceptions,...smokeNavigationEvidence(base,response?.url())};
        console.log(JSON.stringify(row));
        if (row.http!==expectedHttp || !row.navigationMatchesOrigin || overflow>0 || exceptions.length || measured.some(r=>r.w===null||r.h===null||r.w<44||r.h<44)) failures.push({path,width});
      } finally { await context.close(); }
    }
  }
} finally { await browser.close(); }
if (failures.length) throw Error("Previously undersized mobile control regression: "+JSON.stringify(failures));
console.log(JSON.stringify({scope:"LOCAL_CI",checked:routes.length*2,failed:0}));
