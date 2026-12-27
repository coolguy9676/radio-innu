const CATEGORIES=["Événements","Entraide","Culture et langue","Emplois","Jeux et loisirs","Annonces","Covoiturage"];
const COMMUNITIES=["Toutes les communautés","Uashat mak Mani-utenam","Pessamit","Mashteuiatsh","Essipit","Matimekush–Lac John","Ekuanitshit","Nutashkuan","Unamen Shipu","Pakua Shipi","Sheshatshiu","Natuashish"];
const REASONS=["Renseignement personnel","Contenu inapproprié","Publicité ou spam","Autre"];
const DAY=86400000,MAX_POSTS=250;
const error=(status,message)=>Object.assign(new Error(message),{status});
const clean=(value,max)=>typeof value==="string"&&value.trim().length<=max?value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,"").trim():"";
const day=now=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Toronto",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);
const validDate=value=>typeof value==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value+"T12:00:00Z").toISOString().slice(0,10)===value;
export function makeAnnouncement(input,now=Date.now()){
 const author=clean(input.author,36),category=input.category,community=input.community,title=clean(input.title,85),body=clean(input.body,500);
 if(!author||!title||!body||!CATEGORIES.includes(category)||!COMMUNITIES.includes(community))throw error(400,"Remplissez correctement les champs.");
 let ride=null;
 if(category==="Covoiturage"){
  const from=clean(input.from,60),to=clean(input.to,60),date=input.date,code=input.code==null?"":String(input.code).trim(),direction=input.direction;
  if(!from||!to||from.toLocaleLowerCase("fr-CA")===to.toLocaleLowerCase("fr-CA")||!validDate(date)||date<day(now)||date>day(now+30*DAY)||!["offer","request"].includes(direction)||(code&&!/^\d{4}$/.test(code)))throw error(400,"Vérifiez le départ, la destination, la date et le code à quatre chiffres.");
  if(code&&input.shareCode!==true)throw error(400,"Confirmez que le code vocal peut être affiché publiquement.");
  ride={from,to,date,direction,code};
 }
 return{id:crypto.randomUUID(),author,category,community,title,body,ride,status:"pending",created:now,reports:[]};
}
export function publicAnnouncement(p){const {id,author,category,community,title,body,ride,created}=p;return{id,author,category,community,title,body,ride,created,status:"approved"}}
function fresh(p,now){return now-p.created<30*DAY&&(!p.ride||p.ride.date>=day(now));}
async function equalPassword(candidate,secret){
 if(typeof secret!=="string"||secret.length<16||secret.length>128)return false;
 if(typeof candidate!=="string"||candidate.length<16||candidate.length>128)return false;
 const encode=new TextEncoder();const [a,b]=await Promise.all([candidate,secret].map(v=>crypto.subtle.digest("SHA-256",encode.encode(v))));const x=new Uint8Array(a),y=new Uint8Array(b);let diff=0;for(let i=0;i<x.length;i++)diff|=x[i]^y[i];return diff===0;
}
async function ipKey(ip,secret){const bytes=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(String(secret||"radio-board")+":"+String(ip||"unknown"))));return Array.from(bytes).map(x=>x.toString(16).padStart(2,"0")).join("").slice(0,32)}
export class CommunityBoard{
 constructor(storage,secret){this.storage=storage;this.secret=secret}
 async request(action,body={},ip="",now=Date.now()){
  if(action==="list"){
   const saved=await this.storage.get("posts")||[];
   return{posts:saved.filter(p=>p.status==="approved"&&fresh(p,now)).map(publicAnnouncement)};
  }
  if(!["submit","report","admin-list","admin-action"].includes(action))throw error(404,"Action inconnue.");
  const admin=action.startsWith("admin-"),key=(admin?"admin":action)+":"+await ipKey(ip,this.secret);
  const permitted=await this.storage.transaction(async tx=>{
   const raw=await tx.get("rates")||{};const rates={};for(const [k,v] of Object.entries(raw)){if(v.until>now)rates[k]=v}
   const old=rates[key]||{until:now+(admin?60000:10*60000),count:0};
   if(old.count>=(admin?20:action==="submit"?5:8))return false;
   if(!rates[key]&&Object.keys(rates).length>=800)return false;
   rates[key]={until:old.until,count:old.count+1};await tx.put("rates",rates);return true;
  });
  if(!permitted)throw error(429,"Trop de tentatives. Réessayez plus tard.");
  if(admin){
   if(typeof this.secret!=="string"||this.secret.length<16)throw error(503,"L’administration du babillard n’est pas configurée.");
   if(!await equalPassword(body.password,this.secret))throw error(403,"Mot de passe incorrect.");
  }
  return this.storage.transaction(async tx=>{
   let saved=(await tx.get("posts")||[]).filter(p=>fresh(p,now)&&p.status!=="rejected");
   if(action==="admin-list")return{posts:saved.filter(p=>p.status==="pending"||p.reports.length).map(p=>({...publicAnnouncement(p),status:p.status,reports:p.reports}))};
   if(action==="submit"){
    if(saved.length>=MAX_POSTS)throw error(503,"Le babillard est plein. Réessayez plus tard.");
    saved.unshift(makeAnnouncement(body,now));await tx.put("posts",saved);return{ok:true,status:"pending"};
   }
   const p=saved.find(x=>x.id===body.id);
   if(!p)throw error(404,"Annonce introuvable ou expirée.");
   if(action==="report"){
    if(p.status!=="approved"||!REASONS.includes(body.reason))throw error(400,"Signalement invalide.");
    if(p.reports.length<10)p.reports.push(body.reason);
   }else if(action==="admin-action"){
    if(body.action==="approve"&&p.status==="pending")p.status="approved";
    else if(body.action==="reject"&&p.status==="pending")p.status="rejected";
    else if(body.action==="dismiss"&&p.reports.length)p.reports=[];
    else if(body.action==="remove"&&p.reports.length)p.status="rejected";
    else throw error(400,"Action invalide.");
   }
   await tx.put("posts",saved.filter(x=>x.status!=="rejected"));return{ok:true};
  });
 }
}
export async function boardRequest(req,board){
 const url=new URL(req.url),action=url.pathname.slice("/babillard-api/".length),headers={"Cache-Control":"no-store"};
 try{
  let body={};
  if(action==="list"){
   if(req.method!=="GET")throw error(405,"Méthode refusée.");
  }else{
   if(req.method!=="POST")throw error(405,"Méthode refusée.");
   if(!req.headers.get("content-type")?.startsWith("application/json"))throw error(415,"Format JSON requis.");
   const reader=req.body?.getReader();if(!reader)throw error(400,"Requête invalide.");
   let parts=[],size=0;while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096){await reader.cancel();throw error(413,"Requête trop longue.");}parts.push(value)}
   const bytes=new Uint8Array(size);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.byteLength}
   try{body=JSON.parse(new TextDecoder().decode(bytes));if(!body||typeof body!=="object"||Array.isArray(body))throw Error()}catch{throw error(400,"Requête invalide.")}
  }
  return Response.json(await board.request(action,body,req.headers.get("CF-Connecting-IP")||"unknown"),{headers});
 }catch(e){return Response.json({error:e.status?e.message:"Babillard temporairement indisponible."},{status:e.status||500,headers})}
}
