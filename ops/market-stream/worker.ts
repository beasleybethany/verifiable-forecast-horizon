// Isolated bounded research pilot, disabled by default. No trading or Supabase writes.
import { PublicKalshiPilot, PublicSpotPilot, type PilotSocket } from "../../src/lib/desk/market-stream-pilot";
import { runInternalTrial } from "./internal-trial";

type State = { storage: { get<T>(key:string):Promise<T|undefined>;put(key:string,value:unknown):Promise<void> } };
type Namespace = { idFromName(name:string):unknown;get(id:unknown):{fetch(req:Request):Promise<Response>} };
type Env = { STREAM:Namespace;MARKET_STREAM_PILOT_SECRET?:string;MARKET_STREAM_PILOT_ENABLED?:string;MARKET_STREAM_PILOT_RUN_AT?:string };
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
async function authorized(request:Request,env:Env){
  if(env.MARKET_STREAM_PILOT_ENABLED!=="on"||!env.MARKET_STREAM_PILOT_SECRET||env.MARKET_STREAM_PILOT_SECRET.length<32)return false;
  const header=request.headers.get("Authorization");
  if(!header||!header.startsWith("Bearer ")||header.length>512)return false;
  const bytes=new TextEncoder();
  const a=new Uint8Array(await crypto.subtle.digest("SHA-256",bytes.encode(header.slice(7))));
  const b=new Uint8Array(await crypto.subtle.digest("SHA-256",bytes.encode(env.MARKET_STREAM_PILOT_SECRET)));
  let diff=0;for(let i=0;i<a.length;i++)diff|=a[i]!^b[i]!;
  return diff===0;
}

async function openSocket(url:string):Promise<PilotSocket>{
  // URLs are fixed in FEED_CONFIG. No auth headers or user-controlled destinations.
  const response=await fetch(url,{headers:{Upgrade:"websocket"},redirect:"error",signal:AbortSignal.timeout(4_000)});
  const socket=(response as Response & {webSocket?:WebSocket & {accept():void}}).webSocket;
  if(response.status!==101||!socket)throw new Error("Public exchange upgrade failed");
  socket.accept();
  return socket as unknown as PilotSocket;
}

export class MarketStreamPilot {
  private spot=new PublicSpotPilot(openSocket);
  private quotes=new PublicKalshiPilot();
  private starting=false;
  private stopRequested=false;
  constructor(private readonly ctx:State,private readonly env:Env){}
  async fetch(request:Request):Promise<Response>{
    if(!await authorized(request,this.env))return json({error:"Pilot unavailable"},404);
    const path=new URL(request.url);
    if(path.pathname==="/pilot/start"&&request.method==="POST"){
      if(this.starting||this.spot.active)return json({error:"Pilot already active"},409);
      this.starting=true;
      this.stopRequested=false;
      try{
        const day=new Date().toISOString().slice(0,10);
        if(await this.ctx.storage.get<string>("last-pilot-day")===day)return json({error:"Daily pilot already used"},429);
        // Durable daily budget reservation first; never start on failed storage.
        await this.ctx.storage.put("last-pilot-day",day);
        if(this.stopRequested)return json({pilotOnly:true,active:false},409);
        this.spot=new PublicSpotPilot(openSocket);
        this.quotes=new PublicKalshiPilot();
        this.spot.start();
        return json({pilotOnly:true,expiresAt:this.spot.expiresAt});
      }catch{return json({error:"Pilot budget unavailable"},503);}
      finally{this.starting=false;}
    }
    if(path.pathname==="/pilot/stop"&&request.method==="POST"){this.stopRequested=true;this.spot.stop();return json({pilotOnly:true,active:false});}
    if(path.pathname==="/pilot/snapshot"&&request.method==="GET")return json({...this.spot.snapshot(),quotes:this.quotes.status()});
    if(path.pathname==="/pilot/quote"&&request.method==="GET"){
      if(!this.spot.active)return json({error:"Pilot inactive"},503);
      const keys=[...path.searchParams.keys()];
      if(keys.length!==1||keys[0]!=="series")return json({error:"Unsupported query"},400);
      const result=await this.quotes.read(path.searchParams.get("series")??"");
      if(!this.spot.active)return json({error:"Pilot inactive"},503);
      return json(result,result.status);
    }
    return json({error:"Not found"},404);
  }
}

export default {
  scheduled(controller:{scheduledTime:number},env:Env,ctx:{waitUntil(task:Promise<void>):void}){ctx.waitUntil(runInternalTrial(env,controller.scheduledTime));},
  async fetch(request:Request,env:Env):Promise<Response>{
    if(!await authorized(request,env))return json({error:"Pilot unavailable"},404);
    // Authenticated eligible calls alone invoke one Durable Object namespace.
    return env.STREAM.get(env.STREAM.idFromName("bounded-public-market-pilot-v1")).fetch(request);
  },
};
