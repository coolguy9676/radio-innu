// Mots du Nord — original shared-letter challenge, validated by the radio server.
// French starter lexicon: each round has a thematic bonus word and compatible shorter words.
const RAW=[
 ["MONTAGNE","Relief qui domine le paysage.","montage mont ange gant mange mangent ment note tome mate atome tango nom mante tan ton mot nage ganté gâte agent menton amont mat émanant"],
 ["CARIBOU","Grand cervidé du Nord.","cri car bac bar boa bouc cour abri cabri cou roi arc courba air boira cuir cru"],
 ["RIVIERE","Cours d’eau qui traverse la forêt.","vire rire rive ire vie rêve verre ver rêver revire virer rivé ivre river"],
 ["SENTIER","Petit chemin dans les bois.","entier serin rien rite rites tire tires tien tiens sien sire nier très entre entiers rentes reste sert tri tris net nets reine reines rient site série sein siens"],
 ["ETOILES","Elles brillent la nuit.","étoile toile toiles île îles liste lit lits lot lots sol sot set tel tels tôle tôles élite leste est été les sel lies lie lotie loties élites"],
 ["AUTOMNE","Saison où les feuilles changent de couleur.","atome mante note tome aune mont ment mon mot nom taon ton toue nue eau une auto matou mute"],
 ["BANQUISE","Glace qui flotte sur la mer.","bas bain bains baies baie bien biens bis bisque buse bus buis ban bans sain saine sein seins unie unies quai quais quasi nue nues une unes"],
 ["PAYSAGE","Vue sur la nature.","page pages pays paye payes âge âges sage sape pas"],
 ["NATUREL","Qui vient de la nature, sans artifice.","nature lune autre rat rue art aune leur antre lent tel net tare rune tan nue une"],
 ["HIVERNAL","Qui appartient à l’hiver.","hiver rival val lire livre lier lien vie air ail hâle rein nier navire ravin haine vil vin"],
 ["SAUMON","Poisson qui remonte les rivières.","son nous nom mon mou mous sou ans usa"],
 ["FORETS","Grands ensembles d’arbres.","forêt forte fortes fort forts fer fers sort sorte sot rot rose ose oser fret frets"],
 ["TORNADE","Tourbillon violent de vent.","tonde onde date dater don doré dort dot rade rate rat art antre nord ronde rond note noter rode"],
 ["CORDAGES","Ensemble de cordes.","cordage corde cordes code codes cage cages sage âge âges rage rages gare gares garde gardes grade grades doré dorés dos rose roc rocs arc arcs car cars sac sacs cas orge orges"],
 ["POISSON","Animal qui vit dans l’eau.","poisons poison soin soins son sons pois pin pins pion pions"]
];
const norm=v=>typeof v==="string"&&v.length<=40?v.trim().normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase():"";
export function fitsLetters(word,tiles){
 const letters=Array.from(tiles);if(!/^[A-Z]{3,10}$/.test(word))return false;
 for(const ch of word){const i=letters.indexOf(ch);if(i<0)return false;letters.splice(i,1)}
 return true;
}
export const PUZZLES=RAW.map(([word,hint,short])=>({word,hint,words:[...new Set([word,...short.split(/\s+/).map(norm).filter(w=>fitsLetters(w,word))])]}));
export const ROUND_MS=45000,REVEAL_MS=6000,ROUNDS=5,MAX_PLAYERS=8;
const key="word-game-v1";
function randomInt(n){const buf=new Uint32Array(1);crypto.getRandomValues(buf);return buf[0]%n}
function shuffle(arr){arr=[...arr];for(let i=arr.length-1;i>0;i--){let j=randomInt(i+1);[arr[i],arr[j]]=[arr[j],arr[i]]}return arr}
function fresh(now){return {id:crypto.randomUUID(),phase:"lobby",players:[],round:0,puzzles:[],tiles:[],deadline:0,updated:now}}
function newRound(g,at){
 g.phase="round";g.tiles=shuffle(PUZZLES[g.puzzles[g.round]].word);
 g.deadline=at+ROUND_MS;for(const p of g.players)p.words=[];
}
function advance(g,now){
 let changed=false;
 while(["round","reveal"].includes(g.phase)&&now>=g.deadline){
  changed=true;const at=g.deadline;
  if(g.phase==="round"){g.phase="reveal";g.deadline=at+REVEAL_MS}
  else if(g.round+1>=ROUNDS){g.phase="done";g.deadline=0}
  else {g.round++;newRound(g,at)}
 }
 return changed;
}
export function wordView(g,now,viewerId){
 const current=g.puzzles.length?PUZZLES[g.puzzles[g.round]]:null;
 const own=g.players.find(p=>p.id===viewerId);
 return {type:"wordsState",id:g.id,seq:g.seq||0,phase:g.phase,round:g.phase==="lobby"?0:g.round+1,total:ROUNDS,
   deadline:g.deadline,serverTime:now,tiles:g.tiles,hint:current?.hint||"",
   answer:g.phase==="reveal"||g.phase==="done"?current?.word||"":null,
   examples:g.phase==="reveal"||g.phase==="done"?current?.words.slice(0,14)||[]:[],
   players:g.players.map(({id,name,score})=>({id,name,score})),myWords:own?.words||[],joined:Boolean(own),maxPlayers:MAX_PLAYERS};
}
export class WordGame{
 constructor(storage){this.storage=storage}
 request(actor,action,body,online,now=Date.now()){
  return this.storage.transaction(async tx=>{
   const ids=new Set(online());let g=await tx.get(key),changed=false;const lastSeq=g?.seq||0;
   if(!ids.has(actor.id))return null;
   if(!g||now-g.updated>15*60*1000){g=fresh(now);changed=true}
   if(g.phase!=="done"){
    const present=g.players.filter(p=>ids.has(p.id));if(present.length!==g.players.length){g.players=present;changed=true}
    if(!g.players.length&&g.phase!=="lobby"){g=fresh(now);changed=true}
   }
   if(advance(g,now))changed=true;
   let result=null;
   let own=g.players.find(p=>p.id===actor.id);
   if(action==="join"){
    if(g.phase==="done"){g=fresh(now);changed=true;own=null}
    if(!own){
     if(g.phase!=="lobby")result={code:"busy"};
     else if(g.players.length>=MAX_PLAYERS)result={code:"full"};
     else{g.players.push({id:actor.id,name:actor.name,score:0,words:[]});changed=true;result={code:"joined"}}
    }
   }else if(action==="leave"){
    if(own){g.players=g.players.filter(p=>p.id!==actor.id);changed=true;if(!g.players.length)g=fresh(now)}
   }else if(action==="start"){
    if(!own||g.phase!=="lobby")result={code:"invalid"};
    else{g.puzzles=shuffle(PUZZLES.map((_,i)=>i)).slice(0,ROUNDS);g.round=0;newRound(g,now);changed=true}
   }else if(action==="submit"){
    const w=norm(body.word);
    if(!own||g.phase!=="round"||body.gameId!==g.id||body.round!==g.round+1)result={code:"closed"};
    else if(!fitsLetters(w,g.tiles))result={code:"letters"};
    else if(own.words.includes(w))result={code:"duplicate"};
    else if(!PUZZLES[g.puzzles[g.round]].words.includes(w))result={code:"unknown"};
    else{
     const bonus=w===PUZZLES[g.puzzles[g.round]].word;
     const points=w.length*2+(bonus?5:0);
     own.words.push(w);own.score+=points;changed=true;result={code:"accepted",word:w,points,bonus}
    }
   }
   if(changed){g.updated=now;g.seq=lastSeq+1;await tx.put(key,g)}
   return {game:g,changed,result,now};
  });
 }
}
