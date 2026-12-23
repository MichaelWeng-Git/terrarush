// The approach, west straight and finish sit between pairs of ground streets.
// Widths, building setbacks and planting distances are in world metres.
import * as THREE from '../vendor/three/three.module.js';
import {mergeGeometries} from '../vendor/three/BufferGeometryUtils.js';
import {SKY_SUN_DIRECTION} from './drive-environment.js';
import {CITY_LEVEL} from './twist-roadside.js';
import {staticBatch} from './drive-instances.js';
import {streetSurfaceMesh,streetAsphalt,WALK_HEIGHT} from './twist-pavement.js';
import {loadDriveTexture} from './drive-texture.js';

const avenues=[-939,-836,-724,-609,-498,-384,-295,-191,-109,-18,18,102,138,223,313,409,532,643];
const streets=[-866,-758,-654,-578,-542,-437,-348,-278,-242,-155,-76,2,38,133,241];
const half=6.6,walk=5.4;
export const cityAsphalt=()=>streetAsphalt(avenues,streets,half);
const treeURL=new URL('../assets/scenery/tree_small_02-far-biome.webp',import.meta.url);
const nearLine=(value,lines,pad)=>lines.some(v=>Math.abs(v-value)<half+pad);
export function onStreet(x,z,pad=0){
 if(x<avenues[0]-half-pad||x>avenues.at(-1)+half+pad||
    z<streets[0]-half-pad||z>streets.at(-1)+half+pad)return false;
 return nearLine(x,avenues,pad)||nearLine(z,streets,pad);
}

// One plan for every camera, the surface, supports and the scenery. No
// building, verge or lamp is selected randomly again when the camera moves.
export function cityPlan(path){
 const blocks=[],trees=[],lights=[],signals=[],bins=[],benches=[],buildings=[[],[]];
 let seed=34;
 function random(){seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296;}
 const road=path.points.map(p=>p.center);
 function clear(x,z,pad){
  return !road.some(p=>Math.abs(x-p.x)<pad&&Math.abs(z-p.z)<pad);
 }
 function plant(x,z){
  if(!clear(x,z,9.4))return;
  trees.push({x,z,street:onStreet(x,z,3),h:7.8+random()*4.5,angle:random()*Math.PI*2,tint:random()});
 }
 for(let i=1;i<avenues.length;i++)for(let j=1;j<streets.length;j++){
  const x0=avenues[i-1]+half,x1=avenues[i]-half,z0=streets[j-1]+half,z1=streets[j]-half;
  const w=x1-x0,d=z1-z0;
  const district={x0,x1,z0,z1,buildings:[]};blocks.push(district);
  // Keep entire blocks of public green at the bends and beneath
  // the elevated straights. Give other blocks different-sized city lots.
  const nx=w>86?2:1,nz=d>82?2:1;
  const dx=(w-2*walk)/nx,dz=(d-2*walk)/nz;
  if(Math.min(dx,dz)>34&&random()>.1)for(let a=0;a<nx;a++)for(let b=0;b<nz;b++){
   const x=x0+walk+(a+.5)*dx,z=z0+walk+(b+.5)*dz;
   if(!clear(x,z,35))continue;
   const high=random()<(x<-180?.44:.57);
   const height=high?68+random()*47:25+random()*26;
   buildings[+high].push([x,z,height,Math.floor(random()*4)]);
   district.buildings.push({x,z});
  }
  // Keep crossings and the 10 m race deck clear.
  for(const z of [z0+2.1,z1-2.1]){
   const n=Math.floor((w-9)/13);
   for(let k=0;k<n;k++)plant(x0+6+(k+.5)*(w-12)/n,z);
  }
  for(const x of [x0+2.1,x1-2.1]){
   const n=Math.floor((d-9)/13);
   for(let k=0;k<n;k++)plant(x,z0+6+(k+.5)*(d-12)/n);
  }
  // Use the furnishing strip between trees, leaving a continuous clear
  // walk behind it. The paired bins face the footway next to the crossing.
  const corners=[[x0+7.7,z0+1.8,0],[x1-1.8,z0+8.5,-Math.PI/2],
                 [x1-7.7,z1-1.8,Math.PI],[x0+1.8,z1-8.5,Math.PI/2]];
  const side=(i*3+j)%4;
  for(const k of [side,(side+2)%4]){
   const [x,z,yaw]=corners[k];
   if(clear(x,z,8))bins.push({x,z,yaw});
  }
  // Place benches between the actual tree stations, away from shop entrances.
  if(!district.buildings.length||(i+j)%3===0){
   for(const k of [side,(side+1)%4]){
    const horizontal=k%2===0,length=horizontal?w:d,n=Math.floor((length-9)/13);
    if(n<2)continue;
    const along=6+Math.floor(n/2)*(length-12)/n;
    const x=horizontal?x0+along:k===1?x1-2:x0+2;
    const z=horizontal?k===0?z0+2:z1-2:z0+along;
    if(clear(x,z,9))benches.push({x,z,yaw:corners[k][2]});
   }
  }
  if(!district.buildings.length&&Math.min(w,d)>36){
   for(let k=0;k<6;k++)plant(x0+10+random()*(w-20),z0+10+random()*(d-20));
  }
  for(const [x,z,yaw] of [[x0+1,z0+5,Math.PI],[x1-1,z1-5,0]]){
   if(clear(x,z,11))signals.push({x,z,yaw});
  }
  for(const [x,z,yaw] of [[x0+1,z1-6,Math.PI],[x1-1,z0+6,0]]){
   if(clear(x,z,11))lights.push({x,z,yaw});
  }
 }
 // Stagger the far side of the last junction. The finish camera looks
 // directly along an avenue, so an aligned grid would end in empty sky.
 const north=streets[0];
 for(const [i,h] of [81,46,97,71,53,125,92,59,105,65,95].entries()){
  buildings[1].push([path.finish.x+(i-5)*41,north-44-i%2*19,h,i%4]);
 }
 return {blocks,trees,buildings,lights,signals,bins,benches};
}

