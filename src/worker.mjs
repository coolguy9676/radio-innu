import { DurableObject } from "cloudflare:workers";
import { Room, privateRoomKey, checkPrivateRate } from "./room-core.mjs";

import { Leaderboard } from "./leaderboard-core.mjs";
import { MysteryGame } from "./mystery-core.mjs";
import { CommunityBoard, boardRequest } from "./board-core.mjs";
import { RideDossier, dossierEnabled, dossierRequest, DOSSIER_ID } from "./dossier-core.mjs";

export class RadioRoom extends DurableObject {
  constructor(ctx,env){
    super(ctx,env);
    this.leaderboard=new Leaderboard(ctx.storage);
    this.mystery=new MysteryGame(ctx.storage);
    this.board=new CommunityBoard(ctx.storage,env.ADMIN_PASSWORD);
    this.dossier=new RideDossier(ctx.storage,env);
    this.room=new Room(ctx,async(action,body)=>{
      const globalBoard=env.RADIO_ROOM.get(env.RADIO_ROOM.idFromName("village-leaderboard-v1"));
      const response=await globalBoard.fetch("https://internal/leaderboard-"+action,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
      if(!response.ok)throw new Error("Leaderboard unavailable");
      return response.json();
    },env.ADMIN_PASSWORD);
  }
  async fetch(req){
    const path=new URL(req.url).pathname;
    const ride=path.match(/^\/dossier-api\/([0-9a-f-]{36})\/([a-z-]+)$/);
    if(ride)return dossierRequest(req,this.dossier,ride[1],ride[2]);
    if(path.startsWith("/babillard-api/"))return boardRequest(req,this.board);
    if(path.startsWith("/mystere-api/")){
      const action=path.slice("/mystere-api/".length);
      const headers={"Cache-Control":"no-store"};
      try{
        let body={};
        if(["top","run"].includes(action)){
          if(req.method!=="GET")return Response.json({error:"Méthode refusée."},{status:405,headers});
          body.id=new URL(req.url).searchParams.get("id");
        }else{
          if(req.method!=="POST")return Response.json({error:"Méthode refusée."},{status:405,headers});
          const reader=req.body?.getReader();if(!reader)return Response.json({error:"Requête invalide."},{status:400,headers});
          let size=0,parts=[];
          while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096){await reader.cancel();return Response.json({error:"Requête trop longue."},{status:413,headers})}parts.push(value)}
          const bytes=new Uint8Array(size);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.byteLength}
          try{body=JSON.parse(new TextDecoder().decode(bytes));if(!body||typeof body!=="object"||Array.isArray(body))throw Error()}catch{return Response.json({error:"Requête invalide."},{status:400,headers})}
        }
        return Response.json(await this.mystery.request(action,req.headers.get("X-Mystery-Player"),body),{headers});
      }catch(e){return Response.json({error:e.status?e.message:"Jeu temporairement indisponible."},{status:e.status||500,headers})}
    }
    // Not routed by the public Worker: clients can only claim through a joined radio socket.
    if(req.method==="POST"&&(path==="/leaderboard-read"||path==="/leaderboard-claim")){
      const input=await req.json();
      return Response.json(await this.leaderboard.request(path.endsWith("claim")?"claim":"read",input));
    }
    // Only the outer Worker can route here; browser requests never reach this path.
    if(new URL(req.url).pathname==="/private-attempt"&&req.method==="POST"){
      const allowed=await this.ctx.storage.transaction(async tx=>{
        const previous=await tx.get("rate");
        const result=checkPrivateRate(previous,Date.now());
        if(result.allowed)await tx.put("rate",result.state);
        return result.allowed;
      });
      return new Response(null,{status:allowed?204:429});
    }
    return this.room.fetch(req);
  }
  async alarm(){await this.dossier.expire()}
  webSocketMessage(socket,message){return this.room.message(socket,message)}
  webSocketClose(socket,code,reason){this.room.close(socket);try{socket.close(code===1006?1011:code,reason)}catch{}}
  webSocketError(socket){this.room.close(socket);try{socket.close(1011,"Connection error")}catch{}}
}
export default {
  async fetch(request,env){
    const url=new URL(request.url);
    if(url.pathname.startsWith("/dossier-api/")){
      const headers={"Cache-Control":"no-store","Referrer-Policy":"no-referrer"};
      const error=(message,status)=>Response.json({error:message},{status,headers});
      if(request.headers.get("Origin")&&request.headers.get("Origin")!==url.origin)return error("Accès refusé.",403);
      const enabled=dossierEnabled(env);
      if(url.pathname==="/dossier-api/config"&&request.method==="GET")return Response.json({enabled},{headers});
      if(!enabled)return error("Mode essai : collecte réelle désactivée.",503);
      if(request.method!=="POST")return error("Méthode refusée.",405);
      if(request.headers.get("Origin")!==url.origin)return error("Accès refusé.",403);
      if(url.pathname==="/dossier-api/create"){
        const ip=request.headers.get("CF-Connecting-IP")||"unknown";
        const limiter=env.RADIO_ROOM.get(env.RADIO_ROOM.idFromName("dossier-create-rate:"+ip));
        if((await limiter.fetch("https://internal/private-attempt",{method:"POST"})).status!==204)return error("Trop de demandes.",429);
        const id=crypto.randomUUID();
        const target=new URL("/dossier-api/"+id+"/create",url);
        return env.RADIO_ROOM.get(env.RADIO_ROOM.idFromName("ride-dossier:"+id)).fetch(new Request(target,request));
      }
      const match=url.pathname.match(/^\/dossier-api\/([0-9a-f-]{36})\/([a-z-]+)$/);
      if(!match||!DOSSIER_ID.test(match[1])||match[2]==="create")return error("Dossier indisponible.",404);
      return env.RADIO_ROOM.get(env.RADIO_ROOM.idFromName("ride-dossier:"+match[1])).fetch(request);
    }
    if(url.pathname.startsWith("/babillard-api/")){
      if(request.headers.get("Origin")&&request.headers.get("Origin")!==url.origin)return new Response("Forbidden",{status:403});
      return env.RADIO_ROOM.get(env.RADIO_ROOM.idFromName("community-board-v1")).fetch(request);
    }
    if(url.pathname.startsWith("/mystere-api/")){
      // Same-origin API; no additional database binding or cross-origin access.
      if(request.headers.get("Origin")&&request.headers.get("Origin")!==url.origin)return new Response("Forbidden",{status:403});
      return env.RADIO_ROOM.get(env.RADIO_ROOM.idFromName("mystery-competition-v1")).fetch(request);
    }
    if(url.pathname==="/radio"){
      if(request.headers.get("Upgrade")?.toLowerCase()!=="websocket")return new Response("WebSocket required",{status:426});
      const room=url.searchParams.get("room");
      let key=room;
      if(room==="private"){
        key=privateRoomKey(url.searchParams.get("code"));
        if(!key)return new Response("Four digits required",{status:400});
        // Rate limit PIN-room connection attempts per connecting IP. No PIN list is exposed.
        const ip=request.headers.get("CF-Connecting-IP")||"unknown";
        const limiter=env.RADIO_ROOM.get(env.RADIO_ROOM.idFromName("private-rate:"+ip));
        const allowed=await limiter.fetch("https://internal/private-attempt",{method:"POST"});
        if(allowed.status!==204)return new Response("Too many private room connections; retry in one minute",{status:429});
      }else if(!["innu","fr","en"].includes(room))return new Response("Unknown channel",{status:400});
      return env.RADIO_ROOM.get(env.RADIO_ROOM.idFromName(key)).fetch(request);
    }
    return env.ASSETS.fetch(request);
  }
};
