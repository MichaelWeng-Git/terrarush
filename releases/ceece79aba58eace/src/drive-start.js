import {courseActivity} from './course-download.js';
import * as THREE from '../vendor/three/three.module.js';
import {buildInSlices} from './drive-build.js';
import {createRaceCar} from './drive-car.js';

// Run the same suspension settling as restart(), but once, while the desert
// assets load. The staging car never owns the race clock or the live controls.
export function prepareDesertGrid(world,spawn,dt){
 const grid=createRaceCar(world);
 grid.reset(spawn);
 function* steps(){
  // Instances share a collision index per geometry. Build even the shapes
  // beyond the first bend before any wheel or camera ray can stall a lap.
  const seen=new Set();
  for(const item of world.colliders){
   if(seen.has(item.mesh.geometry))continue;
   seen.add(item.mesh.geometry);
   void item.triangles;
   yield;
  }
  for(let i=0;i<180;i++){
   grid.step(dt,{});
   if(i%4===3)yield;
  }
  return restore;
 }
 function copyHit(hit){
  return hit&&{...hit,point:hit.point.clone(),normal:hit.normal.clone()};
 }
 function restore(car){
  // Keep the live car, its wheel mounts and its probe references intact.
  // No mutable contact or vector is shared with a future restart.
  for(const key of ['pos','quat','vel','angVel'])car[key].copy(grid[key]);
  for(const [key,value] of Object.entries(grid)){
   if(typeof value==='number'||typeof value==='boolean')car[key]=value;
  }
  car.contacts=grid.contacts.map(copyHit);
  for(let i=0;i<grid.wheels.length;i++){
   car.wheelProbes[i].p.copy(grid.wheelProbes[i].p);
   const {mount,hit,...state}=grid.wheels[i];
   Object.assign(car.wheels[i],state,{hit:copyHit(hit)});
  }
 }
 return buildInSlices(steps());
}

// Some drivers finish compiling a pipeline only on its first non-empty draw.
// In particular, Jumper's first tyre mark appears 2.79 s into a straight launch.
// Submit one primitive per batch, using the real race materials, geometry and
// shadow pass in the existing scissored grid frame. No trail is emitted.
export function warmDesertPass(roots,draw){
 const meshes=[],ranges=new Map(),hiddenGroups=[],noop=()=>{};
 try{
  for(const root of roots)root.traverse(mesh=>{
   // The menu hides the entire effects group as well as its children.
   if(mesh.isGroup&&!mesh.visible){hiddenGroups.push(mesh);mesh.visible=true;}
   if(!mesh.isMesh&&!mesh.isPoints)return;
   const {geometry,visible,frustumCulled,count,castShadow}=mesh;
   const before=Object.hasOwn(mesh,'onBeforeShadow')?mesh.onBeforeShadow:null;
   const after=Object.hasOwn(mesh,'onAfterShadow')?mesh.onAfterShadow:null;
   meshes.push({mesh,visible,frustumCulled,count,castShadow,before,after});
   // Live visibility callbacks normally switch index ranges and instancing
   // offsets in the shadow pass. Keep those ranges unchanged while warming.
   if(before)mesh.onBeforeShadow=noop;
   if(after)mesh.onAfterShadow=noop;
   if(mesh.userData.concreteBarrier||mesh.userData.desertCaster||mesh.parent===root.userData.terrain?.group)mesh.castShadow=true;
   mesh.visible=true;mesh.frustumCulled=false;
   if(mesh.isInstancedMesh)mesh.count=Math.min(1,mesh.instanceMatrix.count);
   if(!ranges.has(geometry)){
    ranges.set(geometry,geometry.drawRange);
    geometry.drawRange={start:0,count:mesh.isPoints?1:3};
   }
  });
  draw();
 }finally{
  for(const group of hiddenGroups)group.visible=false;
  for(const [geometry,range] of ranges)geometry.drawRange=range;
  for(const {mesh,visible,frustumCulled,count,castShadow,before,after} of meshes){
   mesh.visible=visible;mesh.frustumCulled=frustumCulled;mesh.castShadow=castShadow;
   if(mesh.isInstancedMesh)mesh.count=count;
   if(before)mesh.onBeforeShadow=before;
   if(after)mesh.onAfterShadow=after;
  }
 }
}

// The starting camera cannot see most of Jumper's terrain or the back of the
// first bend. compileAsync prepares programs, not the vertex/index buffers.
// In Three r160 a zero-count draw still binds both, without shading any pixels.
// Share the exact geometries so the upload is reused by the race renderer.
export async function prepareDesertGeometry(renderer,root,isCurrent){
 const seen=new Set(),batch=new THREE.Scene(),camera=new THREE.Camera();
 const material=new THREE.MeshBasicMaterial(),target=new THREE.WebGLRenderTarget(1,1,{depthBuffer:false});
 root.traverse(node=>{if(node.isMesh)seen.add(node.geometry);});
 function flush(){
  const previous=renderer.getRenderTarget(),ranges=[];
  try{
   renderer.setRenderTarget(target);
   for(const {geometry} of batch.children){
    ranges.push(geometry.drawRange);
    geometry.drawRange={start:0,count:0};
   }
   renderer.render(batch,camera);
  }finally{
   for(let i=0;i<ranges.length;i++)batch.children[i].geometry.drawRange=ranges[i];
   batch.clear();
   renderer.setRenderTarget(previous);
  }
 }
 function* steps(){
  let bytes=0;
  for(const geometry of seen){
   if(!isCurrent())return;
   const mesh=new THREE.Mesh(geometry,material);
   mesh.frustumCulled=false;
   batch.add(mesh);
   bytes+=geometry.index?.array.byteLength??0;
   for(const attr of Object.values(geometry.attributes))bytes+=attr.array.byteLength;
   if(bytes>=2*1024*1024){
    flush();bytes=0;
    yield;
   }
  }
  if(batch.children.length)flush();
 }
 try{await buildInSlices(steps());}
 finally{material.dispose();target.dispose();}
}

