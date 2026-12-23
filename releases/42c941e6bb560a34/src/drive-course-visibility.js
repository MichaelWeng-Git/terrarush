import * as THREE from '../vendor/three/three.module.js';
import {barrierRanges,prepareTerrainRanges,terrainOcclusion} from './desert-relief.js';
import {staticBatch,shadowCasterVolume} from './drive-instances.js';
import {buildInSlices} from './drive-build.js';

// Elevated city roads have a flat apron and no terrain tiles to occlude rails.
export async function prepareCourseVisibility(root,barriersReady){
  const terrain=root.userData.terrain;
  const field=terrain?{group:terrain.group,material:terrain.material,desertRelief:terrain}:null;
  terrain?.group.updateWorldMatrix(true,true);
  const ranges=field?await prepareTerrainRanges(field):[];
  await barriersReady;
  function* prepareRails(){
    for(const mesh of root.children){
      if(!mesh.userData.concreteBarrier)continue;
      mesh.updateWorldMatrix(true,false);
      ranges.push(barrierRanges(mesh)??staticBatch(mesh));
      yield;
    }
  }
  await buildInSlices(prepareRails());
  const casters=shadowCasterVolume();
  const clip=new THREE.Matrix4(),eye=new THREE.Frustum();
  return {
    update(camera,delta,sun){
      camera.updateMatrixWorld();
      clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
      eye.setFromProjectionMatrix(clip);
      sun.updateMatrixWorld();sun.target.updateMatrixWorld();sun.shadow.updateMatrices(sun);
      const light=casters(eye,sun),occlusion=field?terrainOcclusion(field,camera):null;
      for(const range of ranges)range.update(eye,light,occlusion);
    },
    dispose(){for(const range of ranges)range.restore();}
  };
}
