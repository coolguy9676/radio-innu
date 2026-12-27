import assert from "node:assert/strict";
import {Room} from "../src/room-core.mjs";
class Socket{
 constructor(){this.readyState=1;this.messages=[]}
 serializeAttachment(v){this.attachment=structuredClone(v)}
 deserializeAttachment(){return this.attachment}
 send(v){this.messages.push(typeof v==="string"?JSON.parse(v):v)}
 close(code){this.readyState=3;this.closeCode=code}
}
function makeContext(){
 const sockets=[],data=new Map();let queue=Promise.resolve();
 const storage={get:async k=>data.get(k),put:async(k,v)=>data.set(k,v),transaction(fn){const p=queue.then(()=>fn(storage));queue=p.catch(()=>{});return p}};
 return {storage,getWebSockets:()=>sockets,acceptWebSocket:s=>sockets.push(s)};
}
const password="test-only-password-very-long";
const ctx=makeContext();
let room=new Room(ctx,null,password);
const post=(r,s,body)=>r.message(s,JSON.stringify(body));
const add=async(r,name,extra={})=>{let s=new Socket();r.accept(s);await post(r,s,{type:"join",name,protocol:6,...extra});return s};
const a=await add(room,"RévoluShann"), b=await add(room,"Visiteur",{admin:true}), c=await add(room,"Autre");
assert.equal(a.messages.find(m=>m.type==="welcome").adminVersion,1);
assert.equal(b.attachment.admin,undefined);
await post(room,b,{type:"adminKick",targetId:a.attachment.id});
assert.equal(a.readyState,1);assert.equal(b.messages.at(-1).code,"forbidden");
await post(room,a,{type:"adminLogin",password:"incorrect-password"});
assert.equal(a.attachment.admin,undefined);
assert.equal(a.messages.at(-1).code,"denied");
await post(room,a,{type:"adminLogin",password});
assert.equal(a.attachment.admin,true);
assert.equal(room.snapshot().people.find(p=>p.id===a.attachment.id).admin,true);
assert.ok(!JSON.stringify(room.snapshot()).includes(password));
assert.ok(!JSON.stringify(a.messages).includes(password));
await post(room,b,{type:"ptt"});
assert.equal(room.snapshot().speaker,b.attachment.id);
await post(room,a,{type:"adminKick",targetId:a.attachment.id});
assert.equal(a.readyState,1);
const oldCount=c.messages.length;
await post(room,a,{type:"adminKick",targetId:b.attachment.id});
assert.equal(b.closeCode,4003);assert.equal(b.messages.at(-1).type,"kicked");
assert.equal(room.snapshot().people.length,2);assert.equal(room.snapshot().speaker,null);
room.message(b,new ArrayBuffer(3200));await post(room,b,{type:"chat",text:"Not allowed"});
assert.equal(c.messages.length,oldCount+1);
assert.equal(a.messages.at(-1).type,"adminKickResult");
await post(room,a,{type:"adminLogout"});assert.equal(a.attachment.admin,false);
await post(room,a,{type:"adminKick",targetId:c.attachment.id});
assert.equal(c.readyState,1);
const again=await add(room,"Visiteur");assert.equal(again.attachment.admin,undefined);
await post(room,again,{type:"adminKick",targetId:c.attachment.id});assert.equal(c.readyState,1);
const separate=new Room(makeContext(),null,password), d=await add(separate,"Autre canal");
await post(separate,d,{type:"adminLogin",password});
await post(separate,d,{type:"adminKick",targetId:c.attachment.id});assert.equal(c.readyState,1);
const noSecret=new Room(makeContext(),null,"short"), n=await add(noSecret,"Admin");
assert.equal(n.messages.find(m=>m.type==="welcome").adminVersion,0);
await post(noSecret,n,{type:"adminLogin",password});assert.equal(n.messages.at(-1).code,"unavailable");
const rateCtx=makeContext();let limit=new Room(rateCtx,null,password);
for(let i=0;i<8;i++){
 let guest=await add(limit,"A"+i);await post(limit,guest,{type:"adminLogin",password:"incorrect-password"});
 assert.equal(guest.messages.at(-1).code,"denied");guest.close(1000);limit.close(guest)
}
limit=new Room(rateCtx,null,password);
const retry=await add(limit,"Admin");
await post(limit,retry,{type:"adminLogin",password});
assert.equal(retry.messages.at(-1).code,"rate");assert.equal(retry.attachment.admin,undefined);
console.log("PASS : mot de passe secret, permissions serveur, expulsion du bon participant, arrêt immédiat de la voix, reconnexion normale, déconnexion admin, séparation des canaux et limite de tentatives persistante.");
