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
// Separate private-room instances never see each other's activity.
const makeRoom=()=>{const ss=[];return new Room({getWebSockets:()=>ss,acceptWebSocket:s=>ss.push(s)})};
const pinA=makeRoom(),pinB=makeRoom(),pinAUser=new Socket(),pinASecond=new Socket(),pinBUser=new Socket();
for(const [r,sock,name] of [[pinA,pinAUser,"Shann"],[pinA,pinASecond,"Arno"],[pinB,pinBUser,"Guest"]]){r.accept(sock);r.message(sock,JSON.stringify({type:"join",name}))}
assert.equal(pinA.snapshot().people.length,2);assert.equal(pinB.snapshot().people.length,1);
const beforeB=pinBUser.messages.length;
pinA.message(pinAUser,JSON.stringify({type:"cheers"}));
assert.deepEqual(pinASecond.messages.at(-1),{type:"cheers",name:"Shann"});
assert.equal(pinBUser.messages.length,beforeB);
const beforeA=pinASecond.messages.length;
pinA.message(pinAUser,JSON.stringify({type:"cheers"}));
assert.equal(pinASecond.messages.length,beforeA);
console.log("PASS : PIN à 4 chiffres, salons privés séparés, limitation des tentatives, effet Santé limité au canal");