// Bake the large stationary shadows, parks, kerbs and walking paths once.
// The normal race shadow pass only covers the nearest 90 m.
export function streetSurface(plan,footprints,path){
 const canvas=document.createElement('canvas');
 canvas.width=2496;canvas.height=1728;
 const g=canvas.getContext('2d',{alpha:false});
 g.setTransform(1.5,0,0,1.5,1440,1320);
 // Neutral white carries baked light onto the asphalt, raised paving and
 // paint. In particular the stripe shadows match across intersections.
 g.fillStyle='#fff';g.fillRect(-960,-880,1664,1152);
 g.fillStyle='rgba(56,48,43,.065)';
 for(const sign of [-1,1])for(const offset of [.89,2.35,3.79,5.21]){
  for(const x of avenues)g.fillRect(x+offset*sign-.31,streets[0],.62,streets.at(-1)-streets[0]);
  for(const z of streets)g.fillRect(avenues[0],z+offset*sign-.31,avenues.at(-1)-avenues[0],.62);
 }
 function pad(x,z,w,d,r,color){
  g.fillStyle=color;g.beginPath();g.roundRect(x,z,w,d,r);g.fill();
 }
 for(const {x0,x1,z0,z1,buildings} of plan.blocks){
  const w=x1-x0,d=z1-z0;
  pad(x0+walk,z0+walk,w-2*walk,d-2*walk,2.5,buildings.length?'#a8b890':'#769647');
  const x=(x0+x1)/2,z=(z0+z1)/2;
  if(!buildings.length&&Math.min(w,d)>34){
   g.beginPath();g.moveTo(x0+2,z1-2);g.bezierCurveTo(x,z1-20,x,z0+20,x1-2,z0+2);
   g.lineWidth=3;g.strokeStyle='#fff8dc';g.stroke();
  }
  for(const site of buildings){
   pad(site.x-17,site.z-17,34,34,2,'#ecebe9');
   pad(x0+3,site.z-2,w-6,4,0,'#fffaf0');
   pad(site.x-2,z0+3,4,d-6,0,'#fffaf0');
  }
 }
 for(const {x,z,h,street} of plan.trees){
  if(!street)pad(x-1.18,z-1.18,2.36,2.36,.35,'#59583b');
  g.fillStyle='rgba(13,25,42,.23)';g.beginPath();
  g.ellipse(x-h*.42,z-h*.29,h*.43,h*.29,.58,0,Math.PI*2);g.fill();
  g.beginPath();g.ellipse(x-h*.44,z-h*.31,h*.34,h*.23,.58,0,Math.PI*2);g.fill();
 }
 const sx=-SKY_SUN_DIRECTION.x/SKY_SUN_DIRECTION.y,sz=-SKY_SUN_DIRECTION.z/SKY_SUN_DIRECTION.y;
 for(const {x,z,yaw} of [...plan.bins,...plan.benches]){
  g.save();g.translate(x+sx*.48,z+sz*.48);g.rotate(-yaw);
  g.fillStyle='rgba(16,21,26,.47)';g.fillRect(-1.04,-.53,2.08,1.06);g.restore();
 }
 g.strokeStyle='rgba(19,24,37,.42)';g.lineWidth=.3;g.beginPath();
 for(const [list,h] of [[plan.lights,8.6],[plan.signals,5.7]])for(const {x,z,yaw} of list){
  g.moveTo(x,z);g.lineTo(x+sx*h,z+sz*h);g.lineTo(x+sx*h+Math.cos(yaw)*3,z+sz*h);
 }
 g.stroke();
 g.fillStyle='rgba(12,23,49,.36)';g.beginPath();
 for(const {min,max} of footprints){
  const x=sx*(max.y-CITY_LEVEL),z=sz*(max.y-CITY_LEVEL);
  g.moveTo(min.x+x,min.z+z);g.lineTo(max.x+x,min.z+z);g.lineTo(max.x,min.z);
  g.lineTo(max.x,max.z);g.lineTo(min.x,max.z);g.lineTo(min.x+x,max.z+z);g.closePath();
 }
 g.fill();
 g.strokeStyle='rgba(12,23,49,.38)';g.lineWidth=10;g.lineJoin='round';g.beginPath();
 for(const {center:p} of path.points)g.lineTo(p.x+sx*(p.y-CITY_LEVEL),p.z+sz*(p.y-CITY_LEVEL));
 g.stroke();
 const map=new THREE.CanvasTexture(canvas);
 map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=4;
 return map;
}

