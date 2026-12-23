// Street-level geometry is batched independently from the elevated race deck.
// Coordinates are in metres. A single light map covers the road and footways.
import * as THREE from '../vendor/three/three.module.js';
import {tileRanges} from './desert-relief.js';

export const WALK_HEIGHT=.16;
const gutter=0x484a48,stone=0xd2cfc3,concrete=0xa7a7a0,lip=0x767771;
const radius=4.6,asphalt=0x474849;
const turn=Math.PI/2;

function surfaceBatch(){
 const positions=[],colors=[],indices=[],tint=new THREE.Color();
 const sectors=new Map();
 let first=0;
 // Group both the paint and footways by neighbourhood. A turn updates
 // only visible index ranges, keeping a single draw for the street surface.
 function section(x,z){
  const id=Math.floor(x/120)+32*Math.floor(z/120);
  if(!sectors.has(id))sectors.set(id,[]);
  const sector=sectors.get(id);
  for(;first<indices.length;first++)sector.push(indices[first]);
 }
 function vertex(x,y,z,color){
  tint.setHex(color);colors.push(tint.r,tint.g,tint.b);
  return positions.push(x,y,z)/3-1;
 }
 function quad(a,b,c,d){indices.push(a,b,c,a,c,d);}
 function rectangle(x,z,w,d,y,c){
  quad(vertex(x,y,z,c),vertex(x,y,z+d,c),vertex(x+w,y,z+d,c),vertex(x+w,y,z,c));
 }
 function finish(material,level){
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  g.setIndex(indices);g.computeVertexNormals();g.computeBoundingBox();
  const mesh=new THREE.Mesh(g,material),tiles=[],v=new THREE.Vector3();
  mesh.receiveShadow=true;mesh.frustumCulled=false;
  const shift=new THREE.Vector3(0,level,0),bounds=g.boundingBox.clone().translate(shift);
  let start=0;
  for(const sector of sectors.values()){
   const box=new THREE.Box3(),ids=new g.index.array.constructor(sector);
   for(const i of ids)box.expandByPoint(v.fromBufferAttribute(g.attributes.position,i));
   g.index.array.set(ids,start);
   tiles.push({indices:ids,box:box.translate(shift),offset:start,mask:-1,start,stride:ids.length,pitch:ids.length});
   start+=ids.length;
  }
  if(start!==indices.length)throw new Error('Unassigned street geometry');
  return {mesh,range:tileRanges(mesh,bounds,tiles)};
 }
 return {vertex,quad,rectangle,indices,section,finish};
}

// Each island has a vertical kerb, chamfered cap, recessed joint and a
// separate drainage channel. Keep a continuous corner radius through all rings.
export function streetSurfaceMesh(plan,level,material){
 const batch=surfaceBatch();
 sidewalks(batch,plan.blocks,plan.trees);
 return batch.finish(material,level);
}

function sidewalks({vertex,quad,rectangle,indices,section},blocks,trees){

 for(const {x0,x1,z0,z1} of blocks){
  const outline=[];
  for(const [i,[cx,cz]] of [[x1-radius,z0+radius],[x1-radius,z1-radius],
       [x0+radius,z1-radius],[x0+radius,z0+radius]].entries()){
   for(let k=0;k<=5;k++){
    const a=(i-1+k/5)*turn;
    outline.push([cx,cz,Math.cos(a),Math.sin(a)]);
   }
  }
  const ring=(inset,h,c)=>outline.map(([x,z,nx,nz])=>vertex(x+nx*(radius-inset),h,z+nz*(radius-inset),c));
  function edge(outer,inner){
   for(let i=0;i<outline.length;i++){
    const j=(i+1)%outline.length;
    quad(outer[i],inner[i],inner[j],outer[j]);
   }
  }
  // The asphalt grid stops at the rectangular block boundary. Fill only
  // its four exposed corners; there is no second road beneath the sidewalk.
  const curve=ring(0,0,gutter);
  for(const [k,[x,z]] of [[x1,z0],[x1,z1],[x0,z1],[x0,z0]].entries()){
   const corner=vertex(x,0,z,asphalt);
   for(let i=k*6;i<k*6+5;i++)indices.push(corner,curve[i],curve[i+1]);
  }
  edge(ring(0,0,lip),ring(0,.125,lip));
  edge(ring(0,.125,stone),ring(.04,WALK_HEIGHT,stone));
  edge(ring(.04,WALK_HEIGHT,stone),ring(.28,WALK_HEIGHT,stone));
  edge(ring(.28,WALK_HEIGHT,lip),ring(.33,WALK_HEIGHT,lip));
  const border=ring(.33,WALK_HEIGHT,concrete);
  const mid=vertex((x0+x1)/2,WALK_HEIGHT,(z0+z1)/2,concrete);
  for(let i=0;i<border.length;i++)indices.push(mid,border[(i+1)%border.length],border[i]);
  section(x0,z0);
 }
 // Keep tree pits sharp up close, without enlarging the whole city map.
 for(const {x,z,street} of trees){
  if(!street)continue;
  rectangle(x-1,z-1,2,2,WALK_HEIGHT+.008,0x444947);
  rectangle(x-.89,z-.89,1.78,1.78,WALK_HEIGHT+.014,0x5d533c);
  section(x,z);
 }
}

