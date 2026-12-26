import assert from "node:assert/strict";
import {MysteryGame,MODEL} from "../src/mystery-core.mjs";
import {readFileSync} from "node:fs";
const data=new Map();let queue=Promise.resolve();
const storage={get:async k=>structuredClone(data.get(k)),put:async(k,v)=>data.set(k,structuredClone(v)),transaction(fn){const task=queue.then(()=>fn(storage));queue=task.catch(()=>{});return task}};
let now=1_000_000;let originalNow=Date.now;Date.now=()=>now;
const keyA=crypto.randomUUID(),keyB=crypto.randomUUID();
const game=new MysteryGame(storage);
const req=(action,key,body)=>game.request(action,key,body);
const current=k=>data.get("mystere:player:"+k).run;
try{
 const [a,b]=await Promise.all([req("start",keyA,{name:"Shann",target:96}),req("start",keyB,{name:"Arno"})]);
 assert(!("target" in a.run));assert.equal(a.run.totalHouses,96);assert.equal(a.run.totalVehicles,151);
 // Read the server's internal answer only in unit tests.
 const initialA=current(keyA);
 await assert.rejects(req("guess",keyB,{id:a.run.id,houseId:initialA.target}),/introuvable/);
 await assert.rejects(req("start",keyA,{name:"Shann"}),/déjà en cours/);
 let leader=await req("top",keyA);
 assert.equal(leader.live.length,2);assert.equal(leader.top.length,0);assert(!JSON.stringify(leader).includes(keyB));
 now+=2000;
 const r=await req("guess",keyA,{id:a.run.id,houseId:initialA.target,score:1e9});
 assert.equal(r.outcome,"success");assert(r.run.score>0&&r.run.score<=1000);assert.equal(r.run.vehicles,MODEL[initialA.target-1].cars.length);
 // Double submissions can't award a second capture.
 await assert.rejects(req("guess",keyA,{id:a.run.id,houseId:initialA.target}),/Aucune mission/);
 const q=await req("guess",keyB,{id:b.run.id,houseId:current(keyB).target});
 assert.equal(q.outcome,"success");
 leader=await req("top",keyA);assert.equal(leader.top.length,2);assert.equal(leader.live.length,2);
 assert(!JSON.stringify(leader).includes(keyA));
 const restarted=new MysteryGame(storage);
 const restored=await restarted.request("run",keyA);
 assert.equal(restored.run.score,r.run.score);
 assert.equal((await restarted.request("top",keyA)).top.length,2);
 await req("next",keyA,{id:a.run.id});
 await assert.rejects(req("guess",keyA,{id:a.run.id,houseId:initialA.target}),/Choisis/);
 now+=65000;
 const expired=await req("timeout",keyA,{id:a.run.id});assert.equal(expired.run.stage,"lost");
 const final=await req("top",keyA);assert.equal(final.top.find(p=>p.name==="Shann").score,r.run.score);
 assert.equal(final.live.length,0);
 const source=readFileSync(new URL("../public/Mystere-Maliotenam.html",import.meta.url),"utf8");
 const model=source.slice(source.indexOf("const houses=")+"const houses=".length,source.indexOf(",totalVehicles=houses"));
 assert.deepEqual(JSON.parse(model),MODEL);
 assert(source.includes('fetch("/mystere-api/"+path'));
 assert(!source.includes("LOCAL_ENGINE_BEGIN"));
 const radio=readFileSync(new URL("../public/index.html",import.meta.url),"utf8");
 assert(radio.includes('https://arno.fontaineshann.workers.dev/Mystere-Maliotenam'));
 console.log("PASS : deux participants simultanés, classement commun et persistant, progression individuelle, contrôle des réponses et doublons, isolation des parties et carte originale");
}finally{Date.now=originalNow}