// Front, side and crown from the local Poly Haven tree bake. Planes are
// fixed in world space so the tree never pivots with the player's camera.
function streetTree(){
 const cards=[0,1,2].map(i=>{
  const size=i===2?1.053:1.12;
  const plane=new THREE.PlaneGeometry(size,size,i===2?3:1,i===2?3:6);
  const uv=plane.attributes.uv;
  for(let j=0;j<uv.count;j++)uv.setX(j,(i+.006+.988*uv.getX(j))/3);
  if(i===2){
   // A flat top viewed from the viaduct cuts a straight line across the
   // foliage. Drape the overhead bake over the crown, fixed in tree space.
   plane.rotateX(-Math.PI/2);
   const pos=plane.attributes.position;
   for(let j=0;j<pos.count;j++){
    const x=pos.getX(j),z=pos.getZ(j);
    pos.setXYZ(j,x*.89+.025,.98-1.07*x*x-.82*z*z+.07*z,z*.88+.04);
   }
  }else{
   // The source tree leans, so its trunk is off-centre by a different
   // amount in each baked view. Align them from the roots to the fork.
   const trunk=i===0?[0,0,0,.475,.496,.485,.47]:[0,0,0,.573,.618,.644,.646];
   const pos=plane.attributes.position;
   for(let j=0;j<pos.count;j++){
    const u=trunk[Math.floor(j/2)];
    if(u)pos.setX(j,pos.getX(j)+size*(.5-u));
   }
   plane.rotateY(i*Math.PI/2).translate(0,i?.485:.473,0);
  }
  return plane;
 });
 const geometry=mergeGeometries(cards);
 for(const g of cards)g.dispose();
 return geometry;
}
function fixture(build){
 const parts=[];
 function add(x,y,z,w,h,d,c){
  const g=new THREE.BoxGeometry(w,h,d).translate(x,y,z);
  const tint=new THREE.Color(c),colors=new Float32Array(g.attributes.position.count*3);
  for(let i=0;i<colors.length;i+=3)tint.toArray(colors,i);
  g.setAttribute('color',new THREE.BufferAttribute(colors,3));
  parts.push(g);
 }
 build(add);
 const geometry=mergeGeometries(parts);
 for(const g of parts)g.dispose();
 return geometry;
}
function recyclingStation(add){
 // Powder-coated bins with recessed openings, two distinct lid colours
 // and a kickplate. The model's +Z side faces pedestrians.
 for(const sign of [-1,1]){
  const x=sign*.345,c=sign===1?0x22879a:0x389362;
  add(x,.08,0,.56,.16,.55,0x202629);
  add(x,.5,0,.65,.78,.62,0x354149);
  add(x,.88,0,.66,.11,.635,c);
  add(x,1,0,.61,.18,.54,0x10181c);
  for(const dx of [-.285,.285])add(x+dx,1,0,.075,.2,.62,0x364149);
  add(x,1.125,0,.68,.085,.66,c);
  add(x,.63,.318,.21,.13,.02,0xbbd8cc);
 }
}
function parkBench(add){
 for(const x of [-.76,.76]){
  add(x,.225,0,.105,.45,.52,0x2e393e);
  add(x,.68,-.25,.075,.6,.08,0x2e393e);
 }
 for(let i=0;i<3;i++){
  const c=i===1?0xb77b4a:0x9c6037;
  add(0,.47,i*.193-.19,2,.075,.174,c);
  add(0,.65+i*.14,-.186,2,.118,.065,c);
 }
}
function lamp(add,signal){
 const dark=0x26323a,metal=0x546470;
 const height=signal?5.7:8.6;
 add(0,height/2,0,.17,height,.17,metal);
 add(0,.58,0,.35,1.16,.35,dark);
 if(signal){
  add(2.2,height,0,4.6,.16,.16,metal);
  add(4.2,height-.66,0,.56,1.52,.4,dark);
  for(let i=0;i<3;i++)add(4.2,height-.23-i*.45,0,.32,.32,.42,i===0?0xff4023:0x0c1319);
  add(1.5,height+.23,.13,2.5,.78,.12,0x16785b);
  add(1.5,height+.23,.21,1.9,.105,.06,0xe5f1ef);
 }else{
  add(1.18,height,0,2.5,.16,.19,dark);
  add(2.58,height-.06,0,1.36,.22,.47,dark);
  add(2.58,height-.19,0,1.23,.06,.38,0xfff9dd);
 }
}

