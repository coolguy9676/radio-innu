import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const html=readFileSync(new URL("../public/index.html",import.meta.url),"utf8");
const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
function node(tag="div"){
 let n={tagName:tag.toUpperCase(),children:[],style:{setProperty(){}},dataset:{},classList:{add(){},remove(){},toggle(){}},attributes:{},textContent:"",value:"",disabled:false,
 setAttribute(k,v){this.attributes[k]=v},append(...a){this.children.push(...a)},replaceChildren(...a){this.children=a},addEventListener(){},querySelector(){return this.inner||(this.inner=node("span"))},focus(){},scrollIntoView(){},showModal(){this.open=true},close(){this.open=false}};
 Object.defineProperties(n,{firstElementChild:{get(){return this.children[0]}},firstChild:{get(){return this.children[0]}}});return n;
}
const ids=new Map([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],node()]));
const fx=[...html.matchAll(/<button[^>]*data-effect="([^"]+)"[^>]*>/g)].map(m=>{const e=m[1]==="cheers"?ids.get("cheers"):node("button");e.dataset.effect=m[1];return e});
const wrapper=node(),iframeMessages=[];ids.get("villageFrame").contentWindow={postMessage(v){iframeMessages.push(v)}};
const doc={getElementById:id=>ids.get(id),querySelector:()=>wrapper,querySelectorAll:q=>q==="[data-effect]"?fx:[],documentElement:{},createElement:node,createTextNode:String,addEventListener(){},activeElement:null};
let time=100000;const RealDate=Date;class FakeDate extends RealDate{static now(){return time}}
const sent=[];class WebSocket{static OPEN=1;readyState=1;constructor(url="wss://example.test/radio"){this.url=url}send(v){sent.push(JSON.parse(v))}close(){this.readyState=3}}
const listeners={};const sandbox={document:doc,window:{addEventListener(k,v){listeners[k]=v}},location:{search:"",protocol:"https:",origin:"https://example.test",hostname:"example.test",host:"example.test"},URL,URLSearchParams,Date:FakeDate,WebSocket,console,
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

execute('villageVersion=1;myId="self";openVillage()');
assert.equal(ids.get("villagePanel").hidden,false);
assert.equal(ids.get("villageFrame").src,"REVOLUSHANN-MILLION.html");
assert.match(ids.get("villageStatus").textContent,/1 player/);
listeners.message({source:ids.get("villageFrame").contentWindow,origin:"https://example.test",data:{source:"innu-village",type:"pose",x:100,y:100,angle:0,vehicle:10}});
assert.equal(sent.at(-1).type,"villagePose");
const prev=sent.length;
listeners.message({source:{},origin:"https://example.test",data:{source:"innu-village",type:"pose",x:100,y:100,angle:0,vehicle:10}});
assert.equal(sent.length,prev);
execute('closeVillage()');
assert.equal(ids.get("villagePanel").hidden,true);
assert.equal(sent.at(-1).type,"villageLeave");
console.log("PASS : ouverture village, statut en ligne, message de position autorisé, expéditeur externe refusé, fermeture");

execute('openMystery()');
assert.equal(ids.get("mysteryPanel").hidden,false);
assert.equal(ids.get("mysteryFrame").src,"Mystere-Maliotenam.html?v=8");
execute('openVillage()');
assert.equal(ids.get("mysteryPanel").hidden,true);
assert.equal(ids.get("villagePanel").hidden,false);
execute('openMystery()');
assert.equal(ids.get("villagePanel").hidden,true);
assert.equal(ids.get("mysteryPanel").hidden,false);
execute('closeMystery()');
assert.equal(ids.get("mysteryPanel").hidden,true);
console.log("PASS : lancement et fermeture Mystère, alternance des jeux sans couper la radio");

// The public interface exposes removal controls only after server-confirmed admin access.
execute('setLang("fr");joined=true;myId="self";adminVersion=1;ws=new WebSocket();people=[{id:"self",name:"Shann"},{id:"guest",name:"Visiteur"}];render()');
assert.equal(ids.get("adminAccess").disabled,false);
assert.equal(ids.get("members").children[1].children.length,3);
ids.get("adminAccess").onclick();assert.equal(ids.get("adminDialog").open,true);
ids.get("adminPassword").value="test-only-password-very-long";
ids.get("adminForm").onsubmit({preventDefault(){}});
assert.deepEqual(sent.at(-1),{type:"adminLogin",password:"test-only-password-very-long"});
assert.equal(ids.get("adminPassword").value,"");
execute('clearAdminPending();isAdmin=true;render()');
const kick=ids.get("members").children[1].children.at(-1);
assert.equal(kick.textContent,"Expulser");kick.onclick();
assert.equal(ids.get("kickName").textContent,"Visiteur");
ids.get("kickForm").onsubmit({preventDefault(){}});
assert.deepEqual(sent.at(-1),{type:"adminKick",targetId:"guest"});
execute('isAdmin=false;ws=new WebSocket("wss://untrusted.test/radio");render()');
ids.get("adminAccess").onclick();assert.match(ids.get("feedback").textContent,/site sécurisé/);
assert.equal(ids.get("members").children[1].children.length,3);
console.log("PASS : accès admin, mot de passe effacé, confirmation d'expulsion, aucune commande admin pour visiteurs, authentification refusée vers serveur externe.");

// Word game panel plus touch tile entry, countdown, scores, and radio compatibility.
execute('setLang("fr");resetWords();openWords();joined=false;renderWords()');
assert.equal(ids.get("wordsPanel").hidden,false);
assert.equal(ids.get("wordsRadioConnect").hidden,false);
assert.equal(ids.get("wordsJoin").disabled,true);
execute('joined=true;wordsVersion=1;myId="self";ws=new WebSocket();wordsState={id:"match",seq:1,phase:"lobby",round:0,total:5,deadline:0,serverTime:Date.now(),tiles:[],hint:"",players:[],myWords:[],joined:false};renderWords()');
assert.equal(ids.get("wordsRadioConnect").hidden,true);
assert.equal(ids.get("wordsJoin").disabled,false);ids.get("wordsJoin").onclick();assert.deepEqual(sent.at(-1),{type:"wordsJoin"});
execute('wordsState.joined=true;wordsState.players=[{id:"self",name:"Shann",score:0},{id:"friend",name:"Arno",score:0}];renderWords()');
assert.equal(ids.get("wordsStart").disabled,false);ids.get("wordsStart").onclick();assert.deepEqual(sent.at(-1),{type:"wordsStart"});
execute('wordsState={...wordsState,phase:"round",round:1,deadline:Date.now()+45000,tiles:["O","M","N","T","A","G","N","E"],hint:"Relief du Nord."};wordsClock=0;renderWords()');
assert.equal(ids.get("wordsPlay").hidden,false);assert.equal(ids.get("wordsTimer").textContent,"45 s");
const firstTile=ids.get("wordsTiles").children[0];firstTile.onclick();
assert.equal(ids.get("wordsInput").value,"O");assert.equal(firstTile.disabled,true);
ids.get("wordsInput").value="MONT";ids.get("wordsForm").onsubmit({preventDefault(){}});
assert.deepEqual(sent.at(-1),{type:"wordsSubmit",word:"MONT",gameId:"match",round:1});
execute('wordsState.players[0].score=8;wordsState.myWords=["MONT"];wordMessage={code:"accepted",word:"MONT",points:8};renderWords()');
assert.match(ids.get("wordsMsg").textContent,/8 pts/);assert.match(ids.get("wordsFound").textContent,/MONT/);
assert.equal(ids.get("wordsPlayers").children[0].children[1].textContent,"8 pts");
execute('openVillage()');assert.equal(ids.get("wordsPanel").hidden,true);assert.equal(ids.get("villagePanel").hidden,false);
console.log("PASS : bouton de jeu, mode hors ligne, salon multijoueur, tuiles, chronomètre, pointage, et jeu compatible avec la radio.");
