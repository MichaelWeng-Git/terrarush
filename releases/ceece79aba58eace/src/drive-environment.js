import {raceFile} from './course-download.js';
import * as THREE from '../vendor/three/three.module.js';
import {RGBELoader} from '../vendor/three/RGBELoader.js';

const skyURL=new URL('../assets/environments/kloofendal-partly-cloudy/kloofendal_48d_partly_cloudy_puresky_2k.hdr',import.meta.url);
// Measured from the selected HDR's bright solar disk, in Three's equirectangular
// orientation. The directional light and the visible sun share this direction.
export const SKY_SUN_DIRECTION=new THREE.Vector3(.554241,.741859,.377441).normalize();

export const DRIVE_LIGHTING=Object.freeze({
  environment:1.35,sun:1.6,sunColor:0xfff3e4,hemisphere:.24,fallbackHemisphere:1.4,exposure:.85,background:1,
  sunDiskDegrees:4,sunHaloDegrees:6,
});

export function createLightingSource(texture,profile=DRIVE_LIGHTING){
  // This Three.js version has no scene.environmentIntensity. Keep the visible
  // photograph untouched and prepare a separate HDR for ambient reflections.
  // Replace only its solar disk with neighbouring sky: the directional light
  // supplies that energy and its shadows, instead of lighting everything twice.
  const source=texture.clone(),{width,height}=texture.image,data=texture.image.data.slice();
  source.source=new THREE.Source({...texture.image,data});
  const half=texture.type===THREE.HalfFloatType;
  const read=half?THREE.DataUtils.fromHalfFloat:v=>v;
  const write=half?THREE.DataUtils.toHalfFloat:v=>v;
  const inner=Math.cos(THREE.MathUtils.degToRad(profile.sunDiskDegrees));
  const outer=Math.cos(THREE.MathUtils.degToRad(profile.sunHaloDegrees));
  const ring=Math.cos(THREE.MathUtils.degToRad(profile.sunHaloDegrees+2));
  const cosines=new Float32Array(width*height),fill=[0,0,0];let weight=0;
  const cosPhi=new Float32Array(width),sinPhi=new Float32Array(width);
  for(let x=0;x<width;x++){const phi=2*Math.PI*((x+.5)/width-.5);cosPhi[x]=Math.cos(phi);sinPhi[x]=Math.sin(phi);}
  for(let y=0;y<height;y++){
    const theta=Math.PI*(y+.5)/height,sy=Math.cos(theta),r=Math.sin(theta);
    for(let x=0;x<width;x++){
      const index=y*width+x,i=index*4;
      const dot=r*(cosPhi[x]*SKY_SUN_DIRECTION.x+sinPhi[x]*SKY_SUN_DIRECTION.z)+sy*SKY_SUN_DIRECTION.y;
      cosines[index]=dot;
      if(dot<=outer&&dot>=ring){for(let c=0;c<3;c++)fill[c]+=read(data[i+c])*r;weight+=r;}
    }
  }
  for(let c=0;c<3;c++)fill[c]/=Math.max(weight,1e-8);
  for(let i=0;i<data.length;i+=4){
    const blend=THREE.MathUtils.smoothstep(cosines[i/4],outer,inner);
    for(let c=0;c<3;c++)data[i+c]=write(THREE.MathUtils.lerp(read(data[i+c]),fill[c],blend)*profile.environment);
  }
  source.needsUpdate=true;return source;
}

// Decode the panorama and process its two million lighting samples off the
// driving thread. The renderer still creates and owns all WebGL resources.
export function decodeSky(bytes,profile){
  const {data,width,height,type}=new RGBELoader().parse(bytes);
  const source=new THREE.DataTexture(data,width,height,THREE.RGBAFormat,type);
  const lighting=createLightingSource(source,profile).image.data;
  return {data,lighting,width,height,type};
}

async function loadSky(profile){
  const response=await raceFile(skyURL);
  const signal=AbortSignal.timeout(45000);
  if(!response.ok)throw new Error('Could not load the sky.');
  const bytes=await response.arrayBuffer();
  let worker;
  try{
    worker=new Worker(new URL('./drive-sky-worker.js',import.meta.url),{type:'module'});
    return await new Promise((resolve,reject)=>{
      worker.onmessage=event=>resolve(event.data);
      worker.onerror=reject;
      signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
      // Keep the compressed source for browsers that disallow module workers.
      worker.postMessage({bytes,profile});
    });
  }catch(error){
    if(signal.aborted)throw error;
    return decodeSky(bytes,profile);
  }finally{worker?.terminate();}
}

