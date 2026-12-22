import {loadRaceModel} from './course-download.js';
import * as THREE from '../vendor/three/three.module.js';
import {GLTFLoader} from '../vendor/three/GLTFLoader.js';
import {buildNow,buildInSlices} from './drive-build.js';
import {prepareInstanceViews} from './drive-instances.js';
import {mergeGeometries} from '../vendor/three/BufferGeometryUtils.js';

const assetURL=new URL('../assets/barriers/weathered-concrete/yellow-black-game.glb',import.meta.url);
const v=a=>new THREE.Vector3(...a);

// Keep the existing mesh as the collider. Only its rendered rail faces are
// replaced; the road surface, lane width and collision envelope stay identical.
export function buildBarrierSkin(road,source){
  return buildNow(skinSteps(road,source));
}
function* skinSteps(road,source){
  const runs=road.userData.railRuns||[];
  if(!runs.length)return null;
  const base=source.clone();base.computeBoundingBox();
  const min=base.boundingBox.min,size=base.boundingBox.getSize(new THREE.Vector3());
  const pieces=[],boxes=[],point=new THREE.Vector3();
  for(const run of runs){
    const inner=run.sections.map(s=>v(s.inner)),outer=run.sections.map(s=>v(s.outer));
    const centers=inner.map((p,i)=>p.clone().add(outer[i]).multiplyScalar(.5));
    const distances=[0];
    for(let i=1;i<centers.length;i++)distances.push(distances[i-1]+centers[i].distanceTo(centers[i-1]));
    const length=distances.at(-1);
    if(length<1e-5)continue;
    const count=Math.max(1,Math.ceil(length/2)),span=length/count;
    const a=new THREE.Vector3(),b=new THREE.Vector3();
    const sample=(s,t)=>{
      let i=0;while(i<distances.length-2&&distances[i+1]<s)i++;
      const f=THREE.MathUtils.clamp((s-distances[i])/(distances[i+1]-distances[i]||1),0,1);
      a.lerpVectors(inner[i],outer[i],t);
      b.lerpVectors(inner[i+1],outer[i+1],t);
      return a.lerp(b,f);
    };
    for(let n=0;n<count;n++){
      const piece=base.clone(),p=piece.attributes.position;
      for(let i=0;i<p.count;i++){
        const x=(p.getX(i)-min.x)/size.x,y=(p.getY(i)-min.y)/size.y,z=(p.getZ(i)-min.z)/size.z;
        const mapped=sample((n+x)*span,run.side<0?1-z:z);
        mapped.y+=y*.6;
        p.setXYZ(i,mapped.x,mapped.y,mapped.z);
      }
      // Store a local bound for each three-panel tile. Computing it while
      // mapping avoids a second walk of the vertices on the first race frame.
      if(!(pieces.length%3))boxes.push(new THREE.Box3());
      const box=boxes.at(-1);
      for(let i=0;i<p.count;i++)box.expandByPoint(point.fromBufferAttribute(p,i));
      piece.computeVertexNormals();pieces.push(piece);
      if(!(pieces.length%8))yield;
    }
  }
  base.dispose();
  if(!pieces.length)return null;
  const barriers=mergeGeometries(pieces);for(const p of pieces)p.dispose();
  barriers.userData.segmentIndices=source.index?.count;
  const panelBoxes=barriers.userData.panelBoxes=new Float32Array(boxes.length*6);
  boxes.forEach((box,i)=>{box.min.toArray(panelBoxes,i*6);box.max.toArray(panelBoxes,i*6+3);});
  barriers.computeBoundingBox();barriers.computeBoundingSphere();

  yield;
  const data={};for(const key of Object.keys(road.attributes))data[key]=[];
  const rails=road.attributes.rail;
  for(let i=0;i<road.attributes.position.count;i+=3){
    if(!(i%600))yield;
    if(rails.getX(i)===1)continue;
    for(const [key,a] of Object.entries(road.attributes))for(let j=0;j<a.itemSize*3;j++)data[key].push(a.array[i*a.itemSize+j]);
  }
  // Restore the side of the road slab below the barrier, not the old blue rail.
  const color=new THREE.Color(0x555b58);
  for(const run of runs)for(let i=0;i<run.sections.length-1;i++){
    const a=v(run.sections[i].outer),b=v(run.sections[i+1].outer),c=b.clone(),d=a.clone();
    a.y-=.7;b.y-=.7;
    const normal=new THREE.Triangle(a,b,c).getNormal(new THREE.Vector3());
    for(const p of [a,b,c,a,c,d]){
      data.position.push(...p);data.normal.push(...normal);data.color.push(color.r,color.g,color.b);
      data.rail.push(1);data.roadUV.push(0,0);data.roadDetail.push(0);
    }
  }
  const deck=new THREE.BufferGeometry();
  for(const [key,a] of Object.entries(road.attributes))deck.setAttribute(key,new THREE.Float32BufferAttribute(data[key],a.itemSize));
  deck.userData.collisionGeometry=road.userData.collisionGeometry||road;
  deck.computeBoundingBox();deck.computeBoundingSphere();
  return{deck,barriers,segments:pieces.length};
}

