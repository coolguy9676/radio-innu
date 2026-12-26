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
