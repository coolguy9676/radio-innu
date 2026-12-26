import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
import {MysteryGame,MODEL} from "../src/mystery-core.mjs";
const html=readFileSync(new URL("../public/Mystere-Maliotenam.html",import.meta.url),"utf8"),script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
function makeNode(tag="div"){
 const attrs=new Map(),classes=new Set(),listeners=new Map();
 const ctx=new Proxy({},{get:(_,k)=>k==="measureText"?()=>({width:50}):()=>{},set:()=>true});
 return {tagName:tag.toUpperCase(),children:[],dataset:{},style:{setProperty(){}},textContent:"",innerHTML:"",hidden:false,disabled:false,value:"",
  classList:{add(k){classes.add(k)},toggle(k,on){on?classes.add(k):classes.delete(k)},contains:k=>classes.has(k)},
  append(...items){this.children.push(...items)},replaceChildren(...items){this.children=items},get lastElementChild(){return this.children.at(-1)},
  setAttribute(k,v){attrs.set(k,v)},getAttribute:k=>attrs.get(k),addEventListener(k,fn){listeners.set(k,fn)},focus(){},click(){if(!this.disabled)return this.onclick?.()},
  getContext:()=>ctx,getBoundingClientRect:()=>({width:360,height:380,left:0,top:0}),toDataURL:()=>"",play:async()=>{},pause(){},setPointerCapture(){}};
}
const ids=new Map([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],makeNode()]));const $=id=>ids.get(id);
for(const n of ["readyDialog","mobileDan","nextRound","newRound","quitRound"])$(n).hidden=true;
$("confirm").disabled=true;
const records=new Map();let pending=Promise.resolve();
const storage={get:async k=>structuredClone(records.get(k)),put:async(k,v)=>records.set(k,structuredClone(v)),transaction(fn){const task=pending.then(()=>fn(storage));pending=task.catch(()=>{});return task}};
const game=new MysteryGame(storage),local=new Map(),body=makeNode();
let networkCalls=0;
const fakeFetch=async(path,opts)=>{
 const url=new URL(path,"https://test.local");const action=url.pathname.split("/").at(-1);
 const input=opts.method==="GET"?{id:url.searchParams.get("id")}:JSON.parse(opts.body);
 try{networkCalls++;const res=await game.request(action,opts.headers["X-Mystery-Player"],input);return{ok:true,status:200,json:async()=>res}}catch(e){return{ok:false,status:e.status||500,json:async()=>({error:e.message})}}
};
const window={addEventListener(){},scrollTo(){}};const sandbox={document:{getElementById:$,createElement:makeNode,body,hidden:false},window,parent:window,location:{href:"https://test.local/Mystere-Maliotenam.html",origin:"https://test.local",hash:""},history:{replaceState(){}},URL,Date,Math,Map,Set,Intl,crypto,AbortController,fetch:fakeFetch,localStorage:{getItem:k=>local.get(k)||null,setItem:(k,v)=>local.set(k,v)},matchMedia:q=>({matches:q.includes("max-width"),addEventListener(){}}),devicePixelRatio:2,innerWidth:390,performance,ResizeObserver:class{observe(){}},addEventListener(){},requestAnimationFrame(){},setTimeout(){return 1},clearTimeout(){},setInterval(){},confirm:()=>true,console};
vm.createContext(sandbox);vm.runInContext(script,sandbox);
await new Promise(r=>setImmediate(r));await pending;await new Promise(r=>setImmediate(r));
assert.equal($("readyDialog").hidden,false);
$("nickname").value="Test tactile";
await $("readyForm").onsubmit({preventDefault(){}});
assert.equal($("readyDialog").hidden,true);
const key=local.get("radio-innu-mystery-player");
const account=records.get("mystere:player:"+key);assert(account?.run);const answer=MODEL[account.run.target-1];
// A real user chooses the street/color and taps the large card.
vm.runInContext("mobileSync()",sandbox);
$("mobileColor").value=answer.color[0];$("mobileColor").onchange({target:$("mobileColor")});
const card=$("mobileCards").children.find(n=>Number(n.dataset.houseId)===answer.id);
assert(card&&!card.disabled);card.click();
assert.equal($("mobileAction").disabled,false);assert.match($("mobileAction").textContent,/Confirmer la maison/);
$("mobileAction").click();
await new Promise(r=>setImmediate(r));await pending;await new Promise(r=>setImmediate(r));vm.runInContext("mobileSync()",sandbox);
const saved=records.get("mystere:player:"+key).run;
assert.equal(saved.captured[0],answer.id);assert(saved.score>0);
assert.equal($("mobileAction").textContent,"Mission suivante");assert.equal($("mobileAction").disabled,false);
assert(networkCalls>=4);console.log("PASS : script complet mobile, ouverture du défi, choix tactile, réponse validée par le moteur serveur, score persistant et mission suivante");
