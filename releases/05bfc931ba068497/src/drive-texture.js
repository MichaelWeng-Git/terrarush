import {raceFile} from './course-download.js';
import * as THREE from '../vendor/three/three.module.js';

// Decode compressed files directly. Converting an HTML image to a flipped
// bitmap at upload time can synchronously stall the driving thread for 80 ms.
export async function loadDriveTexture(url,{flip=true}={}){
  const blob=await raceFile(url).then(r=>{
    if(!r.ok)throw new Error('Could not load '+url);
    return r.blob();
  });
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),45000);
  try{
    if(typeof createImageBitmap==='function'){
      try{
        const image=await createImageBitmap(blob,{
          imageOrientation:flip?'flipY':'from-image',
          premultiplyAlpha:'none',colorSpaceConversion:'none'
        });
        if(controller.signal.aborted){image.close();throw controller.signal.reason;}
        const texture=new THREE.Texture(image);
        texture.needsUpdate=true;
        texture.addEventListener('dispose',()=>image.close());
        return texture;
      }catch(error){
        if(controller.signal.aborted)throw error;
        // Unsupported bitmap formats can still load as regular images.
      }
    }
    const objectURL=URL.createObjectURL(blob);
    return await new Promise((resolve,reject)=>{
      const {signal}=controller;
      signal.onabort=()=>reject(new Error('Texture loading timed out.'));
      new THREE.TextureLoader().loadAsync(objectURL).then(texture=>{
        if(signal.aborted)texture.dispose();
        else resolve(texture);
      },reject);
    }).finally(()=>URL.revokeObjectURL(objectURL));
  }finally{clearTimeout(timer);}
}

export async function loadScan(url,colorSpace,renderer,options){
  const texture=await loadDriveTexture(url,options);
  texture.colorSpace=colorSpace;
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  texture.minFilter=THREE.LinearMipmapLinearFilter;
  texture.magFilter=THREE.LinearFilter;
  texture.anisotropy=Math.min(8,renderer?.capabilities.getMaxAnisotropy()??1);
  return texture;
}
