import * as THREE from '../vendor/three/three.module.js';
import {OrbitControls} from '../vendor/three/OrbitControls.js';
import {LayoutRuntime} from './layout-runtime.js';
import {DriveTerrain} from './drive-terrain.js';
import {configureDriveSurfaces} from './drive-surface.js';
import {createDriveBarriers} from './drive-barriers.js';
import {createDriveMarkers} from './drive-markers.js';
import {createTerrainSurface} from './terrain-surface.js';
import {createTrackPreview,previewFrameHeight} from './track-preview.js';
import {createDriveEnvironment,DRIVE_LIGHTING} from './drive-environment.js';
import {createDriveScenery} from './drive-scenery.js';

const status=document.getElementById('status'),canvas=document.querySelector('canvas');
try{
  const renderer=new THREE.WebGLRenderer({canvas,antialias:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));
  renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=DRIVE_LIGHTING.exposure;
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  const scene=new THREE.Scene();scene.background=new THREE.Color(0x1b1c20);
  const camera=new THREE.OrthographicCamera(-1,1,1,-1,.1,10000);
  const controls=new OrbitControls(camera,canvas);controls.minPolarAngle=.02;controls.maxPolarAngle=Math.PI*.49;
  controls.minZoom=.6;controls.maxZoom=12;controls.rotateSpeed=.6;controls.zoomSpeed=.7;
  const sun=new THREE.DirectionalLight(DRIVE_LIGHTING.sunColor,DRIVE_LIGHTING.sun),hemi=new THREE.HemisphereLight(0xe3f4ff,0x53654f,DRIVE_LIGHTING.fallbackHemisphere);
  sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);sun.shadow.bias=-.0002;sun.shadow.normalBias=.15;scene.add(sun,sun.target,hemi);
  const environment=createDriveEnvironment(renderer,scene,{sun,hemi});
  const [types,data]=await Promise.all([
    fetch('./src/layout-types.json').then(r=>r.json()),fetch('./tracks/jumper-airlines.json').then(r=>r.json()),
  ]);
  const runtime=new LayoutRuntime(types),roads=configureDriveSurfaces(runtime.models,renderer);
  const barriers=createDriveBarriers(renderer),markers=createDriveMarkers(renderer),surface=createTerrainSurface(renderer);
  const scenery=createDriveScenery(renderer);
  const assets=Promise.allSettled([roads.setAsphalt(true),barriers.preload(),markers.preload(),surface.preload(),scenery.preload()]);
  const loaded=runtime.instantiate(data);loaded.overviewBounds=new THREE.Box3().setFromObject(loaded.object);
  const terrain=new DriveTerrain(loaded.object,loaded.document);surface.apply(terrain.material);
  const preview=createTrackPreview(loaded);scene.add(loaded.object);
  const center=preview.bounds.getCenter(new THREE.Vector3());
  let frameHeight=1,ready=false;
  function draw(){
    renderer.setSize(canvas.clientWidth,canvas.clientHeight,false);
    const aspect=canvas.clientWidth/canvas.clientHeight;
    camera.top=frameHeight;camera.bottom=-frameHeight;camera.left=-frameHeight*aspect;camera.right=frameHeight*aspect;camera.updateProjectionMatrix();
    const radius=Math.max(45,frameHeight/camera.zoom*Math.max(1,aspect)*1.5);
    sun.target.position.copy(controls.target);sun.position.copy(controls.target).addScaledVector(environment.sunDirection,radius*2);
    sun.shadow.normalBias=THREE.MathUtils.clamp(radius*2/sun.shadow.mapSize.x*2,.06,.65);
    Object.assign(sun.shadow.camera,{left:-radius,right:radius,top:radius,bottom:-radius,near:1,far:radius*4});sun.shadow.camera.updateProjectionMatrix();
    if(ready){scenery.update?.(camera);preview.begin();try{renderer.render(scene,camera);}finally{preview.end();}}
  }
  function view(top=false){
    const size=preview.bounds.getSize(new THREE.Vector3());
    const direction=top?new THREE.Vector3(.001,1,.001):(size.z>=size.x?new THREE.Vector3(-1.3,1.1,.1):new THREE.Vector3(.1,1.1,-1.3));
    controls.target.copy(center);camera.position.copy(center).addScaledVector(direction.normalize(),Math.max(1000,size.length()*2));camera.lookAt(center);camera.zoom=1;
    frameHeight=previewFrameHeight(preview.points,center,camera,canvas.clientWidth/canvas.clientHeight)*1.16;
    controls.update();draw();
  }
  // Shareable inspection views use the same live geometry/material as driving.
  const inspectionViews={
    'fork':{target:[180,145,0],direction:[-1,1.5,0],height:30},
    'checkpoint-hop':{target:[-110,135,-75],direction:[-.2,1,1],height:55},
    'checkpoint-hop-close':{target:[-140,129,-80],direction:[-1,.8,.3],height:32},
    'short-jump':{target:[-50,133,-140],direction:[.25,1,1],height:40},
    'bridge-landing':{target:[180,140,-107],direction:[1,1,1.25],height:49},
    'bridge-rail':{target:[180,150,-114],direction:[1,.8,1.25],height:11},
    'loop':{target:[180,145,135],direction:[1,1.5,1],height:79},
    'ground':{target:[65,145,-80],direction:[1,.8,1],height:18},
    'woodland':{target:[9,129,-16],direction:[.1,.48,1],height:27},
    'scenery-start':{target:[-12,135,-27],direction:[-1,.65,1],height:45},
    'scenery-tree':{target:[-30,139,12],direction:[1,.4,1],height:6},
    'scenery-straight':{target:[180,154,-207],direction:[.6,.55,1],height:48},
    'scenery-loop':{target:[235,157,137],direction:[1,.8,1],height:60},
  };
  function inspect(name){
    const shot=inspectionViews[name];if(!shot)return;
    controls.target.fromArray(shot.target);camera.position.copy(controls.target).addScaledVector(new THREE.Vector3(...shot.direction).normalize(),1000);
    camera.lookAt(controls.target);camera.zoom=1;frameHeight=shot.height;controls.update();draw();
  }
  ready=true;view();inspect(new URLSearchParams(location.search).get('view'));controls.addEventListener('change',draw);addEventListener('resize',draw);
  document.getElementById('overview').onclick=()=>view();document.getElementById('top-view').onclick=()=>view(true);
  const results=await assets;
  if(results[1].status==='fulfilled')await barriers.attach(loaded.object);
  if(results[2].status==='fulfilled')await markers.attach(loaded.object,loaded.document);
  if(results[4].status==='fulfilled')await scenery.attach(loaded.object,loaded.document);
  draw();status.textContent=results.some(r=>r.status==='rejected')?'Some surface details could not load.':'';
  for(const result of results)if(result.status==='rejected')console.warn(result.reason);
  // Use the game's environment for the same material response, with a simple
  // dark backdrop so the terrain silhouette stays easy to inspect.
  environment.setEnabled(true).then(()=>{scene.background=new THREE.Color(0x1b1c20);draw();}).catch(error=>console.warn(error));
}catch(error){status.textContent=error.message;console.error(error);}
