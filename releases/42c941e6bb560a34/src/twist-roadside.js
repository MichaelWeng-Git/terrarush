import * as THREE from '../vendor/three/three.module.js';
import {mergeGeometries} from '../vendor/three/BufferGeometryUtils.js';

// Lowest deck on the city layout is y=0. The city and the
// collision plane share one level, independent of the old hills in the cache.
export const CITY_LEVEL=-4;
export const REFLECTOR_SPACING=10;
const isGate=type=>/^tr:(Checkpoint|Finish|Start)/.test(type);

export function cityRoadSections(root,layout){
 // Read before the barrier skin replaces the authored cross sections.
 const spans=[],gateSeats=[],matrix=new THREE.Matrix4();
 for(const mesh of root.children){
  const runs=mesh.geometry?.userData.railRuns;
  if(!runs?.length||!mesh.userData.indices?.length)continue;
  for(const [slot,index] of mesh.userData.indices.entries()){
   mesh.getMatrixAt(slot,matrix);
   // The 10 m reflectors only approximate the gate locations. Anchor each
   // bracket at the exact midpoint of its gate's own straight outer rail.
   if(isGate(layout.blocks[index].t)){
    for(const {sections} of runs){
     const edge=new THREE.Vector3(...sections[0].outer).lerp(new THREE.Vector3(...sections.at(-1).outer),.5);
     const local=new THREE.Matrix4().makeRotationY(edge.x<0?Math.PI:0).setPosition(edge);
     gateSeats.push(matrix.clone().multiply(local));
    }
   }
   spans[index]=runs[0].sections.map(({outer},i)=>{
    const a=new THREE.Vector3(...outer).applyMatrix4(matrix);
    const b=new THREE.Vector3(...runs[1].sections[i].outer).applyMatrix4(matrix);
    return {center:a.clone().lerp(b,.5),side:b.sub(a).multiplyScalar(.5)};
   });
  }
 }
 let distance=0,tail,finish;
 const points=[],gates=[];
 for(const [index,span] of spans.entries()){
  if(!span?.length)throw Error('Missing city road section '+index);
  if(tail&&tail.center.distanceToSquared(span[0].center)>tail.center.distanceToSquared(span.at(-1).center))span.reverse();
  if(tail&&tail.side.dot(span[0].side)<0)for(const p of span)p.side.negate();
  const start=distance;
  for(const p of span){
   const d=tail?tail.center.distanceTo(p.center):0;
   if(tail&&d<1e-5)continue;
   p.distance=distance+=d;
   points.push(p);tail=p;
  }
  const type=layout.blocks[index].t;
  if(isGate(type))gates.push((start+distance)/2);
  if(type==='tr:Finish')finish=span[0].center.clone().lerp(span.at(-1).center,.5);
 }
 return {points,gates,gateSeats,finish,length:distance};
}

// Place markers by metres along the actual rail, including ramps and bends.
// 200 km/h passes 5.56 pairs per second, 80 km/h passes 2.22.
export function cityStations({points,gates,length}){
 const stations=[];
 let i=1;
 for(let d=REFLECTOR_SPACING;d<length;d+=REFLECTOR_SPACING){
  while(i<points.length-1&&points[i].distance<d)i++;
  const a=points[i-1],b=points[i],t=(d-a.distance)/(b.distance-a.distance);
  const center=a.center.clone().lerp(b.center,t),side=a.side.clone().lerp(b.side,t);
  const gate=gates.some(g=>Math.round(g/REFLECTOR_SPACING)*REFLECTOR_SPACING===d);
  // Assign the nearest station to each approach marker. Use the same
  // tie-break for both halves of an exactly 5 m offset.
  const next=gates.find(g=>g>d);
  const remaining=next?Math.round(next/REFLECTOR_SPACING)*REFLECTOR_SPACING-d:0;
  const bands=remaining<=60&&remaining%20===0?remaining/20:0;
  stations.push({d,center,side,gate,bands});
 }
 return stations;
}

function colouredBox(x,y,z,w,h,depth,tint){
 const g=new THREE.BoxGeometry(w,h,depth).translate(x,y,z);
 const rgb=new THREE.Color(tint),colors=new Float32Array(g.attributes.position.count*3);
 for(let i=0;i<colors.length;i+=3)rgb.toArray(colors,i);
 g.setAttribute('color',new THREE.BufferAttribute(colors,3));
 return g;
}
function combined(parts){
 const result=mergeGeometries(parts);
 for(const g of parts)g.dispose();
 return result;
}
function reflector(bands){
 const height=1.03,width=.18,depth=.18;
 const parts=[colouredBox(0,height/2,0,width,height,depth,0x17252e)];
 // The rail is 60 cm high. Keep the same cap and illuminated area above
 // it on every post, including the three amber countdown markers.
 const count=bands||1,strip=(.24-(count-1)*.03)/count;
 for(let i=0;i<count;i++){
  parts.push(colouredBox(0,height-.09-strip/2-i*(strip+.03),0,width+.024,strip,depth+.024,bands?0xffb626:0x65e4db));
 }
 return combined(parts);
}

