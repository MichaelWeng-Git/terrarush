import {raceFile,loadRaceModel} from './course-download.js';
import {loadDriveTexture} from './drive-texture.js';
import * as THREE from '../vendor/three/three.module.js';
import {GLTFLoader} from '../vendor/three/GLTFLoader.js';
import {CANYON_ROCKS} from './canyon-layout.js';
import {START_CLIFF} from './start-cliff-layout.js';
import {woodlandHabitat} from './woodland-habitat.js';
import {buildNow,buildInSlices} from './drive-build.js';

// These meshes are an art layer only. The road and terrain contact meshes are
// deliberately never replaced, reparented, displaced or registered here.
export function layeredRockGeometry(variant=0){
 const positions=[],indices=[],rings=[0,.07,.11,.23,.27,.39,.44,.59,.64,.78,.83,.94,1],sides=18;
 for(let row=0;row<rings.length;row++)for(let i=0;i<=sides;i++){
  const a=i%sides/sides*Math.PI*2,h=rings[row],ledge=row%2===0?.04:-.045;
  const outline=1+.12*Math.sin(a*3+variant)+.08*Math.cos(a*5+variant*1.7);
  const radius=(.5-.16*h+ledge)*(1+.035*Math.sin(row*1.7+variant))*outline;
  const shear=Math.sin(h*3+variant)*.035;
  positions.push(Math.cos(a)*radius+shear,h+.018*Math.sin(a*2+variant)*Math.sin(h*Math.PI),Math.sin(a)*radius);
 }
 for(let j=0;j<rings.length-1;j++)for(let i=0;i<sides;i++){
  const a=j*(sides+1)+i,b=a+sides+1;indices.push(a,b,a+1,a+1,b,b+1);
 }
 const cap=positions.length/3;positions.push(0,1,0);
 for(let i=0;i<sides;i++)indices.push(cap,(rings.length-1)*(sides+1)+i+1,(rings.length-1)*(sides+1)+i);
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));g.setIndex(indices);g.computeVertexNormals();g.computeBoundingSphere();return g;
}
export function sandstoneMaterial(source,colorMap){
 const material=source.clone();material.map=null;material.roughnessMap=null;material.metalnessMap=null;material.aoMap=null;material.normalMap=null;material.color.setHex(0xffffff);material.roughness=1;
 material.onBeforeCompile=shader=>{
  shader.uniforms.canyonStone={value:colorMap};
  shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vStoneWorld; varying vec3 vStoneNormal;')
   .replace('#include <begin_vertex>',`#include <begin_vertex>
    vec4 stonePoint=vec4(transformed,1.);
    #ifdef USE_INSTANCING
    stonePoint=instanceMatrix*stonePoint;
    #endif
    vStoneWorld=(modelMatrix*stonePoint).xyz;vStoneNormal=inverseTransformDirection(transformedNormal,viewMatrix);`);
  shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vStoneWorld; varying vec3 vStoneNormal; uniform sampler2D canyonStone;')
   .replace('#include <color_fragment>',`#include <color_fragment>
    vec3 sw=pow(abs(normalize(vStoneNormal)),vec3(4));sw/=max(dot(sw,vec3(1)),.00001);
    vec3 base=vStoneWorld/14.5;
    vec3 sp=base+vec3(.9*sin(base.z*.31+base.x*.19)+.35*sin(base.y*.73+base.z*.13),.18*sin(base.x*.43)+.12*sin(base.z*.57),.85*sin(base.x*.29-base.z*.17)+.4*sin(base.y*.61+base.x*.11));
    vec3 stone=texture2D(canyonStone,sp.zy).rgb*sw.x+texture2D(canyonStone,sp.xz).rgb*sw.y+texture2D(canyonStone,sp.xy).rgb*sw.z;
    diffuseColor.rgb*=stone;`);
 };material.customProgramCacheKey=()=> 'scanned-canyon-sandstone-v2';return material;
}
function landscapeNoise(x,z){
 const hash=(x,z)=>{const v=Math.sin(x*127.1+z*311.7)*43758.5453;return v-Math.floor(v);};
 const ix=Math.floor(x),iz=Math.floor(z);let u=x-ix,v=z-iz;u=u*u*(3-2*u);v=v*v*(3-2*v);
 return THREE.MathUtils.lerp(THREE.MathUtils.lerp(hash(ix,iz),hash(ix+1,iz),u),THREE.MathUtils.lerp(hash(ix,iz+1),hash(ix+1,iz+1),u),v);
}
function distantHeight(x,z){
 const r=Math.hypot(x-71,z+141),t=THREE.MathUtils.clamp((r-600)/1150,0,1),ridge=Math.sin(Math.PI*t)**.8;
 const broad=landscapeNoise(x/310,z/310),middle=1-Math.abs(landscapeNoise(x/110+31,z/110-17)*2-1),fine=landscapeNoise(x/35,z/35);
 if(r<600){const rise=THREE.MathUtils.smoothstep(r,320,600);return 32+rise*78+(1-rise)*(broad*9+fine*4);}
 return 110+ridge*(75+broad*175+middle*48+fine*17);
}
export function mountainGeometry(){return buildNow(mountainSteps());}
// Match Three's face order and Float32 accumulation. On the no-worker path
// a single computeVertexNormals call otherwise spans almost a whole frame.
function* indexedNormals(geometry){
 const p=geometry.attributes.position.array,indices=geometry.index.array,normals=new Float32Array(p.length);
 const a=new THREE.Vector3(),b=new THREE.Vector3(),face=new THREE.Vector3();
 for(let i=0;i<indices.length;i+=3){
  if(!(i%3072))yield;
  b.fromArray(p,indices[i+1]*3);
  a.fromArray(p,indices[i]*3).sub(b);
  face.fromArray(p,indices[i+2]*3).sub(b).cross(a);
  for(let k=i;k<i+3;k++){
   const n=indices[k]*3;
   normals[n]+=face.x;normals[n+1]+=face.y;normals[n+2]+=face.z;
  }
 }
 for(let n=0;n<normals.length;n+=3){
  if(!(n%3072))yield;
  a.fromArray(normals,n).normalize().toArray(normals,n);
 }
 geometry.setAttribute('normal',new THREE.BufferAttribute(normals,3));
}
function* mountainSteps(){
 const steps=300,rings=70,c=new THREE.Color(),sky=new THREE.Color(0x727e7a),soil=new THREE.Color(0x94734c),woods=new THREE.Color(0x4c592d);
 const positions=new Float32Array((steps+1)*(rings+1)*3),colors=new Float32Array(positions.length),indices=new Uint16Array(steps*rings*6);
 for(let j=0;j<=rings;j++)for(let i=0;i<=steps;i++){
  if(!i)yield;
  const a=i/steps*Math.PI*2,t=j/rings,r=1+t*1749,x=71+Math.cos(a)*r,z=-141+Math.sin(a)*r,y=distantHeight(x,z);
  const offset=(j*(steps+1)+i)*3;
  positions[offset]=x;positions[offset+1]=y;positions[offset+2]=z;
  const dx=distantHeight(x+8,z)-distantHeight(x-8,z),dz=distantHeight(x,z+8)-distantHeight(x,z-8);
  const steep=Math.hypot(dx,dz)/16;
  const open=landscapeNoise(x/95,z/95);
  c.copy(woods).lerp(soil,Math.max(THREE.MathUtils.smoothstep(steep,.3,.95),(1-THREE.MathUtils.smoothstep(open,.18,.42))*.7));c.lerp(sky,THREE.MathUtils.smoothstep(t,.5,1)*.16);
  const nx=-dx/16,nz=-dz/16;
  const sunlight=Math.max(0,(nx*.554241+.741859+nz*.377441)/Math.hypot(nx,1,nz));
  const tone=(.80+.32*sunlight)*(.94+landscapeNoise(x*.05,z*.05)*.12);
  colors[offset]=c.r*tone;colors[offset+1]=c.g*tone;colors[offset+2]=c.b*tone;
  if(j<rings&&i<steps){
   const n=(j*steps+i)*6,a=j*(steps+1)+i,b=a+steps+1;
   indices[n]=a;indices[n+1]=a+1;indices[n+2]=b;
   indices[n+3]=a+1;indices[n+4]=b+1;indices[n+5]=b;
  }
 }
 yield;
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(positions,3));g.setAttribute('color',new THREE.BufferAttribute(colors,3));g.setIndex(new THREE.BufferAttribute(indices,1));
 yield* indexedNormals(g);return g;
}
function distantMeshHeight(x,z){
 // Root each tree on the rendered polar triangles, not the smoother analytic
 // height function; otherwise trunks can float above a coarse ridge.
 const r=Math.hypot(x-71,z+141),j=Math.max(0,Math.min(69,Math.floor((r-1)/1749*70)));
 const angle=(Math.atan2(z+141,x-71)+Math.PI*2)%(Math.PI*2),i=Math.floor(angle/(Math.PI*2)*300);
 const point=(ring,step)=>{const radius=1+ring/70*1749,a=step/300*Math.PI*2;const px=71+Math.cos(a)*radius,pz=-141+Math.sin(a)*radius;return new THREE.Vector3(px,0,pz);};
 const a=point(j,i),b=point(j,i+1),c=point(j+1,i),d=point(j+1,i+1),p=new THREE.Vector3(x,0,z),weights=new THREE.Vector3();
 let triangle=[a,b,c];THREE.Triangle.getBarycoord(p,...triangle,weights);
 if(Math.min(weights.x,weights.y,weights.z)<-.00001){triangle=[b,d,c];THREE.Triangle.getBarycoord(p,...triangle,weights);}
 return triangle.reduce((sum,v,k)=>sum+distantHeight(v.x,v.z)*weights.getComponent(k),0);
}
export function distantTerrainMaterial(surfaceMaterial){
 // Identical linear albedo, sun, sky and tone mapping on both sides of the
 // island boundary. Share loaded maps; only skip invisible subpixel normals.
 const material=surfaceMaterial.clone();
 material.vertexColors=false;
 material.userData.environmentBackdrop=true;
 material.onBeforeCompile=surfaceMaterial.onBeforeCompile;
 material.customProgramCacheKey=surfaceMaterial.customProgramCacheKey;
 material.onBeforeRender=surfaceMaterial.onBeforeRender;
 return material;
}