// Three's default background shades every pixel before drawing the world.
// Render its same HDR cube and far-plane shader last among opaque meshes.
// The depth buffer then rejects pixels behind the car, road and scenery.
function createRaceSky(renderer,hdr,intensity){
  const target=new THREE.WebGLCubeRenderTarget(hdr.image.height/2);
  try{target.fromEquirectangularTexture(renderer,hdr);}
  catch(error){target.dispose();throw error;}
  const {vertexShader,fragmentShader,uniforms}=THREE.ShaderLib.backgroundCube;
  const material=new THREE.ShaderMaterial({
    uniforms:THREE.UniformsUtils.clone(uniforms),vertexShader,fragmentShader,
    side:THREE.BackSide,depthTest:true,depthWrite:false,fog:false
  });
  material.envMap=material.uniforms.envMap.value=target.texture;
  material.uniforms.flipEnvMap.value=1;
  material.uniforms.backgroundIntensity.value=intensity;
  const mesh=new THREE.Mesh(new THREE.BoxGeometry(),material);
  mesh.name='Race sky';mesh.frustumCulled=false;mesh.renderOrder=1000;
  mesh.onBeforeRender=(_renderer,_scene,camera)=>mesh.matrixWorld.copyPosition(camera.matrixWorld);
  return {mesh,dispose(){mesh.removeFromParent();mesh.geometry.dispose();material.dispose();target.dispose();}};
}

export function createDriveEnvironment(renderer,scene,{sun,hemi,profile=DRIVE_LIGHTING,skyLast=false}){
  const fallback={sunColor:sun.color.clone(),sunIntensity:sun.intensity,hemiIntensity:hemi.intensity,exposure:renderer.toneMappingExposure};
  let pending=null,resources=null;
  function load(){
    if(!pending)pending=(async()=>{
      const {data,lighting,width,height,type}=await loadSky(profile);
      const hdr=new THREE.DataTexture(data,width,height,THREE.RGBAFormat,type);
      hdr.colorSpace=THREE.LinearSRGBColorSpace;hdr.mapping=THREE.EquirectangularReflectionMapping;
      hdr.minFilter=hdr.magFilter=THREE.LinearFilter;
      hdr.flipY=true;hdr.needsUpdate=true;
      const generator=new THREE.PMREMGenerator(renderer);
      try{
        // Prefilter once for rough surfaces; reuse on track switches.
        const lightingHDR=hdr.clone();
        lightingHDR.source=new THREE.Source({data:lighting,width,height});
        lightingHDR.needsUpdate=true;
        try{const reflection=generator.fromEquirectangular(lightingHDR);resources={hdr,reflection};return resources;}
        finally{lightingHDR.dispose();}
      }catch(error){hdr.dispose();throw error;}
      finally{generator.dispose();}
    })().catch(error=>{pending=null;throw error;});
    return pending;
  }
  function restore(){
    resources?.sky?.mesh.removeFromParent();
    delete scene.userData.raceSky;
    scene.environment=null;scene.backgroundIntensity=1;scene.backgroundBlurriness=0;
    sun.color.copy(fallback.sunColor);sun.intensity=fallback.sunIntensity;
    hemi.intensity=fallback.hemiIntensity;renderer.toneMappingExposure=fallback.exposure;
  }
  return {
    preload:load,
    // Keep the key light stable while the HDR downloads; only its sky fill
    // is added later, rather than flipping every hill's light/shadow side.
    get sunDirection(){return SKY_SUN_DIRECTION;},
    async setEnabled(enabled){
      // Caller sets the track's fallback background/fog before this operation.
      restore();if(!enabled)return;
      const {hdr,reflection}=await load();
      if(skyLast){
        resources.sky??=createRaceSky(renderer,hdr,profile.background);
        scene.background=null;
        scene.userData.raceSky=true;
        scene.add(resources.sky.mesh);
      }else{
        scene.background=hdr;scene.backgroundIntensity=profile.background;
      }
      scene.environment=reflection.texture;
      // The HDR supplies ambient light; retain only a small hemisphere fill.
      hemi.intensity=profile.hemisphere;sun.color.setHex(profile.sunColor);sun.intensity=profile.sun;
      renderer.toneMappingExposure=profile.exposure;
      if(scene.fog)scene.fog.color.setHex(0xb9cad2);
    },
    dispose(){restore();if(scene.background===resources?.hdr)scene.background=null;resources?.sky?.dispose();resources?.hdr.dispose();resources?.reflection.dispose();resources=null;pending=null;},
  };
}
