import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
import {MODEL} from "../src/mystery-core.mjs";
const html=readFileSync(new URL("../public/Mystere-Maliotenam.html",import.meta.url),"utf8");
const snippet=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b));
function node(tag="div"){
 const classes=new Set(),a={};
 return {tagName:tag.toUpperCase(),children:[],dataset:{},style:{setProperty(){}},classList:{add(x){classes.add(x)},toggle(x,on){if(on)classes.add(x);else classes.delete(x)},contains:x=>classes.has(x)},textContent:"",hidden:false,disabled:false,value:"",
  append(...nodes){this.children.push(...nodes)},replaceChildren(...nodes){this.children=nodes},get lastElementChild(){return this.children.at(-1)},setAttribute(k,v){a[k]=v},getAttribute:k=>a[k],click(){if(!this.disabled)this.onclick?.()},addEventListener(){}};
}
const nodes=new Map([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],node()]));
const $=id=>{assert(nodes.has(id),id);return nodes.get(id)};
$("readyDialog").hidden=true;$("timer").textContent="00:50";$("attempts").textContent="3";$("capturedCount").textContent="0 / 151";
const actions=[];for(const id of ["startRound","newRound","nextRound","quitRound","confirm"])$(id).onclick=()=>actions.push(id);
$("confirm").disabled=true;
const body=node(),events={},canvas=node("canvas");canvas.addEventListener=(k,fn)=>events[k]=fn;canvas.getBoundingClientRect=()=>({left:0,top:0,width:360,height:400});canvas.setPointerCapture=()=>{};
const sandbox={console,document:{createElement:node,body},$,canvas,matchMedia:()=>({matches:true,addEventListener(){}}),houses:MODEL,streets:[...new Set(MODEL.map(h=>h.street))],
 captured:new Set(),mode:"play",running:true,busy:false,run:{stage:"round",clues:{color:"vert fluo",cars:["blanc","bleu"],neighbors:["rouge"]}},selection:null,deadline:Date.now()+50000,escapeAnim:null,activeCars:h=>h.cars,neighbors:h=>MODEL[h.id]?.cars||[],colorCounts:cs=>cs.join(" · ")||"Aucun",requestAnimationFrame:fn=>fn(),resize(){},draw(){},cameraReset(){},focusPound(){},viewPound:false,Map,Math,Date,zoom:1,base:1,mapW:360,mapH:400,panX:0,panY:0,W:2548,H:1368,danVisiblePos:null,collectDan(){actions.push("dan")},hostSelection:null,
 choose(h){sandbox.selection=h.id;$("confirm").disabled=false;actions.push("select:"+h.id)}};
vm.createContext(sandbox);
vm.runInContext(snippet("// TOUCH_POINTER_V8_BEGIN","// TOUCH_POINTER_V8_END"),sandbox);
vm.runInContext(snippet("// MOBILE_V8_BEGIN","// MOBILE_V8_END"),sandbox);
const exec=s=>vm.runInContext(s,sandbox);
exec("mobileSync()");
assert(body.classList.contains("mobile-playing"));
assert.equal($("mobileCards").children.length,12);
assert.equal($("mobileTimer").textContent,"00:50");
assert.equal($("mobileAction").disabled,true); // Cannot confirm before selection.
$("mobileCards").children[0].click();
assert.equal(sandbox.selection,1);assert.equal($("mobileAction").disabled,false);
assert.equal($("mobileAction").textContent,"Confirmer la maison 1");
$("mobileAction").click();assert.equal(actions.at(-1),"confirm");
exec("captured.add(1);mobileSync()");
assert.equal($("mobileCards").children[0].disabled,true);
$("mobileColor").value="vert fluo";$("mobileColor").onchange({target:$("mobileColor")});
assert.equal($("mobileStreet").value,"-1");
assert.equal($("mobileCards").children.length,MODEL.filter(h=>h.color[0]==="vert fluo").length);
$("mobileMapView").click();assert.equal($("mobileHouseList").hidden,true);assert(body.classList.contains("touch-map"));
const e=(id,x,y)=>({pointerId:id,clientX:x,clientY:y,pointerType:"touch"});
const before=actions.length;
events.pointerdown(e(1,120,100));events.pointerdown(e(2,240,100));events.pointermove(e(2,300,100));assert(sandbox.zoom>1);
events.pointerup(e(2,300,100));events.pointerup(e(1,120,100));
assert.equal(actions.length,before,"pinch must never select a house");
$("mobileListView").click();assert.equal($("mobileHouseList").hidden,false);
exec('running=false;run.stage="between";mobileSync()');assert.equal($("mobileAction").textContent,"Mission suivante");$("mobileAction").click();assert.equal(actions.at(-1),"nextRound");
exec('run.stage="lost";mobileSync()');$("mobileAction").click();assert.equal(actions.at(-1),"newRound");
exec('mode="gps";mobileSync()');assert(!body.classList.contains("mobile-playing"));
console.log("PASS : choix tactile, filtres manuels, confirmation, maison capturée désactivée, mission suivante, zoom à deux doigts sans faux clic, mode normal/GPS");
