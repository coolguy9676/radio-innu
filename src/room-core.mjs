import {WordGame,wordView} from "./word-core.mjs";
import {validPlayerKey} from "./leaderboard-core.mjs";
const MAX_PEOPLE=24;
const TX_LIMIT=45000;
const ROOM_LIMIT=28;
const FRAME_SIZE=3200;
const SOUND_COOLDOWN=30000;
export const SOUND_IDS=new Set(["cheers","laugh","duck","boing","horn","applause","fart"]);
const clean=(v,max)=>typeof v==="string"?v.replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,max):"";
// Each valid four-digit PIN maps to a separate room, including leading zeroes.
export function privateRoomKey(value){return typeof value==="string"&&/^\d{4}$/.test(value)?"private:"+value:null}
export function checkPrivateRate(previous,now){
  const WINDOW=60000,MAX=8;
  const state=previous&&now-previous.start<WINDOW?{...previous}:{start:now,count:0};
  if(state.count>=MAX)return {allowed:false,state};
  state.count++;
  return {allowed:true,state};
}
// Village presence contains only in-game coordinates and a garage vehicle ID.
export function normalizeVillagePose(data,now=Date.now()){
  if(!data||typeof data!=="object")return null;
  const {x,y,angle,vehicle}=data;
  if(![x,y,angle].every(Number.isFinite)||x<0||x>3300||y<0||y>2200||!Number.isInteger(vehicle)||vehicle<0||vehicle>10)return null;
  return {x:Math.round(x*10)/10,y:Math.round(y*10)/10,angle:Math.atan2(Math.sin(angle),Math.cos(angle)),vehicle,at:now};
}
// Administrative access is granted only by the server. Never put the secret in public/index.html.
const MIN_ADMIN_PASSWORD=16,MAX_ADMIN_PASSWORD=128;
const validAdminPassword=value=>typeof value==="string"&&value.length>=MIN_ADMIN_PASSWORD&&value.length<=MAX_ADMIN_PASSWORD;
async function equalPassword(candidate,secret){
  if(!validAdminPassword(candidate)||!validAdminPassword(secret))return false;
  const encoder=new TextEncoder();
  const [a,b]=await Promise.all([candidate,secret].map(v=>crypto.subtle.digest("SHA-256",encoder.encode(v))));
  const x=new Uint8Array(a),y=new Uint8Array(b);let diff=0;
  for(let i=0;i<x.length;i++)diff|=x[i]^y[i];
  return diff===0;
}
export class Room {
  constructor(ctx,rankingRequest=null,adminPassword=null){this.ctx=ctx;this.rate=new WeakMap();this.rankingRequest=rankingRequest;this.adminPassword=validAdminPassword(adminPassword)?adminPassword:null;this.adminRequests=new WeakMap();this.words=new WordGame(ctx.storage)}
  meta(socket){return socket.deserializeAttachment()||{}}
  send(socket,data){try{if(socket.readyState===1)socket.send(typeof data==="string"||data instanceof ArrayBuffer?data:JSON.stringify(data))}catch{}}
  sockets(exclude){return this.ctx.getWebSockets().filter(s=>s!==exclude&&s.readyState===1)}
  members(exclude){return this.sockets(exclude).filter(s=>this.meta(s).name)}
  active(exclude){const now=Date.now();return this.members(exclude).find(s=>this.meta(s).txUntil>now)||null}
  snapshot(exclude){const sockets=this.members(exclude),active=this.active(exclude);return {type:"state",people:sockets.map(s=>{const {id,name,admin}=this.meta(s);return admin===true?{id,name,admin:true}:{id,name}}),speaker:active?this.meta(active).id:null}}
  publish(exclude){const state=this.snapshot(exclude);for(const peer of this.members(exclude))this.send(peer,state)}
  accept(socket){socket.serializeAttachment({id:crypto.randomUUID(),name:"",txUntil:0});this.ctx.acceptWebSocket(socket)}
  async fetch(req){
    if(req.headers.get("Upgrade")?.toLowerCase()!=="websocket")return new Response("WebSocket required",{status:426});
    if(this.sockets().length>=ROOM_LIMIT)return new Response("Channel full",{status:503});
    const pair=new WebSocketPair();this.accept(pair[1]);return new Response(null,{status:101,webSocket:pair[0]});
  }
  allow(socket,type,limit){
    const now=Date.now();let counters=this.rate.get(socket);
    if(!counters){counters={};this.rate.set(socket,counters)}
    let c=counters[type];if(!c||now-c.start>=1000)c=counters[type]={start:now,count:0};
    c.count++;return c.count<=limit;
  }
  villageMembers(exclude){
    const now=Date.now();
    return this.members(exclude).filter(s=>{const m=this.meta(s);return m.protocol>=5&&m.village&&now-m.village.at<16000});
  }
  villagePeer(socket){
    const m=this.meta(socket);
    return {id:m.id,name:m.name,...m.village};
  }
  villageMove(socket,data){
    const m=this.meta(socket);
    if(m.protocol<5||!this.allow(socket,"village",2))return;
    const pose=normalizeVillagePose(data);
    if(!pose)return;
    const entering=!m.village||Date.now()-m.village.at>=16000;
    socket.serializeAttachment({...m,village:pose});
    if(entering)this.send(socket,{type:"villageSnapshot",players:this.villageMembers(socket).map(s=>this.villagePeer(s))});
    const event={type:"villagePeer",player:this.villagePeer(socket)};
    for(const peer of this.villageMembers(socket))this.send(peer,event);
  }
  async ranking(socket,action){
    const m=this.meta(socket);
    if(m.protocol<6||!m.playerKey||!this.rankingRequest||!this.allow(socket,"ranking",2))return;
    try{
      const result=await this.rankingRequest(action,{key:m.playerKey,name:m.name,pose:m.village});
      if(this.meta(socket).playerKey===m.playerKey)this.send(socket,result);
    }catch{this.send(socket,{type:"ranking",result:"unavailable"})}
  }
  villageLeave(socket){
    const m=this.meta(socket);
    if(!m.village)return;
    const {village,...rest}=m;socket.serializeAttachment(rest);
    for(const peer of this.villageMembers(socket))this.send(peer,{type:"villageRemove",id:m.id});
  }
  async arrived(socket){
    const recipients=this.members(socket).filter(peer=>this.meta(peer).protocol>=4);
    if(!recipients.length)return;
    // Arrival alert is separate from the shared manual soundboard cooldown.
    // Repeated connections cannot trigger more than one door sound every 8 seconds.
    let play=false;
    if(!this.active()){
      play=await this.ctx.storage.transaction(async tx=>{
        const now=Date.now(),until=Number(await tx.get("arrivalUntil"))||0;
        if(until>now||this.active())return false;
        await tx.put("arrivalUntil",now+8000);
        return true;
      });
    }
    const name=this.meta(socket).name;
    for(const peer of recipients)this.send(peer,{type:"arrival",name,play});
  }
  async finishJoin(socket,protocol){
    if(protocol>=3)await this.soundStatus(socket);
    await this.arrived(socket);
  }
  async soundStatus(socket,reason=""){
    const until=Number(await this.ctx.storage.get("soundUntil"))||0;
    this.send(socket,{type:"sfxStatus",remainingMs:Math.max(0,until-Date.now()),reason});
  }
  async sound(socket,effect){
    if(!SOUND_IDS.has(effect))return this.soundStatus(socket,"invalid");
    if(this.active())return this.soundStatus(socket,"busy");
    // Shared per-channel cooldown, persisted in storage across hibernation and reconnection.
    const result=await this.ctx.storage.transaction(async tx=>{
      const now=Date.now();
      const until=Number(await tx.get("soundUntil"))||0;
      if(until>now)return {remainingMs:until-now,reason:"cooldown"};
      if(this.active())return {remainingMs:0,reason:"busy"};
      const next=now+SOUND_COOLDOWN;
      await tx.put("soundUntil",next);
      return {remainingMs:SOUND_COOLDOWN,accepted:true};
    });
    if(!result.accepted){this.send(socket,{type:"sfxStatus",...result});return}
    const name=this.meta(socket).name;
    for(const peer of this.members()){
      if(this.meta(peer).protocol>=3)this.send(peer,{type:"sfx",effect,name,remainingMs:result.remainingMs});
      else if(effect==="cheers"&&peer!==socket)this.send(peer,{type:"cheers",name});
    }
  }
  adminResult(socket,code){this.send(socket,{type:"adminResult",code,admin:this.meta(socket).admin===true})}
  async adminLogin(socket,password){
    if(!this.adminPassword)return this.adminResult(socket,"unavailable");
    if(this.meta(socket).admin===true)return this.adminResult(socket,"ok");
    if(this.adminRequests.has(socket))return;
    const attempt={};this.adminRequests.set(socket,attempt);
    try{
      // Limit guessing across reconnects and across all clients in this room.
      const allowed=await this.ctx.storage.transaction(async tx=>{
        const now=Date.now(),previous=await tx.get("adminRate");
        const rate=previous&&now-previous.start<60000?{...previous}:{start:now,count:0};
        if(rate.count>=8)return false;
        rate.count++;await tx.put("adminRate",rate);return true;
      });
      if(!allowed){if(this.adminRequests.get(socket)===attempt)this.adminResult(socket,"rate");return}
      const ok=await equalPassword(password,this.adminPassword);
      const current=this.meta(socket);
      if(this.adminRequests.get(socket)!==attempt||socket.readyState!==1||!current.name||current.kicked)return;
      if(!ok){this.adminResult(socket,"denied");return}
      socket.serializeAttachment({...current,admin:true});
      this.adminResult(socket,"ok");this.publish();
    }catch{if(this.adminRequests.get(socket)===attempt)this.adminResult(socket,"unavailable")}
    finally{if(this.adminRequests.get(socket)===attempt)this.adminRequests.delete(socket)}
  }
  adminLogout(socket){
    this.adminRequests.delete(socket);
    const m=this.meta(socket);
    if(m.admin===true){socket.serializeAttachment({...m,admin:false});this.publish()}
    this.adminResult(socket,"logout");
  }
  adminKick(socket,targetId){
    const m=this.meta(socket);
    if(m.admin!==true||!this.adminPassword)return this.adminResult(socket,"forbidden");
    if(typeof targetId!=="string"||targetId===m.id)return this.adminResult(socket,"invalid");
    const target=this.members().find(s=>this.meta(s).id===targetId);
    if(!target||this.meta(target).admin===true)return this.adminResult(socket,"invalid");
    const targetMeta=this.meta(target);
    this.villageLeave(target);
    // Invalidate the connection before closing it; queued audio/chat can no longer be relayed.
    target.serializeAttachment({id:targetMeta.id,name:"",txUntil:0,kicked:true});
    this.adminRequests.delete(target);
    this.send(target,{type:"kicked"});
    try{target.close(4003,"Removed by administrator")}catch{}
    this.publish(target);
    this.send(socket,{type:"adminKickResult",name:targetMeta.name});
  }
  async wordAction(socket,action,body){
    if(!this.allow(socket,"words",4))return;
    const actor=this.meta(socket);
    if(!actor.name||actor.kicked)return;
    try{
      const response=await this.words.request(actor,action,body,()=>this.members().map(s=>this.meta(s).id));
      if(!response)return;
      const {game,changed,result,now}=response;
      if(result)this.send(socket,{type:"wordsResult",...result});
      for(const peer of changed?this.members():[socket])this.send(peer,wordView(game,now,this.meta(peer).id));
    }catch{this.send(socket,{type:"wordsResult",code:"unavailable"})}
  }
  message(socket,message){
    const m=this.meta(socket);
    if(socket.readyState!==1||m.kicked)return;
    if(message instanceof ArrayBuffer){
      if(message.byteLength!==FRAME_SIZE||!m.name||m.txUntil<=Date.now()||this.active()!==socket||!this.allow(socket,"audio",18))return;
      for(const peer of this.members(socket))this.send(peer,message);
      return;
    }
    if(typeof message!=="string"||message.length>1024||!this.allow(socket,"control",15))return;
    let data;try{data=JSON.parse(message)}catch{return}if(!data||typeof data.type!=="string")return;
    if(data.type==="join"){
      if(m.name)return;
      const name=clean(data.name,24);
      if(!name){this.send(socket,{type:"error",code:"name"});socket.close(1008,"Name required");return}
      if(this.members().length>=MAX_PEOPLE){this.send(socket,{type:"error",code:"full"});socket.close(1013,"Channel full");return}
      const protocol=Number(data.protocol)===6?6:Number(data.protocol)===5?5:Number(data.protocol)===4?4:Number(data.protocol)===3?3:2;socket.serializeAttachment({...m,name,protocol,playerKey:protocol>=6&&validPlayerKey(data.playerKey)?data.playerKey.toLowerCase():null});this.send(socket,{type:"welcome",id:m.id,soundboardVersion:3,arrivalVersion:1,villageVersion:1,rankingVersion:this.rankingRequest?1:0,adminVersion:this.adminPassword?1:0,wordsVersion:1});this.publish();return this.finishJoin(socket,protocol);
    }
    if(!m.name)return;
    switch(data.type){
      case "wordsState":return this.wordAction(socket,"state",data);
      case "wordsJoin":return this.wordAction(socket,"join",data);
      case "wordsLeave":return this.wordAction(socket,"leave",data);
      case "wordsStart":return this.wordAction(socket,"start",data);
      case "wordsSubmit":return this.wordAction(socket,"submit",data);
      case "adminLogin":return this.adminLogin(socket,data.password);
      case "adminLogout":return this.adminLogout(socket);
      case "adminKick":return this.adminKick(socket,data.targetId);
      case "ping":this.send(socket,this.snapshot());if(m.protocol>=3)return this.soundStatus(socket);break;
      case "ptt":{
        const active=this.active();
        if(active&&active!==socket){this.send(socket,{type:"busy"});return}
        if(active===socket){this.send(socket,{type:"grant"});return}
        socket.serializeAttachment({...m,txUntil:Date.now()+TX_LIMIT});this.send(socket,{type:"grant"});this.publish();break;
      }
      case "stop":
        if(m.txUntil){socket.serializeAttachment({...m,txUntil:0});this.publish()}break;
      case "villagePose":this.villageMove(socket,data);break;
      case "villageLeave":this.villageLeave(socket);break;
      case "rankingRead":return this.ranking(socket,"read");
      case "rankingClaim":return this.ranking(socket,"claim");
      case "cheers":return this.sound(socket,"cheers"); // Legacy clients also obey the shared cooldown.
      case "sfx":return this.sound(socket,data.effect);
      case "chat":{
        const text=clean(data.text,180);if(!text||!this.allow(socket,"chat",2))return;
        for(const peer of this.members())this.send(peer,{type:"chat",name:m.name,text});break;
      }
    }
  }
  close(socket){this.adminRequests.delete(socket);this.rate.delete(socket);const m=this.meta(socket);if(m.village)for(const peer of this.villageMembers(socket))this.send(peer,{type:"villageRemove",id:m.id});this.publish(socket)}
}