function distantForest(source){
 const group=new THREE.Group();group.name='DistantWorld / forested ridgelines';group.userData.collision=false;
 if(!source)return group;
 let seed=631222;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const matrices=[],matrix=new THREE.Matrix4(),q=new THREE.Quaternion(),pos=new THREE.Vector3(),scale=new THREE.Vector3(),up=new THREE.Vector3(0,1,0);
 for(let n=0;n<25000;n++){
  const a=rand()*Math.PI*2,r=620+rand()*730,x=71+Math.cos(a)*r,z=-141+Math.sin(a)*r;
  const {grove}=woodlandHabitat(x,z);
  if(grove<.28||rand()>grove*.78)continue;
  const height=distantHeight(x,z),steep=Math.hypot(distantHeight(x+5,z)-distantHeight(x-5,z),distantHeight(x,z+5)-distantHeight(x,z-5))/10;
  if(steep>.82)continue;
  pos.set(x,distantMeshHeight(x,z)-.6,z);const treeScale=(14+rand()*12)/14.878;scale.set(treeScale*1.15,treeScale,treeScale*1.15);q.setFromAxisAngle(up,rand()*Math.PI*2);matrix.compose(pos,q,scale);matrices.push(matrix.clone());
 }
 for(const part of source.parts){
  const m=part.material.clone();m.onBeforeCompile=part.material.onBeforeCompile;m.customProgramCacheKey=part.material.customProgramCacheKey;m.color.setRGB(1,1,1);const mesh=new THREE.InstancedMesh(part.geometry.clone(),m,matrices.length);
  mesh.userData.collision=false;matrices.forEach((matrix,i)=>mesh.setMatrixAt(i,matrix));mesh.computeBoundingSphere();group.add(mesh);
 }
 return group;
}
function riverGeometry(terrain){
 const positions=[],uv=[],indices=[];
 // Follow the existing low valley from A towards L, below every road deck.
 const points=[[174,-350],[145,-358],[108,-348],[76,-330],[38,-328],[-2,-344],[-42,-351],[-86,-337],[-130,-316],[-176,-300],[-230,-270],[-280,-225]];
 const curve=new THREE.CatmullRomCurve3(points.map(([x,z])=>new THREE.Vector3(x,0,z))),count=130;
 for(let i=0;i<=count;i++){
  const t=i/count,p=curve.getPoint(t),d=curve.getTangent(t),width=(7+3*Math.sin(t*9)**2)*Math.min(1,t*18,(1-t)*18);
  for(const side of [-1,1]){const x=p.x-d.z*side*width,z=p.z+d.x*side*width;positions.push(x,terrain.groundHeight+.12,z);uv.push((side+1)/2,t*30);}
  if(i){const a=(i-1)*2,b=i*2;
   const mid=curve.getPoint((i-.5)/count),surface=terrain.visualSurface||terrain.surface.bind(terrain),g=surface(mid.x,mid.z);
   if(!g||Math.abs(g.point.y-terrain.groundHeight)<.65)indices.push(a,a+1,b,a+1,b+1,b);
  }
 }
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(indices);g.computeVertexNormals();return g;
}
function waterMaterial(){
 const m=new THREE.MeshStandardMaterial({color:0x365653,roughness:.36,metalness:.12,envMapIntensity:1.1});
 m.defines={USE_UV:''};m.onBeforeCompile=s=>{
  s.fragmentShader=s.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
   float edge=smoothstep(.30,.49,abs(vUv.x-.5));
   float ripple=sin(vUv.y*44.+sin(vUv.x*24.))*sin(vUv.y*13.-vUv.x*9.);
   diffuseColor.rgb=mix(diffuseColor.rgb*(.94+.06*ripple),vec3(.12,.14,.09),edge*.7);`);
 };m.customProgramCacheKey=()=> 'canyon-static-water-v1';return m;
}
function rockVariant(source,variant){
 const geometry=source.clone();
 if(variant<2)return geometry;
 // Mirroring the scan breaks recurring silhouettes without losing its UVs or
 // adding triangles. Reverse winding as well as normals for the reflected face.
 const position=geometry.attributes.position,normal=geometry.attributes.normal;
 for(let i=0;i<position.count;i++){
  position.setX(i,-position.getX(i));normal.setX(i,-normal.getX(i));
 }
 if(geometry.index){
  const indices=geometry.index.array;
  for(let i=1;i<indices.length;i+=3){
   const vertex=indices[i];indices[i]=indices[i+1];indices[i+1]=vertex;
  }
 }else for(const attribute of Object.values(geometry.attributes)){
  for(let i=0;i<attribute.count;i+=3)for(let k=0;k<attribute.itemSize;k++){
   const a=(i+1)*attribute.itemSize+k,b=(i+2)*attribute.itemSize+k,v=attribute.array[a];
   attribute.array[a]=attribute.array[b];attribute.array[b]=v;
  }
 }
 geometry.computeBoundingSphere();return geometry;
}
export function buildCliffBedding(){return buildNow(beddingSteps());}
function* beddingSteps(){
 const bedding=new THREE.BufferGeometry();
 bedding.setAttribute('position',new THREE.Float32BufferAttribute(START_CLIFF.positions,3));
 bedding.setIndex(START_CLIFF.indices);
 yield* indexedNormals(bedding);bedding.computeBoundingSphere();
 return bedding;
}
export function createCanyonVisuals(...args){return buildNow(canyonSteps(...args));}
export function* canyonSteps(terrain,maps={},forestSource=null,ridges=null,bedding=null){
 if(!bedding)bedding=yield* beddingSteps();
 const group=new THREE.Group();group.name='TerrainVisuals / Cliffs';group.userData.collision=false;
 const material=maps.material?(maps.cliffColor?sandstoneMaterial(maps.material,maps.cliffColor):maps.material.clone()):new THREE.MeshStandardMaterial({color:0x9a7650,roughness:1});
 material.envMapIntensity=.8;
 const mountainMaterial=maps.mountain?sandstoneMaterial(maps.mountain.material,maps.cliffColor):material;
 const matrix=new THREE.Matrix4(),q=new THREE.Quaternion(),pos=new THREE.Vector3(),scale=new THREE.Vector3(),up=new THREE.Vector3(0,1,0),color=new THREE.Color();
 const artSurface=terrain.visualSurface||terrain.surface.bind(terrain);
 const beddingMaterial=terrain.material.clone();beddingMaterial.onBeforeCompile=terrain.material.onBeforeCompile;beddingMaterial.customProgramCacheKey=terrain.material.customProgramCacheKey;
 const bedrock=new THREE.Mesh(bedding,beddingMaterial);bedrock.name='Start escarpment / connected bedding';bedrock.userData.collision=false;bedrock.castShadow=true;bedrock.receiveShadow=true;group.add(bedrock);
 for(let variant=0;variant<4;variant++){
  yield;
  const isMountain=variant===2&&maps.mountain;
  const source=isMountain?maps.mountain.geometry:maps.geometry;
  const records=CANYON_ROCKS.filter(p=>p.variant===variant),mesh=new THREE.InstancedMesh(source?rockVariant(source,variant):layeredRockGeometry(variant),isMountain?mountainMaterial:material,records.length);
  mesh.name='Layered sandstone '+variant;mesh.userData.collision=false;mesh.castShadow=false;mesh.receiveShadow=true;
  records.forEach((p,i)=>{
   const ground=artSurface(p.x,p.z),old=terrain.surface(p.x,p.z);let floor=ground.point.y;
   for(let k=0;k<8;k++){const foot=artSurface(p.x+Math.cos(k*Math.PI/4)*p.radius*.65,p.z+Math.sin(k*Math.PI/4)*p.radius*.65);if(foot)floor=Math.min(floor,foot.point.y);}
   const height=Math.min(p.height*1.35,Math.max(p.height*.75,ground.point.y-floor+8));
   const y=Math.min(p.y+ground.point.y-old.point.y,floor+height*.12-.8);
   pos.set(p.x,y,p.z);scale.set(p.width,height,p.depth);q.setFromAxisAngle(up,p.yaw);matrix.compose(pos,q,scale);mesh.setMatrixAt(i,matrix);color.setRGB(.91+p.tone*.12,.91+p.tone*.1,.89+p.tone*.09);mesh.setColorAt(i,color);
  });
  mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere();group.add(mesh);
 }
 yield;
 const mountains=new THREE.Mesh(ridges??(yield* mountainSteps()),distantTerrainMaterial(terrain.material));mountains.name='DistantWorld / non-driving mountain ridges';mountains.userData.collision=false;group.add(mountains);
 const forest=distantForest(forestSource);group.add(forest);
 const water=new THREE.Mesh(riverGeometry(terrain),waterMaterial());water.name='Water / valley stream';water.userData.collision=false;group.add(water);
 const mapBackdrop=maps.overviewBackdrop??false;
 group.update=camera=>{mountains.visible=!!camera&&(!camera.isOrthographicCamera||mapBackdrop);water.visible=mountains.visible;forest.visible=mountains.visible;};
 group.userData.placements=CANYON_ROCKS;
 group.dispose=()=>{const materials=new Set();group.traverse(mesh=>{if(!mesh.isMesh)return;mesh.geometry.dispose();materials.add(mesh.material);mesh.dispose?.();});for(const m of materials)m.dispose();group.clear();group.removeFromParent();group.dispatchEvent({type:'dispose'});};
 return group;
}
function* closeRockBack(source){
 // Photogrammetry supplies the exposed face. Close its open scan boundary into
 // a buried rock root so oblique views cannot see a paper-thin floating sheet.
 // Keep the scan's original indexed vertices for the colour pass. Only the
 // new flat-shaded triangles at the back need their own normals and UVs.
 const {position:vertices,normal,uv}=source.attributes;
 const positions=Array.from(vertices.array),normals=Array.from(normal.array),texcoords=Array.from(uv.array),edges=new Map();
 const indices=source.index?Array.from(source.index.array):Array.from({length:vertices.count},(_,i)=>i);
 // Weld coincident scan vertices for boundary detection only. Build a key
 // once per source vertex, retaining UV seams in the rendered triangles.
 const ids=new Uint32Array(vertices.count),keys=new Map();
 for(let i=0;i<vertices.count;i++){
  if(!(i%256))yield;
  const key=Math.round(vertices.getX(i)*1e5)+','+Math.round(vertices.getY(i)*1e5)+','+Math.round(vertices.getZ(i)*1e5);
  if(!keys.has(key))keys.set(key,keys.size);
  ids[i]=keys.get(key);
 }
 for(let i=0;i<indices.length;i+=3){
  if(!(i%768))yield;
  for(let k=0;k<3;k++){
   const a=indices[i+k],b=indices[i+(k+1)%3],ka=ids[a],kb=ids[b];
   const id=Math.min(ka,kb)*vertices.count+Math.max(ka,kb),e=edges.get(id);
   if(e)e.count++;else edges.set(id,{a,b,count:1});
  }
 }
 const a=new THREE.Vector3(),b=new THREE.Vector3(),root=new THREE.Vector3(0,-.12,-.3),face=new THREE.Vector3(),triangle=new THREE.Triangle();
 for(const e of edges.values())if(e.count===1){
  a.fromBufferAttribute(vertices,e.b);b.fromBufferAttribute(vertices,e.a);triangle.set(a,b,root).getNormal(face);
  const first=positions.length/3;
  indices.push(first,first+1,first+2);
  positions.push(...a.toArray(),...b.toArray(),...root.toArray());for(let k=0;k<3;k++)normals.push(...face.toArray());texcoords.push(0,0,1,0,.5,1);
 }
 const out=new THREE.BufferGeometry();out.setIndex(indices);out.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));out.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));out.setAttribute('uv',new THREE.Float32BufferAttribute(texcoords,2));out.computeBoundingSphere();source.dispose();return out;
}
export async function loadCanyonMaps(renderer){
 const [gltf,mountainGLTF]=await Promise.all(['rock_face_02','mountainside'].map(slug=>loadRaceModel(new GLTFLoader(),new URL('../assets/scenery/'+slug+'-game.glb',import.meta.url).href)));
 const asset=await buildInSlices(assetSteps(gltf,renderer));
 asset.mountain=await buildInSlices(assetSteps(mountainGLTF,renderer));
 const color=await loadDriveTexture(new URL('../assets/materials/cliff-side/cliff_side_diff_2k.webp',import.meta.url).href);
 color.colorSpace=THREE.SRGBColorSpace;color.wrapS=color.wrapT=THREE.RepeatWrapping;color.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());asset.cliffColor=color;
 const response=await raceFile(new URL('../assets/scenery/geology/surface.f32?v=1',import.meta.url));
 if(!response.ok)throw new Error('Canyon surface did not load.');
 asset.visualHeights=new Float32Array(await response.arrayBuffer());return asset;
}
export function prepareCanyonAsset(...args){return buildNow(assetSteps(...args));}
function* assetSteps(gltf,renderer){
 gltf.scene.updateMatrixWorld(true);let source;
 gltf.scene.traverse(object=>{if(object.isMesh)source=object;});
 const geometry=source.geometry.clone().applyMatrix4(source.matrixWorld);geometry.computeBoundingBox();
 const bounds=geometry.boundingBox,size=bounds.getSize(new THREE.Vector3()),center=bounds.getCenter(new THREE.Vector3());
 geometry.translate(-center.x,-bounds.min.y,-center.z);geometry.scale(1/size.x,1/size.y,1/size.z);geometry.computeBoundingSphere();
 const material=source.material;material.roughness=1;material.metalness=0;
 for(const texture of new Set([material.map,material.normalMap,material.roughnessMap,material.metalnessMap,material.aoMap]))if(texture){texture.anisotropy=Math.min(8,renderer?.capabilities.getMaxAnisotropy()??1);texture.needsUpdate=true;}
 source.geometry.dispose();return{geometry:yield* closeRockBack(geometry),material};
}
