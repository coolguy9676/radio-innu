// A site-wide challenge. The original solo economy is deliberately separate.
export const CHECKPOINTS=[[1050.1,946.5],[1448.7,1175.1],[1862.2,1043.2],[2208.2,1347],[2602.3,1498.5],[1801.8,1550.2],[1267.3,750.7],[2255.9,515.3],[900.5,640.5],[2797.5,1761],[1982.2,1717.2],[2487.6,1073.9]];
export const REWARD=1000, CLAIM_DELAY=10000, RADIUS=100;
export const validPlayerKey=k=>typeof k==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(k);
export function checkpoint(claims){const index=(claims*5)%CHECKPOINTS.length;const [x,y]=CHECKPOINTS[index];return {index:index+1,x,y}}
function view(rows,record,result="",now=Date.now()){
 return {type:"ranking",result,total:record.total,claims:record.claims,target:checkpoint(record.claims),reward:REWARD,remainingMs:Math.max(0,record.lastClaim+CLAIM_DELAY-now),leaders:rows.map((p,i)=>({rank:i+1,name:p.name,total:p.total,claims:p.claims}))};
}
export class Leaderboard{
 constructor(storage){this.storage=storage}
 async request(action,{key,name,pose},now=Date.now()){
  if(!validPlayerKey(key)||typeof name!=="string"||!name.trim())return {type:"ranking",result:"invalid"};
  // Identity token is never returned to clients or included in public rows.
  const rowKey="player:"+key.toLowerCase();
  return this.storage.transaction(async tx=>{
   let record=await tx.get(rowKey)||{total:0,claims:0,lastClaim:0};
   let rows=await tx.get("top20")||[];
   if(action!=="claim")return view(rows,record,"",now);
   if(record.lastClaim&&now-record.lastClaim<CLAIM_DELAY)return view(rows,record,"wait",now);
   if(!pose||![pose.x,pose.y,pose.at].every(Number.isFinite)||pose.at>now||now-pose.at>6000)return view(rows,record,"position",now);
   const target=checkpoint(record.claims);
   if(Math.hypot(pose.x-target.x,pose.y-target.y)>RADIUS)return view(rows,record,"far",now);
   record={total:record.total+REWARD,claims:record.claims+1,lastClaim:now};
   const row={key:rowKey,name:name.trim().slice(0,24),total:record.total,claims:record.claims,lastClaim:now};
   rows=[...rows.filter(p=>p.key!==rowKey),row].sort((a,b)=>b.total-a.total||a.lastClaim-b.lastClaim||a.key.localeCompare(b.key)).slice(0,20);
   await tx.put(rowKey,record);await tx.put("top20",rows);
   return view(rows,record,"collected",now);
  });
 }
}
