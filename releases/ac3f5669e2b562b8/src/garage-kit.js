// The unlock thresholds use the same integer millimetres as tr_distance_leaderboard.
const paints=[
 {id:'pearl',name:'Pearl White',color:'#e6ecea',km:0},
 {id:'graphite',name:'Graphite',color:'#343944',km:0},
 {id:'corsa',name:'Racing Red',color:'#ee3443',km:0},
 {id:'blue',name:'Apex Blue',color:'#3174ff',km:0},
 {id:'mint',name:'Glacier Mint',color:'#70ebcd',km:5},
 {id:'orange',name:'Tangerine',color:'#ff8737',km:20},
 {id:'silver',name:'Silver',color:'#c8d5e2',km:30},
 {id:'violet',name:'Ultraviolet',color:'#a379ff',km:50},
 {id:'gold',name:'Gold',color:'#edb954',km:75},
 {id:'yellow',name:'Solar Yellow',color:'#ffcf3d',km:100}
];
const accents={
 graphite:{id:'black',name:'Stealth',color:'#24272f',km:0},
 mint:{id:'factory',name:'Factory Mint',color:'#93d4c0',km:0}
};
export const kits={
 paint:paints,
 secondary:paints.map(p=>accents[p.id]??p),
 finish:[
  {id:'gloss',name:'Gloss',roughness:.27,metalness:.28,km:0},
  {id:'matte',name:'Matte',roughness:.91,metalness:.04,km:10},
  {id:'metal',name:'Metallic',roughness:.22,metalness:.65,km:100},
  {id:'mirror',name:'Chrome',roughness:.095,metalness:.88,km:300}
 ],
 parts:[
  {id:'stock',name:'Stock',color:'#44494a',km:0},
  {id:'black',name:'Stealth',color:'#21242b',km:15},
  {id:'silver',name:'Silver',color:'#e0e6eb',km:30},
  {id:'gold',name:'Gold',color:'#ffc669',km:75}
 ]
};
export const slots=Object.keys(kits);
export const unlocked=(item,mm)=>item.km*1e6<=mm;
export function unlockProgress(item,mm){
 if(unlocked(item,mm))return {fraction:1,remaining:''};
 const target=item.km*1e6,left=target-mm;
 // Keep a positive distance on the last metre before the actual unlock.
 const remaining=left<1e6?Math.ceil(left/1000)+' m':Math.ceil(left/10000)/100+' km';
 return {fraction:mm/target,remaining};
}
export function selectKit(ids,mm){
 // Older saves stored the accent and wheels as one kit. Split them on read.
 const oldAccent=kits.parts.find(i=>i.id===ids?.parts&&unlocked(i,mm))?.id;
 return Object.fromEntries(slots.map(slot=>{
  const items=kits[slot];
  const id=ids?.[slot]??(slot==='secondary'?oldAccent:null);
  const fallback=slot==='secondary'?items.find(i=>i.id==='factory'):items[0];
  return [slot,items.find(i=>i.id===id&&unlocked(i,mm))??fallback];
 }));
}

export function garageStore(client){
 const owner=client.verifiedId,key=client.storageKey+':garage-v1:'+owner;
 const active=()=>Boolean(owner)&&client.authorized&&client.session?.user?.id===owner;
 let saved;
 if(active())try{saved=JSON.parse(client.storage.getItem(key));}catch{}
 let mm=Number.isSafeInteger(saved?.mm)&&saved.mm>0?saved.mm:0;
 let kit=selectKit(saved?.ids,mm);
 function save(){
  if(!active())return false;
  const ids=Object.fromEntries(slots.map(s=>[s,kit[s].id]));
  try{client.storage.setItem(key,JSON.stringify({mm,ids}));return true;}catch{return false;}
 }
 function equipAll(ids){
  if(!active())return false;
  const next={...kit};
  for(const [slot,id] of Object.entries(ids)){
   if(!slots.includes(slot))return false;
   const item=kits[slot].find(i=>i.id===id);
   if(!item||!unlocked(item,mm))return false;
   next[slot]=item;
  }
  // Save the complete combination in one operation, including both paints.
  const previous=kit;kit=next;
  if(save())return true;
  kit=previous;return false;
 }
 return {
  get mm(){return mm;},get kit(){return kit;},
  sync(data){
   if(!active()||data?.scope!=='lifetime')return false;
   const total=data.mine===null?0:data.mine?.distance_mm;
   if(!Number.isSafeInteger(total)||total<0)return false;
   // An earlier read may finish after a run has already synced.
   if(total>mm){mm=total;save();}
   return true;
  },
  equipAll,
  equip:(slot,id)=>equipAll({[slot]:id})
 };
}

// A showroom opened after a race clones the already-painted car. Keep its
// factory values available so selecting the original colours still works.
const original=new WeakMap();
export function cloneGarageMaterial(material){
 const copy=material.clone();
 if(original.has(material))original.set(copy,original.get(material));
 return copy;
}
export function carStylist(model){
 const surfaces=new Map();
 model.traverse(node=>{
  if(!node.isMesh)return;
  for(const m of [].concat(node.material)){
   if(!['Pearl white body','Mint paint','Graphite wheels'].includes(m.name)||surfaces.has(m))continue;
   if(!original.has(m))original.set(m,{color:m.color.clone(),roughness:m.roughness,metalness:m.metalness});
   surfaces.set(m,original.get(m));
  }
 });
 return ({paint,secondary,finish,parts})=>{
  for(const [m,base] of surfaces){
   m.color.copy(base.color);m.roughness=base.roughness;m.metalness=base.metalness;
   if(m.name==='Graphite wheels'){
    if(parts.id!=='stock'){m.color.set(parts.color);m.metalness=.65;m.roughness=.24;}
    continue;
   }
   const accent=m.name==='Mint paint',choice=accent?secondary:paint;
   if(choice.id!==(accent?'factory':'pearl'))m.color.set(choice.color);
   if(finish.id!=='gloss'){m.metalness=finish.metalness;m.roughness=finish.roughness;}
  }
 };
}
