import * as THREE from '../vendor/three/three.module.js';

// The unlock thresholds use the same integer millimetres as tr_distance_leaderboard.
const paints=[
 {id:'pearl',name:'Pearl White',color:'#e6ecea',km:0},
 {id:'graphite',name:'Graphite',color:'#343944',km:0},
 {id:'corsa',name:'Racing Red',color:'#ee3443',km:0},
 {id:'onyx',name:'Onyx',color:'#141720',km:0},
 {id:'ivory',name:'Ivory',color:'#f1dfc2',km:0},
 {id:'claret',name:'Claret',color:'#821e3d',km:0},
 {id:'racing-green',name:'Racing Green',color:'#075648',km:0},
 {id:'midnight',name:'Midnight',color:'#142e58',km:0},
 {id:'champagne',name:'Champagne',color:'#cbaa7f',km:0},
 {id:'blue',name:'Apex Blue',color:'#3174ff',km:0},
 {id:'mint',name:'Glacier Mint',color:'#70ebcd',km:5},
 {id:'orange',name:'Tangerine',color:'#ff8737',km:20},
 {id:'silver',name:'Silver',color:'#c8d5e2',km:30},
 {id:'violet',name:'Ultraviolet',color:'#a379ff',km:50},
 {id:'gold',name:'Gold',color:'#edb954',km:75},
 {id:'yellow',name:'Solar Yellow',color:'#ffcf3d',km:100},
 {id:'copper',name:'Copper',color:'#ba6846',km:125},
 // Iridescent pigments shift towards a second hue at grazing angles.
 {id:'garnet',name:'Garnet',color:'#580e22',edge:'#f86155',km:150},
 {id:'jade',name:'Imperial Jade',color:'#013d37',edge:'#50dcad',km:200},
 {id:'sapphire',name:'Sapphire',color:'#0d215d',edge:'#568fff',km:250},
 {id:'rose-gold',name:'Rose Gold',color:'#ad6763',edge:'#ffe2af',km:300},
 {id:'amethyst',name:'Amethyst',color:'#331752',edge:'#d976dc',km:375},
 {id:'aurora',name:'Aurora',color:'#0a8587',edge:'#9045e7',km:450},
 {id:'moonstone',name:'Moonstone',color:'#91a5be',edge:'#ffe9ce',km:550},
 {id:'eclipse',name:'Eclipse',color:'#1f1441',edge:'#ff733e',km:650},
 {id:'opal',name:'Opal',color:'#d4f5ed',edge:'#c584ed',km:800},
 {id:'black-gold',name:'Black Gold',color:'#101115',edge:'#e9b554',km:1000}
];
const accents={
 graphite:{id:'black',name:'Stealth',color:'#24272f',km:0},
 mint:{id:'factory',name:'Factory Mint',color:'#93d4c0',km:0}
};
const trim=paints.map(p=>accents[p.id]??p);
export const kits={
 paint:paints,
 secondary:trim,
 accent:trim,
 finish:[
  {id:'gloss',name:'Gloss',roughness:.27,metalness:.28,km:0},
  {id:'satin',name:'Satin',roughness:.49,metalness:.34,km:0},
  {id:'lacquer',name:'Lacquer',roughness:.09,metalness:.07,km:0},
  {id:'matte',name:'Matte',roughness:.91,metalness:.04,km:10},
  {id:'ceramic',name:'Ceramic',roughness:.18,metalness:0,km:35},
  {id:'anodized',name:'Anodized',roughness:.44,metalness:.84,km:65},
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
 const result=Object.fromEntries(slots.map(slot=>{
  const items=kits[slot];
  const id=ids?.[slot]??(slot==='secondary'?oldAccent:null);
  const fallback=slot==='secondary'?items.find(i=>i.id==='factory'):items[0];
  return [slot,items.find(i=>i.id===id&&unlocked(i,mm))??fallback];
 }));
 // A two-tone save has the stripe, mirrors and flap in the old trim colour.
 if(ids?.accent==null)result.accent=result.secondary;
 return result;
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
  // Save the complete combination in one operation, including all paint zones.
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
// Reuse one shader across all paints, even when changing a colour after
// warming up the grid. Each zone and the showroom have independent uniforms.
function pigment(material){
 const edge={value:new THREE.Vector4(0,0,0,0)};
 material.onBeforeCompile=shader=>{
  shader.uniforms.paintEdge=edge;
  shader.fragmentShader='uniform vec4 paintEdge;\n'+shader.fragmentShader.replace(
   '#include <normal_fragment_maps>', `#include <normal_fragment_maps>
   float grazing=1.0-clamp(dot(normalize(vViewPosition),normal),0.0,1.0);
   diffuseColor.rgb=mix(diffuseColor.rgb,paintEdge.rgb,paintEdge.a*grazing*grazing);`);
 };
 material.needsUpdate=true;
 const tint=new THREE.Color();
 return choice=>{
  if(!choice.edge){edge.value.w=0;return;}
  tint.set(choice.edge);
  edge.value.set(tint.r,tint.g,tint.b,.88);
 };
}
export function carStylist(model){
 const surfaces=new Map();
 model.traverse(node=>{
  if(!node.isMesh)return;
  for(const m of [].concat(node.material)){
   if(!['Pearl white body','Mint paint','Accent paint','Graphite wheels'].includes(m.name)||surfaces.has(m))continue;
   if(!original.has(m))original.set(m,{color:m.color.clone(),roughness:m.roughness,metalness:m.metalness});
   surfaces.set(m,{base:original.get(m),tint:m.name==='Graphite wheels'?null:pigment(m)});
  }
 });
 return ({paint,secondary,accent=secondary,finish,parts})=>{
  for(const [m,{base,tint}] of surfaces){
   m.color.copy(base.color);m.roughness=base.roughness;m.metalness=base.metalness;
   if(m.name==='Graphite wheels'){
    if(parts.id!=='stock'){m.color.set(parts.color);m.metalness=.65;m.roughness=.24;}
    continue;
   }
   const body=m.name==='Pearl white body';
   const choice=body?paint:m.name==='Accent paint'?accent:secondary;
   tint(choice);
   if(choice.id!==(body?'pearl':'factory'))m.color.set(choice.color);
   if(finish.id!=='gloss'){m.metalness=finish.metalness;m.roughness=finish.roughness;}
  }
 };
}
