import assert from "node:assert/strict";
import {Room} from "../src/room-core.mjs";
class Socket {
 constructor(){this.readyState=1;this.messages=[]}
 serializeAttachment(x){this.attachment=structuredClone(x)}
 deserializeAttachment(){return this.attachment}
 send(x){this.messages.push(typeof x==="string"?JSON.parse(x):x)}
 close(){this.readyState=3}
}
const sockets=[];
const room=new Room({getWebSockets:()=>sockets,acceptWebSocket:s=>sockets.push(s)});
const add=name=>{const s=new Socket();room.accept(s);room.message(s,JSON.stringify({type:"join",name}));return s};
const a=add("Shann"),b=add("Arno"),c=new Socket();room.accept(c);
const post=(s,v)=>room.message(s,JSON.stringify(v));
assert.equal(room.members().length,2);assert.equal(room.snapshot().speaker,null);
assert.equal(a.messages.find(m=>m.type==="welcome").id,a.attachment.id);
post(a,{type:"ptt"});assert.equal(room.snapshot().speaker,a.attachment.id);
post(b,{type:"ptt"});assert.equal(b.messages.at(-1).type,"busy");
const frame=new ArrayBuffer(3200);
const initial=b.messages.length;
room.message(b,frame);assert.equal(a.messages.at(-1).type,"state");
room.message(a,frame);assert.equal(b.messages.length,initial+1);assert.equal(b.messages.at(-1),frame);
assert.equal(c.messages.length,0);
post(a,{type:"stop"});assert.equal(room.snapshot().speaker,null);
post(b,{type:"ptt"});assert.equal(room.snapshot().speaker,b.attachment.id);
post(b,{type:"chat",text:"Salut!"});assert.equal(a.messages.at(-1).text,"Salut!");
b.close();room.close(b);assert.equal(room.snapshot().speaker,null);assert.equal(a.messages.at(-1).people.length,1);
const otherSockets=[];const other=new Room({getWebSockets:()=>otherSockets,acceptWebSocket:s=>otherSockets.push(s)});
assert.equal(other.snapshot().people.length,0);
console.log("PASS : connexion, exclusivité PTT, audio, chat, déconnexion et isolation des salons");
import {privateRoomKey,checkPrivateRate} from "../src/room-core.mjs";
assert.equal(privateRoomKey("0123"),"private:0123");
assert.notEqual(privateRoomKey("0123"),privateRoomKey("1234"));
assert.equal(privateRoomKey("123"),null);
assert.equal(privateRoomKey("12345"),null);
assert.equal(privateRoomKey("12x4"),null);
assert.equal(privateRoomKey("innu"),null);
let limit=null;
for(let i=0;i<8;i++){let r=checkPrivateRate(limit,1000+i);assert.equal(r.allowed,true);limit=r.state}
assert.equal(checkPrivateRate(limit,1010).allowed,false);
assert.equal(checkPrivateRate(limit,61001).allowed,true);
// Mock persistence and atomic transactions, like the channel's Durable Object.
function makeState(){
 const sockets=[],data=new Map();let queue=Promise.resolve();
 const storage={get:async k=>data.get(k),put:async(k,v)=>{data.set(k,v)},transaction(fn){const pending=queue.then(()=>fn(storage));queue=pending.catch(()=>{});return pending}};
 return {storage,getWebSockets:()=>sockets,acceptWebSocket:s=>sockets.push(s)};
}
let clock=100000;
const actualNow=Date.now;Date.now=()=>clock;
try{
 const stateA=makeState(),stateB=makeState();
 let pinA=new Room(stateA);const pinB=new Room(stateB);
 const join=async(r,name)=>{const s=new Socket();r.accept(s);await r.message(s,JSON.stringify({type:"join",name,protocol:3}));return s};
 const a=await join(pinA,"Shann"),b=await join(pinA,"Arno"),c=await join(pinB,"Guest");
 const post=(r,s,data)=>r.message(s,JSON.stringify(data));
 assert.equal(pinA.snapshot().people.length,2);assert.equal(pinB.snapshot().people.length,1);
 const cBefore=c.messages.length;
 await Promise.all([post(pinA,a,{type:"sfx",effect:"cheers"}),post(pinA,b,{type:"sfx",effect:"duck"})]);
 assert.equal(a.messages.filter(m=>m.type==="sfx").length,1);
 assert.equal(b.messages.filter(m=>m.type==="sfx").length,1);
 assert.equal(a.messages.find(m=>m.type==="sfx").remainingMs,30000);
 assert.equal(c.messages.length,cBefore);
 // Hibernation / reconnect cannot clear the shared cooldown.
 pinA=new Room(stateA);
 const newcomer=await join(pinA,"Nouveau");
 assert.equal(newcomer.messages.at(-1).remainingMs,30000);
 await post(pinA,newcomer,{type:"sfx",effect:"horn"});
 assert.equal(newcomer.messages.at(-1).reason,"cooldown");
 clock+=29999;await post(pinA,b,{type:"sfx",effect:"laugh"});
 assert.equal(b.messages.at(-1).remainingMs,1);
 clock+=1;
 await post(pinA,b,{type:"ptt"});
 await post(pinA,a,{type:"sfx",effect:"applause"});
 assert.equal(a.messages.at(-1).reason,"busy");
 await post(pinA,b,{type:"stop"});
 await post(pinA,a,{type:"sfx",effect:"unknown"});
 assert.equal(a.messages.at(-1).reason,"invalid");
 await post(pinA,a,{type:"sfx",effect:"boing"});
 assert.equal(b.messages.at(-1).effect,"boing");
 // The second channel has its own separate cooldown.
 await post(pinB,c,{type:"sfx",effect:"fart"});
 assert.equal(c.messages.at(-1).effect,"fart");
 // Older clients cannot bypass the new cooldown with the old cheers command.
 await post(pinA,b,{type:"cheers"});
 assert.equal(b.messages.at(-1).reason,"cooldown");
}finally{Date.now=actualNow}
console.log("PASS : canaux privés, sons séparés, anti-flood 30 s partagé et persistant, PTT prioritaire, ancien bouton limité");
// V4 entrance alert to listeners, independent of the manual 30s soundboard.
clock=500000;Date.now=()=>clock;
try{
 const state=makeState(),anotherState=makeState();
 let r=new Room(state);const other=new Room(anotherState);
 const join4=async(room,name)=>{const s=new Socket();room.accept(s);await room.message(s,JSON.stringify({type:"join",name,protocol:4}));return s};
 const a=await join4(r,"Shann"),outside=await join4(other,"Autre canal");
 assert.equal(a.messages.some(m=>m.type==="arrival"),false);
 const b=await join4(r,"Arno");
 assert.deepEqual(a.messages.at(-1),{type:"arrival",name:"Arno",play:true});
 assert.equal(b.messages.some(m=>m.type==="arrival"),false);
 const c=await join4(r,"Invité");
 assert.deepEqual(a.messages.at(-1),{type:"arrival",name:"Invité",play:false});
 assert.equal(outside.messages.some(m=>m.type==="arrival"),false);
 // Rebuilding the handler preserves anti-flood across hibernation.
 r=new Room(state);clock+=8000;
 await r.message(a,JSON.stringify({type:"ptt"}));
 await join4(r,"Pendant la parole");
 assert.equal(a.messages.at(-1).play,false);
 await r.message(a,JSON.stringify({type:"stop"}));
 await join4(r,"Après la parole");
 assert.equal(a.messages.at(-1).play,true);
 await r.message(b,JSON.stringify({type:"sfx",effect:"cheers"}));
 assert.equal(a.messages.at(-1).effect,"cheers");
}finally{Date.now=actualNow}
console.log("PASS : porte d'arrivée isolée au canal, anti-flood de 8 s, silence pendant la parole et indépendance du délai manuel");
// V5 live village: the game sends only a validated position, direction and model.
import {normalizeVillagePose} from "../src/room-core.mjs";
assert.equal(normalizeVillagePose({x:-1,y:20,angle:0,vehicle:10}),null);
assert.equal(normalizeVillagePose({x:20,y:20,angle:0,vehicle:99}),null);
assert.equal(normalizeVillagePose({x:20,y:20,angle:Infinity,vehicle:0}),null);
assert.equal(normalizeVillagePose({x:20,y:20,angle:0,vehicle:10}).vehicle,10);
clock=800000;Date.now=()=>clock;
try{
 const state=makeState(),other=makeState();
 let r=new Room(state);const or=new Room(other);
 async function join5(room,name){const s=new Socket();room.accept(s);await room.message(s,JSON.stringify({type:"join",name,protocol:5}));return s}
 const a=await join5(r,"Shann"),b=await join5(r,"Arno"),silent=await join5(r,"Radio seulement"),elsewhere=await join5(or,"Autre canal");
 function pose(r,p,x,y,vehicle=10){r.message(p,JSON.stringify({type:"villagePose",x,y,angle:0.7,vehicle}))}
 function events(s){return s.messages.filter(m=>m.type?.startsWith("village"))}
 pose(r,a,100,200);assert.deepEqual(events(a).at(-1),{type:"villageSnapshot",players:[]});
 assert.equal(events(b).length,0);
 pose(r,b,105,220,0);assert.equal(events(b).at(-1).players[0].name,"Shann");
 assert.equal(events(a).at(-1).player.name,"Arno");
 assert.equal(events(a).at(-1).player.vehicle,0);
 assert.equal(events(silent).length,0);assert.equal(events(elsewhere).length,0);
 clock+=1200;pose(r,b,120,220,2);assert.equal(events(a).at(-1).player.x,120);
 // DO re-instantiation keeps current positions in its socket attachments.
 r=new Room(state);clock+=1000;pose(r,a,105,201);assert.equal(events(b).at(-1).player.x,105);
 // Reject invalid position and arbitrary garage model.
 const count=events(a).length;pose(r,b,4000,220,99);assert.equal(events(a).length,count);
 r.message(b,JSON.stringify({type:"villageLeave"}));assert.equal(events(a).at(-1).type,"villageRemove");
 clock+=1000;pose(r,b,125,222,2);assert.equal(events(a).at(-1).type,"villagePeer");
 b.close();r.close(b);assert.equal(events(a).at(-1).type,"villageRemove");
}finally{Date.now=actualNow}
console.log("PASS : village V5, présence par canal, coordonnées validées, véhicules visibles, mode radio seul et départ");
