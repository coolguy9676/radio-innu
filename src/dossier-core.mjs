// Experimental private ride file. Real collection is disabled unless explicitly configured.
const DAY=86400000,encoder=new TextEncoder(),decoder=new TextDecoder();
const fail=(status,message)=>Object.assign(new Error(message),{status});
const clean=(v,max)=>typeof v==="string"&&encoder.encode(v.trim()).length<=max?v.trim():"";
const hex=bytes=>Array.from(new Uint8Array(bytes)).map(x=>x.toString(16).padStart(2,"0")).join("");
const unhex=s=>new Uint8Array(s.match(/../g).map(x=>parseInt(x,16)));
const hash=async v=>hex(await crypto.subtle.digest("SHA-256",encoder.encode(v)));
const randomToken=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const tokenPattern=/^[0-9a-f]{64}$/;
export const DOSSIER_ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const constantEqual=(a,b)=>{if(typeof a!=="string"||typeof b!=="string"||a.length!==b.length)return false;let n=0;for(let i=0;i<a.length;i++)n|=a.charCodeAt(i)^b.charCodeAt(i);return n===0};
const dateAt=now=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Toronto",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);
const dateOK=d=>typeof d==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d+"T12:00:00Z").toISOString().slice(0,10)===d;
const emailOK=e=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const asCents=n=>Number.isSafeInteger(n)&&n>=0&&n<=100000?n:null;
export function dossierEnabled(env){return env.COVOITURAGE_DOSSIER_ENABLED==="true"&&typeof env.COVOITURAGE_DATA_KEY==="string"&&env.COVOITURAGE_DATA_KEY.length>=32}
function person(input,now){
 const name=clean(input.name,80),email=clean(input.email,254);
 if(!name||!emailOK(email)||input.adult!==true||input.consent!==true)throw fail(400,"Nom, courriel et consentements requis (18 ans et plus).");
 return{name,email,consentedAt:now,signature:null};
}
export function makeTerms(input,now){
 const from=clean(input.from,80),to=clean(input.to,80),meeting=clean(input.meeting,160),date=input.date,time=input.time;
 const pricePerPerson=asCents(input.pricePerPerson),passengers=input.passengers,children=input.children,deposit=asCents(input.deposit),grace=input.grace,refund=input.refund;
 const validGroup=Number.isInteger(passengers)&&passengers>=1&&passengers<=8&&Number.isInteger(children)&&children>=0&&children<passengers;
 const total=pricePerPerson!==null&&validGroup?pricePerPerson*passengers:null;
 const smoking=input.smoking,mealStop=input.mealStop,parcels=input.parcels,dogs=input.dogs,seatConfirm=input.seatConfirm,optionsNote=typeof input.optionsNote==="string"?input.optionsNote.trim():"";
 if(!from||!to||from.toLowerCase()===to.toLowerCase()||!meeting||!dateOK(date)||date<dateAt(now)||date>dateAt(now+30*DAY)||typeof time!=="string"||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)||pricePerPerson===null||pricePerPerson>12000||!validGroup||total===null||deposit===null||deposit>total||!Number.isInteger(grace)||grace<5||grace>60||!["full","costs"].includes(refund)||[smoking,mealStop,parcels,dogs].some(v=>typeof v!=="boolean")||seatConfirm!==true||(children>0&&smoking)||typeof input.optionsNote!=="string"||encoder.encode(optionsNote).length>240)throw fail(400,"Vérifiez le tarif (0 à 120 $ par personne), les places, les enfants, le dépôt et les options. Un enfant doit être accompagné d’un adulte; véhicule non-fumeur lorsque des enfants voyagent.");
 return{from,to,meeting,date,time,timezone:"America/Toronto",pricePerPerson,passengers,children,total,deposit,grace,refund,smoking,mealStop,parcels,dogs,seatConfirm,optionsNote,version:"entente-projet-2"};
}
function event(r,by,type,now,extra={}){if(r.events.length>=160)throw fail(409,"Historique plein. Téléchargez votre dossier avant de poursuivre.");r.events.push({by,type,at:now,...extra})}
function message(r,by,body,now){if(r.messages.length>=60)throw fail(409,"Limite de 60 messages atteinte. Téléchargez votre dossier.");const text=clean(body.text,400);if(!text)throw fail(400,"Message vide ou trop long (400 octets).");r.messages.push({by,text,at:now});}
function partyView(p,role,viewer){if(!p)return null;const out={name:p.name,consentedAt:p.consentedAt,signature:p.signature};if(role===viewer)out.email=p.email;return out}
function view(r,role){
 // Old records are accepted without revealing the new reviews until both submit.
 const progress=r.progress||{arrival:{},reviews:{},closure:{}};
 const reviews=progress.reviews||{},released=!!(reviews.driver&&reviews.passenger);
 return{id:r.id,role,created:r.created,expiresAt:r.expiresAt,terms:r.terms,termsDigest:r.termsDigest,driver:partyView(r.driver,"driver",role),passenger:partyView(r.passenger,"passenger",role),deposit:r.deposit,events:r.events,messages:r.messages,chatClosed:r.chatClosed,arrival:progress.arrival||{},reviews:released?reviews:{[role]:reviews[role]},reviewSubmitted:{driver:!!reviews.driver,passenger:!!reviews.passenger},closure:progress.closure||{}};
}
async function aesKey(secret){return crypto.subtle.importKey("raw",await crypto.subtle.digest("SHA-256",encoder.encode(secret)),{name:"AES-GCM"},false,["encrypt","decrypt"])}
async function encrypt(r,secret){
 const bytes=encoder.encode(JSON.stringify(r));if(bytes.length>50000)throw fail(409,"Taille limite du dossier atteinte. Téléchargez votre copie.");
 const iv=crypto.getRandomValues(new Uint8Array(12)),key=await aesKey(secret);
 const box=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:encoder.encode(r.id)},key,bytes);
 return{expiresAt:r.expiresAt,iv:hex(iv),box:hex(box)};
}
async function decrypt(id,record,secret){
 const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:unhex(record.iv),additionalData:encoder.encode(id)},await aesKey(secret),unhex(record.box));
 return JSON.parse(decoder.decode(plain));
}
export class RideDossier{
 constructor(storage,env){this.storage=storage;this.env=env;}
 async expire(now=Date.now()){const r=await this.storage.get("ride");if(r&&r.expiresAt<=now){await this.storage.delete("ride");await this.storage.delete("witness-rate");}else if(r)await this.storage.setAlarm(r.expiresAt)}
 async request(id,action,body={},token="",now=Date.now()){
  if(!dossierEnabled(this.env))throw fail(503,"Le dossier privé est en mode essai; les vraies données ne sont pas collectées.");
  if(!DOSSIER_ID.test(id))throw fail(404,"Dossier introuvable.");
  const secret=this.env.COVOITURAGE_DATA_KEY;
  if(action==="create"){
   const terms=makeTerms(body,now),driver=person(body,now),driverToken=randomToken(),invitationToken=randomToken();
   // Expiration: 30 days after the scheduled day (UTC allowance for the local time zone).
   const expiresAt=Date.parse(terms.date+"T12:00:00Z")+31*DAY;
   const r={id,created:now,expiresAt,terms,termsDigest:await hash(JSON.stringify(terms)),driver,passenger:null,driverHash:await hash(driverToken),inviteHash:await hash(invitationToken),passengerHash:null,deposit:{sentAt:null,receivedAt:null,refundDeclaredAt:null,refundConfirmedAt:null},events:[],messages:[],chatClosed:false,progress:{arrival:{},reviews:{},closure:{}}};
   event(r,"driver","created",now);await this.storage.setAlarm(expiresAt);
   await this.storage.transaction(async tx=>{if(await tx.get("ride"))throw fail(409,"Dossier déjà créé.");await tx.put("ride",await encrypt(r,secret))});
   return{dossier:view(r,"driver"),driverToken,invitationToken};
  }
  // No admin or witness API can access private ride records in V21.
  if(!["view","join","rotate","sign","deposit-sent","deposit-received","refund-declared","refund-confirmed","message","arrival","review","closure"].includes(action))throw fail(404,"Action inconnue.");
  if(!tokenPattern.test(token))throw fail(403,"Lien privé invalide.");
  return this.storage.transaction(async tx=>{
   const record=await tx.get("ride");if(!record||record.expiresAt<=now)throw fail(404,"Dossier indisponible ou expiré.");
   const r=await decrypt(id,record,secret);
   let role=null;
   const digest=await hash(token);
   if(constantEqual(digest,r.driverHash))role="driver";
   else if(r.passengerHash&&constantEqual(digest,r.passengerHash))role="passenger";
   else if(r.inviteHash&&constantEqual(digest,r.inviteHash))role="invited";
   if(!role)throw fail(403,"Lien privé invalide.");
   if(role==="invited"){
    // Invitation validates only the immutable terms. Claim once and issue a new token.
    if(action==="view")return{dossier:{id:r.id,role:"invited",terms:r.terms,termsDigest:r.termsDigest,expiresAt:r.expiresAt,driver:{name:r.driver.name},passenger:null}};
    if(action!=="join"||r.passenger)throw fail(403,"Invitation déjà utilisée ou action refusée.");
    r.passenger=person(body,now);const passengerToken=randomToken();r.passengerHash=await hash(passengerToken);r.inviteHash=null;event(r,"passenger","joined",now);await tx.put("ride",await encrypt(r,secret));return{dossier:view(r,"passenger"),passengerToken};
   }
   if(action==="view")return{dossier:view(r,role)};
   const p=r[role],signed=!!(r.driver.signature&&r.passenger?.signature);
   const progress=r.progress??={arrival:{},reviews:{},closure:{}};
   if(action==="rotate"){
    if(role!=="driver"||r.passenger)throw fail(403,"Invitation déjà utilisée.");
    const invitationToken=randomToken();r.inviteHash=await hash(invitationToken);event(r,"driver","invite-rotated",now);await tx.put("ride",await encrypt(r,secret));return{dossier:view(r,role),invitationToken};
   }
   if(action==="sign"){
    if(!r.passenger||p.signature||body.agree!==true||clean(body.typedName,80)!==p.name||body.digest!==r.termsDigest)throw fail(400,"Confirmez les conditions et inscrivez exactement votre nom déclaré.");
    p.signature={name:p.name,at:now,digest:r.termsDigest};event(r,role,"signed",now);
   }else if(action==="deposit-sent"){
    if(!signed||role!=="passenger"||r.terms.deposit===0||r.deposit.sentAt||body.confirm!==true)throw fail(400,"Déclaration de dépôt impossible.");
    r.deposit.sentAt=now;event(r,role,"deposit-sent",now);
   }else if(action==="deposit-received"){
    if(!signed||role!=="driver"||!r.deposit.sentAt||r.deposit.receivedAt||body.confirm!==true)throw fail(400,"Confirmation du dépôt impossible.");
    r.deposit.receivedAt=now;event(r,role,"deposit-received",now);
   }else if(action==="refund-declared"){
    if(role!=="driver"||!r.deposit.sentAt||r.deposit.refundDeclaredAt||body.confirm!==true)throw fail(400,"Déclaration de remboursement impossible.");
    r.deposit.refundDeclaredAt=now;event(r,role,"refund-declared",now);
   }else if(action==="refund-confirmed"){
    if(role!=="passenger"||!r.deposit.refundDeclaredAt||r.deposit.refundConfirmedAt||body.confirm!==true)throw fail(400,"Confirmation du remboursement impossible.");
    r.deposit.refundConfirmedAt=now;event(r,role,"refund-confirmed",now);
   }else if(action==="message"){
    if(!r.passenger||r.chatClosed)throw fail(403,"Le clavardage est fermé ou l’invitation n’a pas été acceptée.");
    message(r,role,body,now);
   }else if(action==="arrival"){
    if(!signed||progress.arrival[role]||typeof body.arrived!=="boolean"||body.confirm!==true)throw fail(400,"Déclaration d’arrivée impossible.");
    progress.arrival[role]={arrived:body.arrived,at:now};event(r,role,body.arrived?"arrived":"not-arrived",now);
   }else if(action==="review"){
    if(!progress.arrival.driver||!progress.arrival.passenger||progress.reviews[role]||!Number.isInteger(body.rating)||body.rating<1||body.rating>5||typeof body.comment!=="string"||encoder.encode(body.comment.trim()).length>400||body.confirm!==true)throw fail(400,"Évaluation impossible. Note de 1 à 5 et commentaire facultatif de 400 octets au maximum.");
    progress.reviews[role]={rating:body.rating,comment:body.comment.trim(),at:now};event(r,role,"reviewed",now);
   }else if(action==="closure"){
    if(!progress.reviews.driver||!progress.reviews.passenger||progress.closure[role]||typeof body.agree!=="boolean")throw fail(400,"Confirmation finale impossible.");
    progress.closure[role]={agree:body.agree,at:now};event(r,role,body.agree?"closure-agreed":"closure-disagreed",now);
    if(progress.closure.driver&&progress.closure.passenger){r.chatClosed=true;event(r,"system","chat-closed",now);}
   }else throw fail(403,"Action non autorisée.");
   await tx.put("ride",await encrypt(r,secret));return{dossier:view(r,role)};
  });
 }
}
export async function dossierRequest(req,dossier,id,action){
 const headers={"Cache-Control":"no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
 try{
  if(req.method!=="POST"||!req.headers.get("content-type")?.startsWith("application/json"))throw fail(405,"Requête JSON POST requise.");
  const reader=req.body?.getReader();if(!reader)throw fail(400,"Requête invalide.");let size=0,parts=[];
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096){await reader.cancel();throw fail(413,"Requête trop longue.");}parts.push(value)}
  const bytes=new Uint8Array(size);let offset=0;for(const p of parts){bytes.set(p,offset);offset+=p.byteLength}
  let body;try{body=JSON.parse(decoder.decode(bytes));if(!body||typeof body!=="object"||Array.isArray(body))throw Error()}catch{throw fail(400,"Requête invalide.")}
  const token=(req.headers.get("Authorization")||"").replace(/^Bearer /,"");
  return Response.json(await dossier.request(id,action,body,token),{headers});
 }catch(e){return Response.json({error:e.status?e.message:"Dossier indisponible. Réessayez ou contactez l’administration."},{status:e.status||500,headers})}
}