export async function attachStreets(root,plan){
 const atlas=await loadDriveTexture(treeURL);
 atlas.colorSpace=THREE.SRGBColorSpace;
 const group=new THREE.Group();group.name='Street level';group.position.y=CITY_LEVEL;
 group.userData.collision=false;
 const surface=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.96});
 const {mesh,range}=streetSurfaceMesh(plan,CITY_LEVEL,surface);
 mesh.name='Kerbs and footways';mesh.renderOrder=2;
 group.add(mesh);
 const foliage=new THREE.MeshBasicMaterial({map:atlas,alphaTest:.31,side:THREE.DoubleSide});
 const fixtures=new THREE.MeshLambertMaterial({vertexColors:true});
 const batches=[range];
 function instances(name,geometry,material,list){
  const mesh=new THREE.InstancedMesh(geometry,material,list.length);
  mesh.name=name;
  const matrix=new THREE.Matrix4(),scale=new THREE.Vector3();
  for(const [i,p] of list.entries()){
   matrix.makeRotationY(p.angle??p.yaw);
   if(p.h){
    matrix.scale(scale.set(p.h*.79,p.h,p.h*.79));
    mesh.setColorAt(i,new THREE.Color().setRGB(.86+p.tint*.55,1.08+p.tint*.32,.76+p.tint*.13));
   }
   mesh.setMatrixAt(i,matrix.setPosition(p.x,WALK_HEIGHT,p.z));
  }
  group.add(mesh);
  mesh.updateWorldMatrix(true,false);
  mesh.frustumCulled=false;
  batches.push(staticBatch(mesh));
 }
 instances('Street trees',streetTree(),foliage,plan.trees);
 instances('Street lights',fixture(add=>lamp(add,false)),fixtures,plan.lights);
 instances('Traffic signals',fixture(add=>lamp(add,true)),fixtures,plan.signals);
 instances('Recycling stations',fixture(recyclingStation),fixtures,plan.bins);
 instances('Park benches',fixture(parkBench),fixtures,plan.benches);
 root.add(group);
 return {atlas,surface,update(eye){
  for(const batch of batches)batch.update(eye);
 },dispose(){
  group.removeFromParent();
  for(const mesh of group.children){mesh.geometry.dispose();mesh.dispose?.();}
  foliage.dispose();fixtures.dispose();surface.dispose();atlas.dispose();
 }};
}
