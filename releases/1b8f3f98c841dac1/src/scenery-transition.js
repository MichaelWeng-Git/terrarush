import * as THREE from '../vendor/three/three.module.js';
// Complementary screen-door coverage retains depth writing and avoids sorting
// hundreds of transparent trees. Only the transitioning trees render twice.
export function installSceneryFade(mesh,count){
 const baseCompile=mesh.material.onBeforeCompile,baseKey=mesh.material.customProgramCacheKey();
 mesh.geometry=mesh.geometry.clone();mesh.material=mesh.material.clone();
 const range=new THREE.InstancedBufferAttribute(new Float32Array(count*2),2).setUsage(THREE.DynamicDrawUsage);
 mesh.geometry.setAttribute('lodRange',range);
 const compile=shader=>{
  shader.vertexShader='attribute vec2 lodRange;varying vec2 vLodRange;\n'+shader.vertexShader;
  shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvLodRange=lodRange;');
  shader.fragmentShader='varying vec2 vLodRange;\n'+shader.fragmentShader;
  shader.fragmentShader=shader.fragmentShader.replace('#include <clipping_planes_fragment>',`#include <clipping_planes_fragment>
   float coverage=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
   if(coverage<vLodRange.x||coverage>=vLodRange.y)discard;`);
 };
 mesh.material.onBeforeCompile=(shader,renderer)=>{baseCompile.call(mesh.material,shader,renderer);compile(shader);};mesh.material.customProgramCacheKey=()=>'scenery-crossfade-v2:'+baseKey;
 mesh.customDepthMaterial=new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking,map:mesh.material.map,alphaTest:mesh.material.alphaTest,side:mesh.material.side});
 mesh.customDepthMaterial.onBeforeCompile=compile;mesh.customDepthMaterial.customProgramCacheKey=()=>'scenery-depth-crossfade-v1';
 return range;
}