// The arch legs start 23 cm beyond the edge of the elevated deck. A tapered
// concrete corbel keys into the slab and cradles the entire foot, stopping
// below both the chevrons and the rail cap. Local +X points away from the lane.
function gateBracket(){
 const profile=new THREE.Shape();
 profile.moveTo(-.10,-.63);
 profile.lineTo(.46,-.63);
 profile.lineTo(1.78,-.42);
 profile.lineTo(1.78,.20);
 profile.lineTo(1.70,.28);
 profile.lineTo(-.10,.28);
 profile.closePath();
 return new THREE.ExtrudeGeometry(profile,{depth:1.4,bevelThickness:.035,bevelSize:.035,bevelSegments:1})
   .translate(0,0,-.7);
}

// Paint and crash cushions are cosmetic. The arch itself owns the timing
// plane and the whole buffer after it remains clear for the result camera.
function finishDetails(path){
 const {center:end}=path.points.at(-1);
 const length=end.distanceTo(path.finish);
 const parts=[],tile=.4;
 for(let row=-1;row<=1;row++)for(let col=-10;col<=10;col++){
  parts.push(colouredBox(col*tile,0,row*tile,tile,.012,tile,
   (row+col)%2===0?0x15191b:0xeeeae1));
 }
 for(let i=-4;i<=4;i++){
  parts.push(colouredBox(i,.56,-length+.58,.987,1.12,1,i%2?0xe8e6dd:0xc63f38));
  parts.push(colouredBox(i,1.14,-length+.58,.987,.08,1,0x283039));
 }
 const g=combined(parts);
 g.rotateY(Math.atan2(path.finish.x-end.x,path.finish.z-end.z));
 return g.translate(...path.finish.toArray());
}

export function attachCityRoadside(root,path,onStreet){
 const stations=cityStations(path);
 const groups=[[],[],[],[]],piers=[];
 const mounts=new THREE.Group();mounts.name='Twist viaduct';mounts.userData.collision=false;
 root.add(mounts);
 for(const {d,center,side,gate,bands} of stations){
  const yaw=Math.atan2(-side.z,side.x);
  if(!gate)for(const sign of [-1,1]){
   // Mount on the outer half of the 40 cm barrier, never in the lane.
   const base=center.clone().addScaledVector(side,sign*.989);
   base.y-=.08;
   groups[bands].push(new THREE.Matrix4().makeRotationY(yaw).setPosition(base));
  }
  if(d%30!==0||onStreet(center.x,center.z,2.2))continue;
  // Leave the full lower carriageway and its overhead flags clear at crossings.
  if(path.points.some(p=>p.center.y<center.y-2&&Math.abs(p.distance-d)>15&&
    Math.hypot(p.center.x-center.x,p.center.z-center.z)<12))continue;
  const height=center.y-CITY_LEVEL-.45;
  if(height>0)piers.push(new THREE.Matrix4().makeRotationY(yaw).scale(new THREE.Vector3(1,height,1))
    .setPosition(center.x,CITY_LEVEL,center.z));
 }
 const markers=new THREE.MeshBasicMaterial({vertexColors:true,toneMapped:false});
 const stone=new THREE.MeshStandardMaterial({color:0x81868a,roughness:.93});
 function batch(g,mat,transforms){
  const mesh=new THREE.InstancedMesh(g,mat,transforms.length);
  transforms.forEach((matrix,i)=>mesh.setMatrixAt(i,matrix));
  mesh.userData.collision=false;
  mesh.receiveShadow=mat===stone;
  mounts.add(mesh);
  return mesh;
 }
 for(const [bands,transforms] of groups.entries())batch(reflector(bands),markers,transforms);
 batch(new THREE.CylinderGeometry(1.3,1.05,1,8).scale(1.55,1,1).translate(0,.5,0),stone,piers);
 batch(gateBracket(),stone,path.gateSeats).name='Gate brackets';
 const paint=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.86});
 const finish=new THREE.Mesh(finishDetails(path),paint);
 finish.name='Finish stripe and runout';finish.userData.collision=false;finish.receiveShadow=true;
 mounts.add(finish);
 return {dispose(){
  mounts.removeFromParent();
  for(const mesh of mounts.children){mesh.geometry.dispose();mesh.dispose?.();}
  markers.dispose();stone.dispose();paint.dispose();
 }};
}
