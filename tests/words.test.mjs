import assert from "node:assert/strict";
import {WordGame,PUZZLES,wordView,fitsLetters,ROUND_MS,REVEAL_MS,ROUNDS,MAX_PLAYERS} from "../src/word-core.mjs";
import {Room} from "../src/room-core.mjs";
function storage(){const data=new Map();let q=Promise.resolve();const st={get:async k=>structuredClone(data.get(k)),put:async(k,v)=>data.set(k,structuredClone(v)),transaction(fn){const p=q.then(()=>fn(st));q=p.catch(()=>{});return p}};return st}
assert.ok(PUZZLES.length>=15);for(const p of PUZZLES){assert.ok(p.words.length>=10);for(const w of p.words)assert.ok(fitsLetters(w,p.word))}
assert.equal(fitsLetters("MONT",["M","O","N","T","A","G","N","E"]),true);
assert.equal(fitsLetters("MOM",["M","O","N","T","A","G","N","E"]),false);
const db=storage();let engine=new WordGame(db);let now=100000;
const a={id:"a",name:"Shann"},b={id:"b",name:"Arno"},c={id:"c",name:"Visiteur"};let online=[a.id,b.id,c.id];
const req=(who,action,body={})=>engine.request(who,action,body,()=>online,now);
let response=await req(a,"join");assert.equal(response.game.phase,"lobby");assert.equal(response.game.players.length,1);
await req(b,"join");response=await req(a,"start");assert.equal(response.game.phase,"round");
let g=response.game;assert.equal(g.players.length,2);
assert.equal(g.puzzles.length,ROUNDS);assert.equal(new Set(g.puzzles).size,ROUNDS);
const puzzle=PUZZLES[g.puzzles[0]],view=wordView(g,now,a.id);
assert.equal(view.answer,null);assert.deepEqual(view.examples,[]);assert.equal(view.joined,true);assert.ok(!("puzzles" in view));
assert.equal((await req(c,"join")).result.code,"busy");
assert.equal((await req(c,"submit",{word:puzzle.word,gameId:g.id,round:1})).result.code,"closed");
assert.equal((await req(a,"submit",{word:puzzle.word,gameId:"old",round:1})).result.code,"closed");
assert.equal((await req(a,"submit",{word:"ZZZ",gameId:g.id,round:1})).result.code,"letters");
let accepted=await req(a,"submit",{word:puzzle.word.toLowerCase(),gameId:g.id,round:1});
assert.equal(accepted.result.points,puzzle.word.length*2+5);
assert.equal((await req(a,"submit",{word:puzzle.word,gameId:g.id,round:1})).result.code,"duplicate");
accepted=await req(b,"submit",{word:puzzle.words[1],gameId:g.id,round:1});
assert.equal(accepted.result.points,puzzle.words[1].length*2);
assert.deepEqual(wordView(accepted.game,now,a.id).myWords,[puzzle.word]);
assert.deepEqual(wordView(accepted.game,now,b.id).myWords,[puzzle.words[1]]);
assert.ok(accepted.game.seq>g.seq);
engine=new WordGame(db);
now+=ROUND_MS;
g=(await req(a,"state")).game;assert.equal(g.phase,"reveal");assert.equal(wordView(g,now,a.id).answer,puzzle.word);
assert.equal((await req(a,"submit",{word:puzzle.words[2],gameId:g.id,round:1})).result.code,"closed");
now+=REVEAL_MS;
g=(await req(b,"state")).game;assert.equal(g.phase,"round");assert.equal(g.round,1);assert.deepEqual(g.players[0].words,[]);
assert.equal((await req(a,"submit",{word:puzzle.word,gameId:g.id,round:1})).result.code,"closed");
now+=(ROUND_MS+REVEAL_MS)*(ROUNDS-1);
g=(await req(a,"state")).game;assert.equal(g.phase,"done");assert.equal(g.players.length,2);
g=(await req(a,"join")).game;assert.equal(g.phase,"lobby");assert.equal(g.players.length,1);assert.equal(g.players[0].score,0);
const separate=new WordGame(storage());assert.equal((await separate.request(c,"state",{},()=>online,now)).game.players.length,0);
for(let i=0;i<MAX_PLAYERS+2;i++){const player={id:"p"+i,name:"P"+i};online.push(player.id);await req(player,"join")}
assert.equal((await req(a,"state")).game.players.length,MAX_PLAYERS);
console.log("PASS : lettres, 15 défis français, cinq manches, scores, délai, validation serveur, doublons, stockage, huit joueurs, isolation des canaux.");

// Exercise the actual radio WebSocket entrypoint, including an authenticated kick.
class Socket{readyState=1;messages=[];serializeAttachment(x){this.attachment=structuredClone(x)}deserializeAttachment(){return this.attachment}send(x){this.messages.push(typeof x==="string"?JSON.parse(x):x)}close(){this.readyState=3}}
const sockets=[];const ctx={storage:storage(),getWebSockets:()=>sockets,acceptWebSocket:s=>sockets.push(s)};
const room=new Room(ctx,null,"test-only-password-very-long");
const post=(s,body)=>room.message(s,JSON.stringify(body));
async function add(name){let s=new Socket();room.accept(s);await post(s,{type:"join",name,protocol:6});return s}
let one=await add("RévoluShann"),two=await add("Visiteur");
assert.equal(one.messages.find(m=>m.type==="welcome").wordsVersion,1);
await post(one,{type:"wordsJoin"});await post(two,{type:"wordsJoin"});
await post(one,{type:"wordsStart"});
let shared=two.messages.filter(m=>m.type==="wordsState").at(-1);
assert.equal(shared.players.length,2);assert.equal(shared.phase,"round");assert.equal(shared.answer,null);
await post(one,{type:"adminLogin",password:"test-only-password-very-long"});
await post(one,{type:"adminKick",targetId:two.attachment.id});assert.equal(two.readyState,3);
await post(one,{type:"wordsState"});
assert.equal(one.messages.filter(m=>m.type==="wordsState").at(-1).players.length,1);
console.log("PASS : jeu en ligne dans le canal radio, diffusion du classement et expulsion V12 conservée.");