// Prepare full-resolution scans without stalling the track picker. Reserve
// the final texture at full size, then upload horizontal strips between frames.
// Generate the same full mip chain only after the last strip is in place.
async function uploadScan(renderer,texture,yieldIfBusy){
 const image=texture.image;
 if(!renderer.capabilities?.isWebGL2||typeof ImageBitmap==='undefined'||!(image instanceof ImageBitmap)
    ||!texture.generateMipmaps||texture.isFramebufferTexture||image.width*image.height<2048*1024||texture.isCompressedTexture)return false;
 const {width,height}=image,rows=Math.max(1,Math.floor(1024*1024/width));
 const strip=new THREE.Texture(),offset=new THREE.Vector2();
 // Three r160 reserves empty mip levels for a framebuffer texture. Restore
 // its normal image path immediately so context restoration uses the source.
 try{
  texture.isFramebufferTexture=true;texture.generateMipmaps=false;
  renderer.initTexture(texture);
 }catch{
  texture.needsUpdate=true;
  return false;
 }finally{
  delete texture.isFramebufferTexture;texture.generateMipmaps=true;
 }
 try{
  for(let y=0;y<height;y+=rows){
   const h=Math.min(rows,height-y);
   await yieldIfBusy();
   strip.image=await createImageBitmap(image,0,y,width,h,{
    premultiplyAlpha:texture.premultiplyAlpha?'premultiply':'none',colorSpaceConversion:'none'
   });
   try{
    texture.generateMipmaps=y+h===height;
    renderer.copyTextureToTexture(offset.set(0,y),strip,texture);
   }finally{
    texture.generateMipmaps=true;
    strip.image.close();
   }
  }
  return true;
 }catch{
  texture.needsUpdate=true;
  return false;
 }finally{strip.dispose();}
}

// Spread texture decoding and uploads over multiple frames to keep the lobby
// responsive. Include the layers bound by custom terrain/road shaders.
export async function prepareTextures(renderer,scene,extra){
 const textures=new Set(extra);
 scene.traverse(node=>{
  if(!node.material)return;
  for(const material of [node.material].flat()){
   for(const t of Object.values(material))if(t?.isTexture&&!t.isRenderTargetTexture)textures.add(t);
  }
 });
 // Upload decoded bitmaps. Uploading an HTML image directly can synchronously
 // decode and flip a large scan on the frame that is processing steering.
 const bitmaps=new Map();
 // Let shader setup finish its frame first. Some browsers spend the
 // entire frame budget decoding a single bitmap before the GPU upload.
 const nextFrame=()=>new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
 await nextFrame();
 let start=performance.now();
 const yieldIfBusy=async()=>{
  if(performance.now()-start>6){
   await nextFrame();
   start=performance.now();
  }
 };
 for(const t of textures){
  if(!t.image||!t.version)continue;
  if(typeof createImageBitmap==='function'&&t.image instanceof HTMLImageElement){
   const source=t.image;
   const key=[source.currentSrc||source.src,t.flipY,t.premultiplyAlpha].join('|');
   try{
    if(!bitmaps.has(key))bitmaps.set(key,await createImageBitmap(source,{
     imageOrientation:t.flipY?'flipY':'from-image',
     premultiplyAlpha:t.premultiplyAlpha?'premultiply':'none',colorSpaceConversion:'none'
    }));
    t.image=bitmaps.get(key);
   }catch{ /* Retain the original image on browsers without bitmap conversion. */ }
  }
  await yieldIfBusy();
  if(!await uploadScan(renderer,t,yieldIfBusy))renderer.initTexture(t);
  await yieldIfBusy();
 }
}

// Clicking a card queues a move to the grid. Neither the physics world nor
// the grey menu model is evidence that the race scene has finished loading.
export async function prepareRaceScene(next,jobs,prepareFrame,timeoutMs=60000){
 let timeout;
 const expired=new Promise((_,reject)=>{
  // A slow, progressing download or a background tab is not a hung scene.
  let activeSince=Date.now();
  function check(){
   if(globalThis.document?.hidden)activeSince=Date.now();
   const left=timeoutMs-(Date.now()-Math.max(activeSince,courseActivity()));
   if(left<=0)reject(new Error('Track loading timed out.'));
   else timeout=setTimeout(check,left);
  }
  timeout=setTimeout(check,timeoutMs);
 });
 try{
  await Promise.race([Promise.all(jobs),expired]);
  const data=next.object.userData;
  if(next.detailed&&(!data.driveMarkers||!data.concreteBarriers))throw Error('Track furniture is missing.');
  if(next.desert&&(!data.driveScenery?.visible||!data.driveScenery.parent||!data.driveScenery.children.length)){
   throw Error('Desert scenery is missing.');
  }
  await Promise.race([prepareFrame(),expired]);
 }finally{clearTimeout(timeout);}
}

// A reload also releases partially assembled GPU resources and clears any
// cached, rejected imports. Never resume a failed load in the racing phase.
export function showCourseRetry(error){
 console.error('Track preparation failed',error);
 const get=id=>document.getElementById(id);
 get('launch-title').textContent='Track could not load';
 get('launch-description').textContent='Check your connection and try again.';
 get('launch-instructions').hidden=true;
 const retry=get('launch-link');
 retry.href=location.href;retry.textContent='Retry';
 retry.onclick=event=>{event.preventDefault();location.reload();};
 get('launch-help').hidden=false;retry.focus();
}
