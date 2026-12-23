import {courseActivity} from './course-download.js';
import * as THREE from '../vendor/three/three.module.js';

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
