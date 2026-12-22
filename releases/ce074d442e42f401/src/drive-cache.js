import * as THREE from '../vendor/three/three.module.js';

// Only used for the built-in course. A missing or stale file falls back to
// generating exactly the same road and terrain from the current layout.
export async function restoreDriveCache(buffer,runtime,layout){
 if(!buffer)return null;
 const size=new DataView(buffer).getUint32(0,true);
 const header=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,4,size)));
 const source=new TextEncoder().encode(JSON.stringify([runtime.types,layout]));
 const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',source));
 if(header.version!==1||header.source!==Array.from(hash,b=>b.toString(16).padStart(2,'0')).join(''))return null;
 const values=new Float32Array(buffer,4+Math.ceil(size/4)*4);
 function unpack(offset,length){
  if(!(length>0&&offset>=0&&offset+length<=values.length))throw Error('Invalid drive data');
  return values.subarray(offset,offset+length);
 }
 function build({attributes,railRuns,jumpPath,collision}){
  const geometry=new THREE.BufferGeometry();
  for(const [name,stride,offset,length] of attributes){
   geometry.setAttribute(name,new THREE.BufferAttribute(unpack(offset,length),stride));
  }
  if(railRuns)geometry.userData.railRuns=railRuns;
  if(jumpPath)geometry.userData.jumpPath=jumpPath;
  if(collision){
   const collider=build(collision);
   geometry.userData.collisionGeometry=collider;
   geometry.addEventListener('dispose',()=>collider.dispose());
  }
  geometry.computeBoundingBox();geometry.computeBoundingSphere();
  return geometry;
 }
 const terrain=header.terrain;
 terrain.heights=unpack(...terrain.heights);
 if(terrain.heights.length!==terrain.nx*terrain.nz||terrain.step!==2)return null;
 for(const corridor of terrain.jumpCorridors)for(const end of [corridor.from,corridor.to]){
  end.lip=new THREE.Vector3().copy(end.lip);
  end.direction=new THREE.Vector3().copy(end.direction);
 }
 const parts=header.parts.map(([key,desc])=>[key,build(desc)]);
 for(const [key,geometry] of parts)runtime.models.cache.set(key,geometry);
 return terrain;
}
