import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
// Test the added bridge in isolation, not the original game's code.
const html=readFileSync(new URL("../public/REVOLUSHANN-MILLION.html",import.meta.url),"utf8");
const bridge=html.slice(html.indexOf("// Radio Innu / Maliotenam Virtuel bridge"),html.indexOf("function beep(type="));
const events={},sent=[],name={textContent:""},status={textContent:""},parent={postMessage(v){sent.push(v)}};let now=100000;
class FakeDate extends Date{static now(){return now}}
const sandbox={locations:[{x:100,y:200}],W:3300,H:2200,vehicles:Array.from({length:11},()=>({})),player:{x:100,y:200,angle:0},s:{vehicle:10},parent,window:{},location:{origin:"https://example.test"},document:{referrer:""},Date:FakeDate,Math,Map,URL,$:id=>id==="communityStatus"?status:name,addEventListener:(n,fn)=>events[n]=fn};
vm.createContext(sandbox);vm.runInContext(bridge,sandbox);
const post=(data,origin="https://example.test",source=parent)=>events.message({source,origin,data:{source:"radio-innu",...data}});
const run=code=>vm.runInContext(code,sandbox);
post({type:"config",active:true,connected:true,name:"Shann"});
assert.equal(name.textContent,"Shann");run("villageFrame(.017)");assert.equal(sent.at(-1).type,"pose");
assert.equal(sent.at(-1).vehicle,10);
post({type:"peer",player:{id:"arno",name:"Arno",x:120,y:220,angle:0,vehicle:2}});
assert.match(status.textContent,/1 autre joueur/);
post({type:"peer",player:{id:"bad",name:"Bad",x:99999,y:220,angle:0,vehicle:2}});
assert.equal(run("villagePeers.size"),1);
post({type:"remove",id:"arno"},"https://evil.test");assert.equal(run("villagePeers.size"),1);
post({type:"remove",id:"arno"});assert.equal(run("villagePeers.size"),0);
post({type:"config",active:false,connected:false,name:"Shann"});now+=5000;const count=sent.length;run("villageFrame(.017)");assert.equal(sent.length,count);
console.log("PASS : pont du jeu, nom radio, position, présence des joueurs, validation, messages extérieurs refusés et pause");
