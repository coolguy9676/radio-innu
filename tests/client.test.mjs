import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const html=readFileSync(new URL("../public/index.html",import.meta.url),"utf8");
const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
function node(tag="div"){
 let n={tagName:tag.toUpperCase(),children:[],style:{setProperty(){}},dataset:{},classList:{add(){},remove(){},toggle(){}},attributes:{},textContent:"",value:"",disabled:false,
 setAttribute(k,v){this.attributes[k]=v},append(...a){this.children.push(...a)},replaceChildren(...a){this.children=a},addEventListener(){},querySelector(){return this.inner||(this.inner=node("span"))},focus(){},showModal(){},close(){}};
 Object.defineProperties(n,{firstElementChild:{get(){return this.children[0]}},firstChild:{get(){return this.children[0]}}});return n;
}
const ids=new Map([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],node()]));
const fx=[...html.matchAll(/<button[^>]*data-effect="([^"]+)"[^>]*>/g)].map(m=>{const e=m[1]==="cheers"?ids.get("cheers"):node("button");e.dataset.effect=m[1];return e});
const doc={getElementById:id=>ids.get(id),querySelectorAll:q=>q==="[data-effect]"?fx:[],documentElement:{},createElement:node,createTextNode:String,addEventListener(){},activeElement:null};
let time=100000;const RealDate=Date;class FakeDate extends RealDate{static now(){return time}}
const sent=[];class WebSocket{static OPEN=1;readyState=1;send(v){sent.push(JSON.parse(v))}}
const sandbox={document:doc,window:{addEventListener(){}},location:{search:"",protocol:"https:",origin:"https://example.test",hostname:"example.test"},URL,URLSearchParams,Date:FakeDate,WebSocket,console,
 localStorage:{getItem(){return null},setItem(){}},setInterval(){},setTimeout(){return 1},clearTimeout(){},clearInterval(){},crypto:globalThis.crypto};
vm.createContext(sandbox);vm.runInContext(script,sandbox);
const execute=code=>vm.runInContext(code,sandbox);
assert.equal(fx.length,7);assert.equal(ids.get("cheers").disabled,true);
execute('joined=true;ws=new WebSocket();sfxVersion=2;render()');
assert.equal(ids.get("sfxStatus").textContent,"Le serveur doit être mis à jour (V3).");
execute('sfxVersion=3;setSoundCooldown(0);render()');assert.equal(ids.get("cheers").disabled,false);
execute('requestSound("duck")');assert.deepEqual(sent.at(-1),{type:"sfx",effect:"duck"});assert.equal(ids.get("cheers").disabled,true);
execute('acceptSound({effect:"duck",name:"Shann",remainingMs:30000})');assert.match(ids.get("sfxStatus").textContent,/30 s/);
execute('requestSound("horn")');assert.equal(sent.length,1);
time+=30000;execute('updateSoundboard()');assert.equal(ids.get("cheers").disabled,false);
execute('speakerId="somebody";updateSoundboard()');assert.equal(ids.get("cheers").disabled,true);
execute('speakerId=null;setLang("en")');assert.equal(ids.get("sfxStatus").textContent,"Ready · one sound every 30 s per channel.");
console.log("PASS : interface V3, sept boutons, ancien serveur détecté, envoi, délai, blocage pendant la parole et traduction");
