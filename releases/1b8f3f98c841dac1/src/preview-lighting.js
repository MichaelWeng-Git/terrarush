import * as THREE from '../vendor/three/three.module.js';

// A small circuit thumbnail needs legible fill on its very first frame. Its
// studio light is independent of the asynchronous driving HDR and its shadows.
export function withPreviewLighting(renderer,scene,{sun,hemi,ground},render){
  const saved={background:scene.background,environment:scene.environment,fog:scene.fog,
    exposure:renderer.toneMappingExposure,shadows:renderer.shadowMap.enabled,
    ground:ground.visible,sunColor:sun.color.clone(),sunIntensity:sun.intensity,
    sky:hemi.color.clone(),earth:hemi.groundColor.clone(),hemiIntensity:hemi.intensity,
    clearColor:renderer.getClearColor(new THREE.Color()),clearAlpha:renderer.getClearAlpha()};
  scene.background=null;scene.environment=null;scene.fog=null;ground.visible=false;
  renderer.toneMappingExposure=1.1;renderer.shadowMap.enabled=false;renderer.setClearColor(0,0);
  sun.color.setHex(0xfff7ef);sun.intensity=2.2;
  hemi.color.setHex(0xffffff);hemi.groundColor.setHex(0xb3bcc5);hemi.intensity=3.2;
  try{return render();}
  finally{
    scene.background=saved.background;scene.environment=saved.environment;scene.fog=saved.fog;
    renderer.toneMappingExposure=saved.exposure;renderer.shadowMap.enabled=saved.shadows;
    renderer.setClearColor(saved.clearColor,saved.clearAlpha);ground.visible=saved.ground;
    sun.color.copy(saved.sunColor);sun.intensity=saved.sunIntensity;
    hemi.color.copy(saved.sky);hemi.groundColor.copy(saved.earth);hemi.intensity=saved.hemiIntensity;
  }
}
