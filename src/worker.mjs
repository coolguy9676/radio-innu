import { DurableObject } from "cloudflare:workers";
import { Room, privateRoomKey, checkPrivateRate } from "./room-core.mjs";

import { Leaderboard } from "./leaderboard-core.mjs";

export class RadioRoom extends DurableObject {
  constructor(ctx,env){
    super(ctx,env);
    this.leaderboard=new Leaderboard(ctx.storage);
    this.room=new Room(ctx,async(action,body)=>{
      const globalBoard=env.RADIO_ROOM.get(env.RADIO_ROOM.idFromName("village-leaderboard-v1"));
      const response=await globalBoard.fetch("https://internal/leaderboard-"+action,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
      if(!response.ok)throw new Error("Leaderboard unavailable");
      return response.json();
    });
  }
  async fetch(req){
    const path=new URL(req.url).pathname;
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
  webSocketMessage(socket,message){return this.room.message(socket,message)}
  webSocketClose(socket,code,reason){this.room.close(socket);try{socket.close(code===1006?1011:code,reason)}catch{}}
  webSocketError(socket){this.room.close(socket);try{socket.close(1011,"Connection error")}catch{}}
}
export default {
  async fetch(request,env){
    const url=new URL(request.url);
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