// One layer of street quads, sharing edges with the kerbs. The third lane
// coordinate stores the signed block length (positive for north/south).
export function streetAsphalt(avenues,streets,half){
 const positions=[],lanes=[],indices=[];
 function rect(x0,z0,x1,z1,axis=0,length=0){
  const n=positions.length/3;
  for(const [x,z] of [[x0,z0],[x0,z1],[x1,z1],[x1,z0]]){
   positions.push(x,0,z);
   if(length>0)lanes.push(x-axis,z-z0,length);
   else if(length<0)lanes.push(z-axis,x-x0,length);
   else lanes.push(0,0,0);
  }
  indices.push(n,n+1,n+2,n,n+2,n+3);
 }
 const x0=avenues[0]-half,x1=avenues.at(-1)+half,z0=streets[0]-half,z1=streets.at(-1)+half;
 const far=15000;
 rect(-far,-far,x0,far);rect(x1,-far,far,far);
 rect(x0,-far,x1,z0);rect(x0,z1,x1,far);
 for(const x of avenues)for(const z of streets)rect(x-half,z-half,x+half,z+half);
 for(const x of avenues)for(let j=1;j<streets.length;j++){
  const a=streets[j-1]+half,b=streets[j]-half;
  rect(x-half,a,x+half,b,x,b-a);
 }
 for(const z of streets)for(let i=1;i<avenues.length;i++){
  const a=avenues[i-1]+half,b=avenues[i]-half;
  rect(a,z-half,b,z+half,z,a-b);
 }
 const g=new THREE.BufferGeometry();
 g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
 g.setAttribute('lane',new THREE.Float32BufferAttribute(lanes,3));
 g.setIndex(indices);g.computeVertexNormals();g.computeBoundingBox();g.computeBoundingSphere();
 return g;
}

// Filter paint over a pixel's footprint. A subpixel stripe contributes a
// fraction of its colour, rather than popping in and out on every frame.
export const laneShader=`
 varying vec3 vLane;
 float strokeAt(float x,float radius,float pixel){
  float h=pixel*.5;
  return clamp((min(x+h,radius)-max(x-h,-radius))/pixel,0.,1.);
 }
 vec3 cityRoad(vec3 base){
  vec2 aa=max(fwidth(vLane.xy),vec2(.001));
  float lengthM=abs(vLane.z);
  if(lengthM<1.)return base;
  float u=abs(vLane.x),v=vLane.y,d=min(v,lengthM-v);
  float side=(v<lengthM*.5?1.:-1.)*sign(vLane.z)*vLane.x;
  float mainLine=smoothstep(5.-aa.y*.5,5.+aa.y*.5,d);
  float yellow=strokeAt(u-.17,.065,aa.x)*mainLine;
  float white=strokeAt(u-5.96,.07,aa.x)*mainLine;
  float dash=strokeAt(mod(v-3.5,8.)-4.,1.5,aa.y);
  float fade=smoothstep(.8,4.,aa.y);
  white+=strokeAt(u-3.08,.075,aa.x)*mix(dash,.375,fade)*mainLine;
  float crossing=strokeAt(mod(vLane.x,.84)-.42,.25,aa.x);
  white+=strokeAt(d-2.35,1.35,aa.y)*strokeAt(u,5.88,aa.x)*mix(crossing,.5/.84,smoothstep(.25,.8,aa.x));
  white+=strokeAt(d-4.675,.175,aa.y)*strokeAt(side-3.14,2.86,aa.x);
  if(lengthM>35.){
   float tip=clamp((d-8.2)/1.5,0.,1.);
   float arrow=strokeAt(d-8.95,.75,aa.y)*strokeAt(side-1.65,.85*tip,aa.x);
   white+=arrow+strokeAt(d-10.95,1.25,aa.y)*strokeAt(side-1.65,.15,aa.x);
  }
  vec3 c=mix(base,vec3(.799,.412,.067),yellow);
  c=mix(c,vec3(.665,.651,.572),min(1.,white));
  c=mix(c,vec3(.038,.042,.044),smoothstep(6.2-aa.x*.5,6.2+aa.x*.5,u));
  float drain=strokeAt(u-6.4,.1675,aa.x)*strokeAt(d-8.,.41,aa.y);
  float slats=strokeAt(mod(d-8.,.13)-.065,.023,aa.y)*(1.-smoothstep(.03,.14,aa.y));
  return mix(c,vec3(.015,.021,.024)+.105*slats,drain);
 }
`;
