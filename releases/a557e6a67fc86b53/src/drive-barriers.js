import * as THREE from '../vendor/three/three.module.js';
import {GLTFLoader} from '../vendor/three/GLTFLoader.js';
import {mergeGeometries} from '../vendor/three/BufferGeometryUtils.js';

const assetURL=new URL('../assets/barriers/weathered-concrete/yellow-black-game.glb',import.meta.url);
const v=a=>new THREE.Vector3(...a);

// Keep the existing mesh as the collider. Only its rendered rail faces are
// replaced; the road surface, lane width and collision envelope stay identical.
export function buildBarrierSkin(road,source){
  const runs=road.userData.railRuns||[];
  if(!runs.length)return null;
  const base=source.clone();base.computeBoundingBox();
  const min=base.boundingBox.min,size=base.boundingBox.getSize(new THREE.Vector3());
  const pieces=[];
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
      piece.computeVertexNormals();pieces.push(piece);
    }
  }
  base.dispose();
  if(!pieces.length)return null;
  const barriers=mergeGeometries(pieces);for(const p of pieces)p.dispose();
  barriers.computeBoundingBox();barriers.computeBoundingSphere();

  const data={};for(const key of Object.keys(road.attributes))data[key]=[];
  const rails=road.attributes.rail;
  for(let i=0;i<road.attributes.position.count;i+=3){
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

export function createDriveBarriers(renderer){
  let pending;
  const geometryCache=new Map();
  function load(){
    if(pending)return pending;
    pending=new Promise((resolve,reject)=>{
      let expired=false;
      const timer=setTimeout(()=>{expired=true;reject(new Error('Concrete barrier loading timed out.'));},45000);
      new GLTFLoader().load(assetURL.href,gltf=>{
        clearTimeout(timer);
        const meshes=[];gltf.scene.traverse(o=>{if(o.isMesh)meshes.push(o);});
        if(expired){for(const m of meshes){m.geometry.dispose();for(const t of [m.material.map,m.material.normalMap,m.material.roughnessMap,m.material.metalnessMap])t?.dispose();m.material.dispose();}return;}
        if(meshes.length!==1){reject(new Error('Expected the single yellow concrete barrier.'));return;}
        const mesh=meshes[0],material=mesh.material;
        for(const texture of new Set([material.map,material.normalMap,material.roughnessMap,material.metalnessMap]))if(texture){texture.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());texture.needsUpdate=true;}
        material.normalScale.setScalar(.45);
        resolve({geometry:mesh.geometry,material});
      },undefined,e=>{clearTimeout(timer);reject(e);});
    }).catch(e=>{pending=null;throw e;});
    return pending;
  }
  return{
    preload:load,
    async attach(root){
      const asset=await load(),staged=[];
      // Stage everything before swapping, so any failed load/build leaves the
      // complete original rails visible and driveable.
      let sliceStart=performance.now();
      for(const batch of [...root.children]){
        if(!batch.isInstancedMesh||!batch.geometry.userData.railRuns?.length)continue;
        const original=batch.geometry;
        if(!geometryCache.has(original))geometryCache.set(original,buildBarrierSkin(original,asset.geometry));
        const skin=geometryCache.get(original);if(!skin)continue;
        const mesh=new THREE.InstancedMesh(skin.barriers,asset.material,batch.count);
        mesh.instanceMatrix.copy(batch.instanceMatrix);mesh.matrix.copy(batch.matrix);mesh.matrixAutoUpdate=batch.matrixAutoUpdate;
        mesh.userData.collision=false;mesh.userData.concreteBarrier=true;
        mesh.castShadow=mesh.receiveShadow=true;mesh.computeBoundingBox();mesh.computeBoundingSphere();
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
