import * as THREE from '../vendor/three/three.module.js';

// Keep enclosed valleys, remove only low ground connected to the outer apron.
// Filtering the scalar field before taking its contour avoids the 2 m lattice
// teeth made by interpolating a binary mask across each terrain triangle.
export function createPreviewFootprint(terrain){
  const {nx,nz,heights,groundHeight:floor,step,x0,z0}=terrain;
  const outside=new Uint8Array(nx*nz),queue=[];
  const visit=i=>{if(!outside[i]&&heights[i]<floor+1.5){outside[i]=1;queue.push(i);}};
  for(let x=0;x<nx;x++){visit(x);visit((nz-1)*nx+x);}
  for(let z=0;z<nz;z++){visit(z*nx);visit(z*nx+nx-1);}
  for(let at=0;at<queue.length;at++){
    const i=queue[at],x=i%nx,z=Math.floor(i/nx);
    if(x)visit(i-1);if(x+1<nx)visit(i+1);if(z)visit(i-nx);if(z+1<nz)visit(i+nx);
  }
  const weights=Array.from({length:9},(_,i)=>Math.exp(-.5*((i-4)/2)**2));
  const sum=weights.reduce((a,b)=>a+b,0),temp=new Float32Array(nx*nz),coverage=new Uint8Array(nx*nz);
  for(let z=0;z<nz;z++)for(let x=0;x<nx;x++){
    let value=0;for(let k=-4;k<=4;k++)value+=(1-outside[z*nx+THREE.MathUtils.clamp(x+k,0,nx-1)])*weights[k+4];
    temp[z*nx+x]=value/sum;
  }
  for(let z=0;z<nz;z++)for(let x=0;x<nx;x++){
    let value=0;for(let k=-4;k<=4;k++)value+=temp[THREE.MathUtils.clamp(z+k,0,nz-1)*nx+x]*weights[k+4];
    coverage[z*nx+x]=Math.round(value/sum*255);
  }
  const texture=new THREE.DataTexture(coverage,nx,nz,THREE.RedFormat,THREE.UnsignedByteType);
  texture.colorSpace=THREE.NoColorSpace;texture.minFilter=texture.magFilter=THREE.LinearFilter;
  texture.generateMipmaps=false;texture.needsUpdate=true;
  return {texture,coverage,grid:new THREE.Vector4(x0-step*.5,z0-step*.5,nx*step,nz*step)};
}
