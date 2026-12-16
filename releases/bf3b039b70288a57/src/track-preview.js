import * as THREE from '../vendor/three/three.module.js';
import {createPreviewFootprint} from './terrain-preview-footprint.js';

// The driving terrain extends to a rectangular ground apron. Only in the menu,
// trim that flat apron at the feet of the actual hills, without a translucent rim.
export function createTrackPreview(loaded){
 const terrain=loaded.object.userData.terrain,bounds=loaded.overviewBounds.clone();
 const samples=[],matrix=new THREE.Matrix4(),sample=new THREE.Vector3();
 // Use occupied geometry instead of the corners of one large mostly-empty box.
 // This lets the real map fill the card without cropping its outer roads.
 for(const mesh of loaded.object.children)if(mesh.isInstancedMesh&&mesh.geometry.attributes.roadDetail){
  mesh.geometry.computeBoundingBox();const box=mesh.geometry.boundingBox;
  for(let i=0;i<mesh.count;i++){
   mesh.getMatrixAt(i,matrix);
   for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z]){
    sample.set(x,y,z).applyMatrix4(matrix);samples.push(sample.x,sample.y,sample.z);
   }
  }
 }
 if(!terrain)return {bounds,points:new Float32Array(samples),begin(){},end(){},dispose(){}};
 const point=new THREE.Vector3();
 const footprint=createPreviewFootprint(terrain);
 const material=terrain.material.clone();
 material.transparent=false;material.depthWrite=true;
 const terrainCompile=terrain.material.onBeforeCompile,terrainCacheKey=terrain.material.customProgramCacheKey();
 material.onBeforeCompile=(shader,renderer)=>{
  terrainCompile.call(material,shader,renderer);
  shader.uniforms.previewFootprint={value:footprint.texture};shader.uniforms.previewGrid={value:footprint.grid};
  shader.vertexShader='varying vec2 vPreviewPosition;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvPreviewPosition = position.xz;');
  shader.fragmentShader='uniform sampler2D previewFootprint;\nuniform vec4 previewGrid;\nvarying vec2 vPreviewPosition;\n'+shader.fragmentShader.replace('#include <alphatest_fragment>',`
   if (texture2D(previewFootprint,(vPreviewPosition-previewGrid.xy)/previewGrid.zw).r < 0.5) discard;
   #include <alphatest_fragment>`);
 };
 material.customProgramCacheKey=()=> terrainCacheKey+'-preview-continuous-contour-v3';
 for(const mesh of terrain.group.children){
  const positions=mesh.geometry.attributes.position;
  for(let i=0;i<positions.count;i++){
   const x=Math.round((positions.getX(i)-terrain.x0)/terrain.step),z=Math.round((positions.getZ(i)-terrain.z0)/terrain.step);
   if(footprint.coverage[z*terrain.nx+x]<112)continue;
   point.fromBufferAttribute(positions,i);bounds.expandByPoint(point);
   if(x%4===0&&z%4===0)samples.push(point.x,point.y,point.z);
  }
 }
 return {
  bounds,points:new Float32Array(samples),
  begin(){for(const mesh of terrain.group.children)mesh.material=material;},
  end(){for(const mesh of terrain.group.children)mesh.material=terrain.material;},
  dispose(){material.dispose();footprint.texture.dispose();}
 };
}

// Orthographic framing keeps the model at one scale while the user rotates it.
export function previewFrameHeight(points,target,camera,aspect){
 const right=new THREE.Vector3(1,0,0).applyQuaternion(camera.quaternion);
 const up=new THREE.Vector3(0,1,0).applyQuaternion(camera.quaternion);
 let height=30;
 for(let i=0;i<points.length;i+=3){
  const x=points[i]-target.x,y=points[i+1]-target.y,z=points[i+2]-target.z;
  height=Math.max(height,(Math.abs(x*right.x+y*right.y+z*right.z)+8)/aspect,Math.abs(x*up.x+y*up.y+z*up.z)+8);
 }
 return height;
}
