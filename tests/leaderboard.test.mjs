import assert from "node:assert/strict";
import {Leaderboard,checkpoint,REWARD,validPlayerKey} from "../src/leaderboard-core.mjs";
import {Room} from "../src/room-core.mjs";
const data=new Map();let queue=Promise.resolve();
const storage={get:async k=>structuredClone(data.get(k)),put:async(k,v)=>data.set(k,structuredClone(v)),transaction(fn){const task=queue.then(()=>fn(storage));queue=task.catch(()=>{});return task}};
let now=100000;const realNow=Date.now;Date.now=()=>now;
class Socket{readyState=1;messages=[];serializeAttachment(a){this.a=structuredClone(a)}deserializeAttachment(){return this.a}send(d){this.messages.push(JSON.parse(d))}close(){this.readyState=3}}
const board=new Leaderboard(storage);
function channel(){const sockets=[];const local={get:async()=>0,transaction:async f=>f({get:async()=>0,put:async()=>{}})};return new Room({storage:local,getWebSockets:()=>sockets,acceptWebSocket:s=>sockets.push(s)},(action,body)=>board.request(action,body))}
const post=(r,s,d)=>r.message(s,JSON.stringify(d));
async function join(r,name,key){const s=new Socket();r.accept(s);await post(r,s,{type:"join",name,protocol:6,playerKey:key});return s}
const pose=(r,s,n)=>post(r,s,{type:"villagePose",...checkpoint(n),vehicle:10,angle:0});
const result=s=>s.messages.filter(m=>m.type==="ranking").at(-1);
try{
 const a=channel(),b=channel(),ak=crypto.randomUUID(),bk=crypto.randomUUID();
 assert(validPlayerKey(ak));const shann=await join(a,"Shann",ak),arno=await join(b,"Arno",bk);
 await post(a,shann,{type:"rankingClaim",total:999999});assert.equal(result(shann).result,"position");
 now+=1000;pose(a,shann,0);await post(a,shann,{type:"rankingClaim",reward:900000});
 assert.equal(result(shann).total,REWARD);assert.equal(result(shann).result,"collected");
 now+=1000;pose(a,shann,1);await post(a,shann,{type:"rankingClaim"});assert.equal(result(shann).result,"wait");
 pose(b,arno,0);await post(b,arno,{type:"rankingClaim"});assert.equal(result(arno).leaders.length,2);
 now+=10000;pose(a,shann,0);await post(a,shann,{type:"rankingClaim"});assert.equal(result(shann).result,"far");
 now+=1000;pose(a,shann,1);await post(a,shann,{type:"rankingClaim"});assert.equal(result(shann).total,2000);
 assert.equal(result(shann).leaders[0].name,"Shann");
 const restarted=new Leaderboard(storage);const after=await restarted.request("read",{key:ak,name:"Shann"});
 assert.equal(after.total,2000);assert.equal(after.claims,2);assert(!JSON.stringify(after).includes(ak));
 // Simultaneous claims with the same browser token cannot double-credit.
 now+=10000;const request={key:ak,name:"Shann",pose:{...checkpoint(2),at:now}};
 const pair=await Promise.all([restarted.request("claim",request),restarted.request("claim",request)]);
 assert.equal(pair.filter(r=>r.result==="collected").length,1);assert.equal(pair.at(-1).total,3000);
 const read=await restarted.request("read",{key:bk,name:"Arno"});
 assert.equal(read.leaders[0].total,3000);assert.equal(read.total,1000);
 console.log("PASS : classement global, deux canaux, bonus fixé par serveur, distance, délai, sauvegarde après redémarrage, concurrence et identité privée");
}finally{Date.now=realNow}