// Send only geometry, never the live renderer, material, or collision graph.
// The source is cloned by postMessage. Only the worker's result buffers move.
export function packRailGeometry(g,output=false){
  const attributes={};
  for(const [name,a] of Object.entries(g.attributes)){
    if(a.isInterleavedBufferAttribute)throw new Error('Interleaved rail input');
    attributes[name]={array:a.array,itemSize:a.itemSize,normalized:a.normalized};
  }
  return {attributes,index:g.index?.array,box:g.boundingBox,sphere:g.boundingSphere,
    userData:output?{segmentIndices:g.userData.segmentIndices,panelBoxes:g.userData.panelBoxes}:{railRuns:g.userData.railRuns}};
}
export function unpackRailGeometry(data){
  const g=new THREE.BufferGeometry();
  for(const [name,a] of Object.entries(data.attributes)){
    g.setAttribute(name,new THREE.BufferAttribute(a.array,a.itemSize,a.normalized));
  }
  if(data.index)g.setIndex(new THREE.BufferAttribute(data.index,1));
  if(data.box)g.boundingBox=new THREE.Box3().copy(data.box);
  if(data.sphere)g.boundingSphere=new THREE.Sphere().copy(data.sphere);
  g.userData=data.userData;
  return g;
}

async function workerSkins(roads,source){
  if(typeof Worker==='undefined')return null;
  let worker,timer;
  try{
    worker=new Worker(new URL('./drive-barriers-worker.js',import.meta.url),{type:'module'});
    return await new Promise(resolve=>{
      timer=setTimeout(()=>resolve(null),10000);
      worker.onmessage=event=>resolve(event.data);
      worker.onerror=event=>{event.preventDefault();resolve(null);};
      worker.postMessage({source:packRailGeometry(source),roads:roads.map(g=>packRailGeometry(g))});
    });
  }catch{return null;}
  finally{clearTimeout(timer);worker?.terminate();}
}

export async function prepareBarrierSkins(roads,source,cache){
  const missing=[...new Set(roads)].filter(g=>!cache.has(g));
  if(!missing.length)return;
  const entries=await workerSkins(missing,source);
  function* collect(){
    for(const [i,g] of missing.entries()){
      if(cache.has(g))continue;
      let skin;
      if(entries){
        const result=entries[i];
        if(result){
          const deck=unpackRailGeometry(result.deck);
          deck.userData.collisionGeometry=g.userData.collisionGeometry||g;
          skin={deck,barriers:unpackRailGeometry(result.barriers),segments:result.segments};
        }
      }else skin=yield* skinSteps(g,source);
      cache.set(g,skin);
      yield;
    }
  }
  await buildInSlices(collect());
}

// Per-track visibility may reorder a singleton's indices. Keep immutable
// vertex attributes shared across courses, with an independent draw range.
function panelGeometry(source,count){
  if(count!==1||!source.index)return source;
  const geometry=new THREE.BufferGeometry();
  for(const [name,attr] of Object.entries(source.attributes))geometry.setAttribute(name,attr);
  geometry.setIndex(source.index.clone());
  geometry.boundingBox=source.boundingBox;
  geometry.boundingSphere=source.boundingSphere;
  geometry.userData=source.userData;
  return geometry;
}

export function createDriveBarriers(renderer){
  let pending;
  const geometryCache=new Map();
  function load(){
    if(pending)return pending;
    pending=loadRaceModel(new GLTFLoader(),assetURL).then(gltf=>{
      const meshes=[];gltf.scene.traverse(o=>{if(o.isMesh)meshes.push(o);});
      if(meshes.length!==1)throw Error('Expected the single yellow concrete barrier.');
      const mesh=meshes[0],material=mesh.material;
      for(const texture of new Set([material.map,material.normalMap,material.roughnessMap,material.metalnessMap]))if(texture){texture.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());texture.needsUpdate=true;}
      material.normalScale.setScalar(.45);
      return {geometry:mesh.geometry,material};
    }).catch(e=>{pending=null;throw e;});
    return pending;
  }
  return{
    preload:load,
    async attach(root){
      const asset=await load(),staged=[];
      // Stage everything before swapping, so any failed load/build leaves the
      // complete original rails visible and driveable.
      const batches=root.children.filter(m=>m.isInstancedMesh&&m.geometry.userData.railRuns?.length);
      await prepareBarrierSkins(batches.map(m=>m.geometry),asset.geometry,geometryCache);
      let sliceStart=performance.now();
      for(const batch of batches){
        const skin=geometryCache.get(batch.geometry);if(!skin)continue;
        const mesh=new THREE.InstancedMesh(panelGeometry(skin.barriers,batch.count),asset.material,batch.count);
        mesh.instanceMatrix.copy(batch.instanceMatrix);mesh.matrix.copy(batch.matrix);mesh.matrixAutoUpdate=batch.matrixAutoUpdate;
        mesh.userData.collision=false;mesh.userData.concreteBarrier=true;
        mesh.castShadow=mesh.receiveShadow=true;mesh.computeBoundingBox();mesh.computeBoundingSphere();
        if(mesh.count>1)prepareInstanceViews(mesh);
        staged.push({batch,skin,mesh});
        // The car can already be moving while these decorative meshes load.
        if(performance.now()-sliceStart>4&&typeof requestAnimationFrame==='function'){
          await new Promise(requestAnimationFrame);
          sliceStart=performance.now();
        }
      }
      for(const {batch,skin,mesh} of staged){batch.geometry=skin.deck;root.add(mesh);}
      root.userData.concreteBarriers=true;
    },
  };
}
