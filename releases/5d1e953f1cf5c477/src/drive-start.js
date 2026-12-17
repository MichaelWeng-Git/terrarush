import * as THREE from '../vendor/three/three.module.js';

// Spread texture decoding and uploads over multiple frames so a click can
// interrupt setup. Include the layers bound by custom terrain/road shaders.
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
  if(performance.now()-start>5){
   await nextFrame();
   start=performance.now();
  }
  renderer.initTexture(t);
  if(performance.now()-start>5){
   await nextFrame();
   start=performance.now();
  }
 }
}

// Draw the live course, wheels and controls while the high-detail shaders
// and textures are loading. Never replace the simulation or its camera.
export function createStartPass(renderer,scene,hemi){
 const materials=new Map(),sky=new THREE.Color(0xabc9df);
 let signsReady=false;
 async function prepareSigns(root){
  const signs=new Set();
  root.traverse(node=>{
   const map=node.material?.map;
   if(map?.isCanvasTexture)signs.add(map);
  });
  for(const map of signs){
   await new Promise(requestAnimationFrame);
   renderer.initTexture(map);
  }
  signsReady=true;
 }
 function simple(source,terrain){
  if(source.isMeshBasicMaterial)return source;
  if(!materials.has(source)){
   materials.set(source,new THREE.MeshLambertMaterial({
    color:source===terrain?0xbf7045:source.color??0xffffff,
    side:source.side,vertexColors:source.vertexColors,
    depthWrite:source.depthWrite,visible:source.visible,transparent:source.transparent,opacity:source.opacity
   }));
  }
  const material=materials.get(source);
  if(source.map?.isCanvasTexture){
   material.visible=signsReady;
   if(signsReady&&!material.map){
    material.map=source.map;material.alphaTest=source.alphaTest;material.needsUpdate=true;
   }
  }
  return material;
 }
 function render(camera,root){
  const {driveScenery,terrain}=root.userData;
  const visible=driveScenery?.visible,shadows=renderer.shadowMap.enabled;
  const {background,environment}=scene,intensity=hemi.intensity,original=[];
  try{
   if(driveScenery)driveScenery.visible=false;
   scene.background=sky;scene.environment=null;hemi.intensity=1.65;
   renderer.shadowMap.enabled=false;
   scene.traverseVisible(node=>{
    if(!node.isMesh)return;
    const m=node.material;
    original.push([node,m]);
    node.material=Array.isArray(m)?m.map(item=>simple(item,terrain?.material)):simple(m,terrain?.material);
   });
   renderer.render(scene,camera);
  }finally{
   for(const [node,m] of original)node.material=m;
   renderer.shadowMap.enabled=shadows;
   scene.background=background;scene.environment=environment;hemi.intensity=intensity;
   if(driveScenery)driveScenery.visible=visible;
  }
 }
 return {render,prepareSigns,dispose(){for(const m of materials.values())m.dispose();materials.clear();}};
}
