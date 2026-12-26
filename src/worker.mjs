import { DurableObject } from "cloudflare:workers";
import { Room } from "./room-core.mjs";

export class RadioRoom extends DurableObject {
  constructor(ctx,env){super(ctx,env);this.room=new Room(ctx)}
  fetch(req){return this.room.fetch(req)}
  webSocketMessage(socket,message){this.room.message(socket,message)}
  webSocketClose(socket,code,reason){this.room.close(socket);try{socket.close(code===1006?1011:code,reason)}catch{}}
  webSocketError(socket){this.room.close(socket);try{socket.close(1011,"Connection error")}catch{}}
}
export default {
  async fetch(request,env){
    const url=new URL(request.url);
    if(url.pathname==="/radio"){
      if(request.headers.get("Upgrade")?.toLowerCase()!=="websocket")return new Response("WebSocket required",{status:426});
      const room=url.searchParams.get("room");
      if(!["innu","fr","en"].includes(room))return new Response("Unknown channel",{status:400});
      return env.RADIO_ROOM.get(env.RADIO_ROOM.idFromName(room)).fetch(request);
    }
    return env.ASSETS.fetch(request);
  }
};
