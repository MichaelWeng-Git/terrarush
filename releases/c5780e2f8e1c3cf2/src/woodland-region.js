// World coordinates recovered using the actual overview projection and terrain
// raycasts. The supplied screenshot's pixel anchors are audit metadata only.
export const ENVIRONMENT_REGIONS=Object.freeze([
  {id:'B',name:'western-plateau',pixel:[290,315],x:158,z:-430,rx:113,rz:113,forest:.86,meadow:.32,trees:560},
  {id:'C',name:'crossing-forest',pixel:[560,208],x:230,z:-230,rx:108,rz:110,forest:1,meadow:.25,trees:600},
  {id:'D',name:'upper-hairpin',pixel:[750,155],x:304,z:-62,rx:96,rz:103,forest:.95,meadow:.35,trees:400},
  {id:'E',name:'eastern-forest',pixel:[1020,205],x:255,z:148,rx:116,rz:152,forest:1,meadow:.4,trees:700},
  {id:'F',name:'loop-meadow',pixel:[946,355],x:76,z:111,rx:84,rz:147,forest:.73,meadow:.85,trees:420},
  {id:'H',name:'central-meadow',pixel:[775,401],x:49.1,z:-31.68,rx:80,rz:60,forest:.35,meadow:1,trees:70},
  {id:'J',name:'southern-groves',pixel:[800,575],x:-146,z:-24,rx:106,rz:132,forest:.88,meadow:.45,trees:420},
]);
export const WOODLAND_BOUNDS=Object.freeze({x:-260,z:-600,width:680,depth:920,size:1024});
export const smooth=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
export function biomeWeights(x,z){
  let forest=0,meadow=0;
  for(const p of ENVIRONMENT_REGIONS){const d=Math.hypot((x-p.x)/p.rx,(z-p.z)/p.rz),w=1-smooth(.58,1.12,d);forest=Math.max(forest,w*p.forest);meadow=Math.max(meadow,w*p.meadow);}
  const start=1-smooth(.65,1,Math.hypot((x+14)/78,(z+19)/57));
  return{forest:Math.max(forest,start*.86),meadow:Math.max(meadow,start*.65)};
}
export function woodlandStrength(x,z){const b=biomeWeights(x,z);return Math.max(b.forest,b.meadow);}
export function woodlandNoise(x,z){
  return Math.max(0,Math.min(1,.5+.23*Math.sin(x*.103+Math.sin(z*.071)*1.8)+.17*Math.cos(z*.149-x*.037)+.1*Math.sin(x*.41+z*.29)));
}
