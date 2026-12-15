import * as THREE from '../vendor/three/three.module.js';
import {OrbitControls} from '../vendor/three/OrbitControls.js';
import {LayoutRuntime} from './layout-runtime.js';
import {DriveWorld} from './drive-world.js';
import {DriveCar} from './drive-car.js';
import {createCarVisual} from './car-visual.js';
import {DriveCamera} from './drive-camera.js';
import {DriveAudio} from './drive-audio.js';
import {configureDriveSurfaces} from './drive-surface.js';
import {createDriveBarriers} from './drive-barriers.js';
import {createDriveEnvironment,DRIVE_LIGHTING} from './drive-environment.js';
import {createDriveMarkers} from './drive-markers.js';
import {DriveTerrain} from './drive-terrain.js';
import {createGroundApron} from './drive-ground.js';
import {createTerrainSurface} from './terrain-surface.js';
import {DriveSpeed} from './drive-speed.js';
import {DriveEffects} from './drive-effects.js';
import {DriveFinish} from './drive-finish.js';
import {DriveContactShadows} from './drive-contact-shadows.js';
import {DriveMotion} from './drive-motion.js';
import {DriveClock,DrivePresentation} from './drive-presentation.js';
import {PHYSICS_VERSION} from './drive-tuning.js';
import {DriveRace,PRACTICE,formatTime,findDriveSpawn} from './drive-race.js';
import {createHexTrackCard,arrangeHexTrackCards} from './hex-track-card.js';
import {createTrackPreview,previewFrameHeight} from './track-preview.js';
import {bindTrackCardInput} from './track-card-input.js';
import {createDriveProfiler} from './drive-profiler.js';
import {withPreviewLighting} from './preview-lighting.js';
import {createDriveScenery} from './drive-scenery.js';
import {createAccounts} from './accounts.js';

const $=id=>document.getElementById(id),canvas=$('game');
const accounts=createAccounts();
createHexTrackCard(document.querySelector('.track-card'));
arrangeHexTrackCards($('tracks'));
const renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:true});renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=DRIVE_LIGHTING.exposure;
const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(55,1,.15,10000),previewCamera=new THREE.OrthographicCamera(-1,1,1,-1,.1,10000),controls=new OrbitControls(previewCamera,canvas);controls.maxPolarAngle=1.35;controls.minPolarAngle=1.05;controls.enableDamping=true;controls.enablePan=false;controls.enableZoom=false;controls.rotateSpeed=.65;
const chaseRig=new DriveCamera(camera);
const driveAudio=new DriveAudio();
const motionView=new DriveMotion(renderer);
const concreteBarriers=createDriveBarriers(renderer);
const realisticMarkers=createDriveMarkers(renderer);
const terrainSurface=createTerrainSurface(renderer);
const scenery=createDriveScenery(renderer);
const profiler=createDriveProfiler(renderer);
const hemi=new THREE.HemisphereLight(0xe3f4ff,0x53654f,DRIVE_LIGHTING.fallbackHemisphere);scene.add(hemi);
const sun=new THREE.DirectionalLight(DRIVE_LIGHTING.sunColor,DRIVE_LIGHTING.sun);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);sun.shadow.normalBias=.04;sun.shadow.bias=-.0002;scene.add(sun,sun.target);
const skyEnvironment=createDriveEnvironment(renderer,scene,{sun,hemi});
const groundBaseMaterial=new THREE.MeshStandardMaterial({color:0x617b65,roughness:1});
const ground=new THREE.Mesh(createGroundApron(),groundBaseMaterial);ground.position.y=-8;ground.receiveShadow=true;scene.add(ground);
const visual=createCarVisual({onError:()=>notice('Car model could not load. Using the fallback car.',6)});visual.group.visible=false;scene.add(visual.group);
const speedDisplay=new DriveSpeed(),effects=new DriveEffects({exhaustOffset:visual.exhaustOffset});scene.add(effects.group);
const contactShadows=new DriveContactShadows();scene.add(contactShadows.group);
let runtime,roadSurfaces,loaded,world,car,race,manifest=[],current='jumper-airlines.json',loading=false,phase='menu',beforePause='racing',presentation,last=performance.now(),best=Infinity,overviewCenter=new THREE.Vector3(),overviewDistance=500,toastUntil=0,lastHud=0,idleTime=0,record=null,splitDelta=null;
const keys=new Set(),dt=1/120,clock=new DriveClock(),finishRunout=new DriveFinish();
const steeringSensitivity=1.6;
profiler?.setJumpTest(()=>{
 if(!car||loading)return;
 restart();car.reset({position:new THREE.Vector3(92,125.77,-100),quaternion:new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),Math.PI/2)});
 for(let i=0;i<180;i++)car.step(dt,{});
 diagnosticRun=true;car.vel.set(160/3.6,0,0);presentation.reset(car);setPhase('racing');clock.reset();chaseCamera(1,true);canvas.focus();
});
let diagnosticRun=false;
profiler?.setWallTest(()=>{
 if(!car||loading)return;restart();diagnosticRun=true;
 const spawn=race.initialSpawn;
 car.reset({position:new THREE.Vector3(2,0,12).applyQuaternion(spawn.quaternion).add(spawn.position),quaternion:spawn.quaternion.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),Math.PI/6))});
 for(let i=0;i<180;i++)car.step(dt,{});
 car.vel.set(0,0,7).applyQuaternion(car.quat);presentation.reset(car);setPhase('racing');clock.reset();chaseCamera(1,true);canvas.focus();
});
profiler?.setFinishTest(()=>{
 if(!car||loading)return;restart();diagnosticRun=true;
 const gate=race.gates.find(g=>g.kind==='finish');if(!gate)return;
 car.reset({position:new THREE.Vector3(gate.center,.8,-7).applyQuaternion(gate.quaternion).add(gate.position),quaternion:gate.quaternion.clone()});
 for(let i=0;i<120;i++)car.step(dt,{});
 car.vel.set(0,0,25).applyQuaternion(gate.quaternion);race.passed=race.orders.length;race.elapsed=47.12;
 presentation.reset(car);setPhase('racing');clock.reset();chaseCamera(1,true);canvas.focus();
});
let finishResult=null,previewDirty=true,frameDirty=true,trackPreview,previewReady=false,startRequested=false;
const lastPreviewPosition=new THREE.Vector3(),lastPreviewTarget=new THREE.Vector3(),lastPreviewRotation=new THREE.Quaternion();
// This OrbitControls version emits an orthographic zoom change on every update,
// even with zoom disabled. Redraw the map only when its actual view changes.
controls.addEventListener('change',()=>{
 if(lastPreviewPosition.distanceToSquared(previewCamera.position)>1e-8||lastPreviewTarget.distanceToSquared(controls.target)>1e-8||8*(1-lastPreviewRotation.dot(previewCamera.quaternion))>1e-10){
  previewDirty=true;lastPreviewPosition.copy(previewCamera.position);lastPreviewTarget.copy(controls.target);lastPreviewRotation.copy(previewCamera.quaternion);
 }
});
function notice(text,seconds=2,kind='info'){$('toast').textContent=text;$('toast').dataset.kind=kind;$('toast').hidden=false;toastUntil=performance.now()+seconds*1000;}
function error(e){$('error').textContent=e.message||String(e);$('error').hidden=false;console.error(e);}
function readBest(){return accounts.records.read(PHYSICS_VERSION,current);}
function updateMenuBest(){const hasBest=Number.isFinite(best);$('best-menu-time').textContent=hasBest?formatTime(best):'No record';$('start').setAttribute('aria-label','Drive '+(loaded?.document.name||'track')+'. '+(hasBest?'Best '+formatTime(best):'No record'));}
function setPhase(value){
 const keepInput=phase==='ready'&&value==='racing';profiler?.reset();phase=value;document.body.dataset.phase=value;
 accounts.setPhase(value);
 driveAudio.setActive(['ready','racing'].includes(value));
 if(!keepInput)keys.clear();
 controls.enabled=value==='menu';$('menu').hidden=value!=='menu';$('hud').hidden=value==='menu'||value==='paused'&&beforePause==='menu';
 const inMenu=value==='menu'||value==='paused'&&beforePause==='menu';
 visual.group.visible=!inMenu;
 if(inMenu)contactShadows.group.visible=false;
 if(!inMenu){if(canvas.parentElement!==document.body)document.body.prepend(canvas);}
 else if(canvas.parentElement!==$('track-preview'))$('track-preview').prepend(canvas);
 canvas.setAttribute('aria-label',inMenu?'3D track preview':'Racing viewport');
 $('dialog').hidden=value!=='paused';
 effects.group.visible=!inMenu;
 const atFinish=value==='finishing'||value==='finished';
 $('race-pause').disabled=atFinish;
 $('race-pause').setAttribute('aria-label',atFinish?'Race results':'Pause race');
 $('finish-actions').hidden=!atFinish;
 $('ready-hint').hidden=value!=='ready';$('reset-hint').hidden=true;$('reset').parentElement.hidden=false;document.body.dataset.moving='false';resize();
}
function resize(){
 previewDirty=frameDirty=true;
 const width=canvas.clientWidth,height=canvas.clientHeight;
 if(!width||!height)return;
 // Keep a large Retina window from multiplying every shading pass by 2.25.
 // The HTML timer and controls keep their native display resolution.
 renderer.setPixelRatio(Math.min(devicePixelRatio,1.5,Math.sqrt(2073600/(width*height))));
 renderer.setSize(width,height,false);effects.resize(height*renderer.getPixelRatio());camera.clearViewOffset();camera.aspect=width/height;camera.updateProjectionMatrix();
}
addEventListener('resize',()=>{resize();if(phase==='menu')fitOverview();});resize();
function fitOverview(){
 if(!loaded)return;const box=trackPreview.bounds;box.getCenter(overviewCenter);
 resize();previewCamera.up.set(0,1,0);
 // Show the longer map axis across the central viewport, not up its short side.
 const size=box.getSize(new THREE.Vector3());
 const direction=(size.z>=size.x?new THREE.Vector3(-1.3,.62,.06):new THREE.Vector3(.06,.62,-1.3)).normalize();
 // One fixed orbit radius fits every allowed angle. Rotating must never feel
 // like zooming; the user cannot dolly or pan the map.
 let halfHeight=30;const orbit=new THREE.Vector3(),aspect=canvas.clientWidth/canvas.clientHeight;
 for(let yaw=0;yaw<Math.PI*2;yaw+=Math.PI/16)for(const polar of [controls.minPolarAngle,1.2,controls.maxPolarAngle]){
  orbit.setFromSphericalCoords(1,polar,yaw);previewCamera.position.copy(overviewCenter).add(orbit);previewCamera.lookAt(overviewCenter);
  halfHeight=Math.max(halfHeight,previewFrameHeight(trackPreview.points,overviewCenter,previewCamera,aspect));
 }
 halfHeight*=1.035;previewCamera.top=halfHeight;previewCamera.bottom=-halfHeight;previewCamera.left=-halfHeight*aspect;previewCamera.right=halfHeight*aspect;previewCamera.updateProjectionMatrix();
 overviewDistance=Math.max(1000,size.length()*2);controls.minDistance=controls.maxDistance=overviewDistance;
 controls.target.copy(overviewCenter);previewCamera.position.copy(overviewCenter).addScaledVector(direction,overviewDistance);controls.update();
}
// The live circuit uses a calm studio backdrop in the menu. Restore every scene
// property immediately so the driving sky, lighting and materials stay intact.
function renderPreview(){
 if(!previewReady||!trackPreview||!previewDirty)return;previewDirty=false;
 withPreviewLighting(renderer,scene,{sun,hemi,ground},()=>{
  scenery.update?.(previewCamera);
  try{trackPreview.begin();renderer.render(scene,previewCamera);}
  finally{trackPreview.end();}
 });
}
function lighting(target,radius){
 // Quantize in the light's image plane to whole shadow texels, avoiding shimmer
 // as the camera/car move. Depth and light direction remain continuous.
 const offset=skyEnvironment.sunDirection.clone().multiplyScalar(radius*1.9),right=new THREE.Vector3().crossVectors(new THREE.Vector3(0,1,0),offset).normalize(),up=new THREE.Vector3().crossVectors(offset,right).normalize();
 const stable=target.clone(),texel=radius*2/sun.shadow.mapSize.x;
 sun.shadow.normalBias=THREE.MathUtils.clamp(texel*2,.06,.65);
 for(const axis of [right,up]){const position=target.dot(axis);stable.addScaledVector(axis,Math.round(position/texel)*texel-position);}
 sun.position.copy(stable).add(offset);sun.target.position.copy(stable);Object.assign(sun.shadow.camera,{left:-radius,right:radius,top:radius,bottom:-radius,near:1,far:radius*5});sun.shadow.camera.updateProjectionMatrix();
}
async function choose(file,document=null){
 if(loading)return;loading=true;previewReady=false;$('start').setAttribute('aria-busy','true');$('best-menu-time').textContent='Loading…';$('error').hidden=true;
 try{
  await new Promise(requestAnimationFrame);
  const data=document||(file==='practice'?PRACTICE:await fetch(new URL('../tracks/'+file,import.meta.url)).then(r=>{if(!r.ok)throw new Error('Could not load this track.');return r.json();}));
  const detailedRoad=file==='jumper-airlines.json'||data.source?.url==='https://polytrackcodes.com/tracks/jumper-airlines';
  // Fetch independent assets together. The preview appears first; prepare the
  // driving materials and sky before starting the race clock.
  const assets=Promise.allSettled([roadSurfaces.setAsphalt(detailedRoad),detailedRoad?concreteBarriers.preload():null,detailedRoad?realisticMarkers.preload():null,detailedRoad?scenery.preload():null]);
  if(detailedRoad)terrainSurface.preload().then(()=>{previewDirty=frameDirty=true;}).catch(e=>{console.warn(e);notice('Ground texture unavailable. Using the basic surface.',5);});
  const nextRace=new DriveRace(data),next=runtime.instantiate(data);let nextWorld;
  // Frame the circuit, rather than the much wider surrounding terrain.
  next.overviewBounds=new THREE.Box3().setFromObject(next.object);
  try{if(detailedRoad){const terrain=new DriveTerrain(next.object,next.document);terrainSurface.apply(terrain.material);profiler?.setTerrain(terrain.material);}}catch(e){runtime.release(next.object);throw e;}
  trackPreview?.dispose();if(loaded)runtime.release(loaded.object);world?.dispose();car=null;
  loaded=next;ground.geometry.dispose();ground.geometry=createGroundApron(next.object.userData.terrain);ground.material=detailedRoad?next.object.userData.terrain.material:groundBaseMaterial;trackPreview=createTrackPreview(loaded);scene.add(loaded.object);current=file;
  $('track-title').textContent=data.name;record=readBest();best=record?.time??Infinity;updateMenuBest();
  accounts.setTrack(current,data.name,best,mine=>{
   const faster=accounts.records.restore(PHYSICS_VERSION,current,best,mine);
   if(!faster)return;
   record=faster;best=record.time;accounts.setLocalBest(best);
   updateMenuBest();$('best').textContent=formatTime(best);
  });
  fitOverview();lighting(overviewCenter,Math.max(100,next.overviewBounds.getSize(new THREE.Vector3()).length()*.6));previewReady=true;
  renderPreview();console.info('TerraRush map visible in '+Math.round(performance.now())+' ms');
  const [asphalt,barriers,markers,landscape]=await assets;
  if(asphalt.status==='rejected'){console.warn(asphalt.reason);notice('Road texture unavailable. Using the basic surface.',5);}
  if(detailedRoad&&barriers.status==='fulfilled')try{await concreteBarriers.attach(next.object);}
  catch(e){console.warn(e);notice('Concrete texture unavailable. Using the basic barriers.',5);}
  if(detailedRoad&&markers.status==='fulfilled')try{await realisticMarkers.attach(next.object,next.document);}
  catch(e){console.warn(e);notice('Marker materials unavailable. Using basic markers.',5);}
  if(detailedRoad&&landscape.status==='fulfilled')try{await scenery.attach(next.object,next.document);}
  catch(e){console.warn(e);notice('Trees and rocks could not load.',5);}
  for(const result of [barriers,markers,landscape])if(result.status==='rejected')console.warn(result.reason);
  nextWorld=new DriveWorld(next.object);
  world=nextWorld;race=nextRace;race.setSpawn(findDriveSpawn(race,world));car=new DriveCar(world);car.steeringSensitivity=steeringSensitivity;car.reset(race.respawn);presentation=new DrivePresentation(car);clock.reset();visual.update(car);splitDelta=null;
  const palette=data.env==='winter'?[0xc1d8e4,0xc9d7df]:data.env==='desert'?[0xd5be91,0xb5a071]:[0x90bcc7,0x63846c];scene.background=new THREE.Color(palette[0]);scene.fog=new THREE.Fog(palette[0],2500,7000);if(!detailedRoad)ground.material.color.setHex(palette[1]);ground.position.y=world.groundHeight??Math.min(-8,world.box.min.y-18);
  // Prepare every LOD's driving shader before accepting the first throttle
  // press. Otherwise the first bend can synchronously compile new materials
  // and stall an already-running race clock for over a second.
  await Promise.all([visual.ready,(async()=>{
   try{await skyEnvironment.setEnabled(detailedRoad);previewDirty=frameDirty=true;}
   catch(e){console.warn(e);notice('Sky unavailable. Using the basic lighting.',5);}
  })()]);
  await renderer.compileAsync(scene,camera);
  updateMenuBest();$('track-title').textContent=data.name;$('best').textContent=formatTime(best);
  const source=data.source?.url;const safeSource=typeof source==='string'&&/^https?:\/\//.test(source);$('source').hidden=!safeSource;if(safeSource)$('source').href=source;
  const url=new URL(location.href);url.searchParams.set('track',file);history.replaceState(null,'',url);setPhase('menu');fitOverview();lighting(overviewCenter,Math.max(100,world.box.getSize(new THREE.Vector3()).length()*.6));updateHud();
 }catch(e){error(e);if(car)updateMenuBest();else $('best-menu-time').textContent='Load failed';}finally{
  loading=false;$('start').setAttribute('aria-busy','false');$('start').disabled=!car;
  if(startRequested&&car){startRequested=false;restart();}
 }
}
function requestStart(){
 if(phase!=='menu')return;
 driveAudio.unlock();
 if(loading||!car){startRequested=true;return;}
 restart();
}
function restart(){
 if(!car||loading)return;diagnosticRun=false;finishRunout.reset();effects.reset();speedDisplay.reset();race.restart();car.reset(race.respawn);splitDelta=null;idleTime=0;clock.reset();
 accounts.prepareRun();
 driveAudio.unlock();
 // Settle the suspension before the first key press, while the race clock is 0.
 for(let i=0;i<180;i++)car.step(dt,{});
 presentation.reset(car);setPhase('ready');$('toast').hidden=true;chaseCamera(1,true);
 visual.update(car);lighting(car.pos,45);scenery.update?.(camera,0);
 // Allocate and compile the high-speed render path before starting the clock.
 motionView.render(scene,camera,presentation.pose,visual.group,true,true);
 updateHud();canvas.focus();
}
function reset(){
 if(!car||!['racing','ready'].includes(phase))return;
 if(race.passed===0){restart();return;}
 // The retry starts a fresh set of effects, otherwise marks from the failed
 // attempt remain ahead of the checkpoint for their full 24-second lifetime.
 car.reset(race.respawn);effects.reset();speedDisplay.reset();presentation.reset(car);clock.reset();race.resets++;idleTime=0;chaseCamera(1,true);notice('Respawned at checkpoint '+race.passed+' / '+race.orders.length+' · Timer continues');
}
function pause(settings=false){
 if(!['racing','ready','menu'].includes(phase)||phase==='menu'&&!settings)return;
 beforePause=phase;setPhase('paused');$('toast').hidden=true;
 $('dialog-title').textContent=settings?'Driving settings':'Paused';
 $('result-time').hidden=true;$('dialog-body').hidden=true;$('dialog-body').textContent='';$('resume').hidden=false;
 $('resume').textContent=beforePause==='menu'?'Back':'Resume';$('dialog-restart').hidden=beforePause==='menu';$('dialog-menu').hidden=beforePause==='menu';
}
function resume(){if(phase!=='paused')return;driveAudio.unlock();if(beforePause==='menu')menu();else setPhase(beforePause);clock.reset();canvas.focus();}
function menu(){if(!car)return;setPhase('menu');camera.up.set(0,1,0);fitOverview();lighting(overviewCenter,Math.max(100,world.box.getSize(new THREE.Vector3()).length()*.6));updateMenuBest();}
function finish(){
 const isRecord=race.elapsed<best;let saved=true;splitDelta=Number.isFinite(best)?race.elapsed-best:null;
 if(isRecord&&!diagnosticRun){best=race.elapsed;record={time:best,splits:[...race.splits],resets:race.resets,date:new Date().toISOString(),physics:PHYSICS_VERSION};try{accounts.records.save(PHYSICS_VERSION,current,record);}catch{saved=false;}}
 accounts.setLocalBest(best);accounts.finish({elapsed:race.elapsed,resets:race.resets,diagnostic:diagnosticRun});
 finishResult={isRecord,saved};finishRunout.begin(car);setPhase('finishing');$('toast').hidden=true;$('best').textContent=formatTime(best);updateHud();
}
function showResults(){
 setPhase('finished');updateHud();
 if(!finishResult.saved)notice('Your browser could not save this time.',5);
}
function input(){return{throttle:keys.has('KeyW')||keys.has('ArrowUp')?1:0,brake:keys.has('KeyS')||keys.has('ArrowDown')?1:0,steer:Number(keys.has('KeyD')||keys.has('ArrowRight'))-Number(keys.has('KeyA')||keys.has('ArrowLeft'))};}
function updateHud(){
 if(!race)return;$('time').textContent=formatTime(race.elapsed);$('speed').textContent=String(Math.round(speedDisplay.value));$('checkpoint').textContent=race.passed+' / '+race.orders.length;
 $('speed-ticks').style.setProperty('--speed-fill',Math.min(speedDisplay.value/300,1)*100+'%');
 const splitMs=splitDelta===null?null:Math.round(splitDelta*1000);
 $('difference').textContent=splitMs===null?'—':(splitMs<0?'−':'+')+(Math.abs(splitMs)/1000).toFixed(3);
 $('difference').dataset.sign=splitMs===null||splitMs===0?'':splitMs<0?'ahead':'behind';
 document.body.dataset.moving=String(phase==='racing'&&car.kmh>15);
 $('reset-hint').hidden=phase!=='racing'||!(idleTime>2||car.airTime>1.5);
}
function chaseCamera(delta,snap=false){
 if(car)chaseRig.update(snap?car:presentation.pose,world,delta,snap);
}
bindTrackCardInput(document.querySelector('.track-card'),requestStart);
$('restart').onclick=restart;$('reset').onclick=reset;$('race-pause').onclick=()=>pause();$('resume').onclick=resume;$('dialog-menu').onclick=menu;$('dialog-restart').onclick=restart;
$('finish-home').onclick=menu;$('finish-again').onclick=restart;
addEventListener('keydown',event=>{
 if(accounts.isOpen())return;
 if(phase==='finished'&&event.code==='Escape'){event.preventDefault();menu();return;}
 if(phase==='paused'&&event.code==='Escape'){event.preventDefault();if(!event.repeat)resume();return;}
 if(event.target.matches('input,select,textarea')||event.metaKey||event.ctrlKey||event.altKey)return;
 if(event.target.closest('button,a,summary')&&['Enter','Space'].includes(event.code))return;
 const driving=['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'];
 const actions=['Space','KeyP','KeyR','KeyT','Enter','Backspace','Escape'];
 if([...driving,...actions].includes(event.code))event.preventDefault();
 if(['Escape','KeyP','Space'].includes(event.code)){if(event.repeat)return;if(phase==='paused')resume();else pause();return;}
 if(['KeyT','Backspace'].includes(event.code)&&!event.repeat){restart();return;}
 if(['KeyR','Enter'].includes(event.code)&&!event.repeat){if(phase==='menu')requestStart();else if(phase==='finished')restart();else reset();return;}
 if(phase==='ready'&&driving.includes(event.code)){setPhase('racing');clock.reset();}
 if(['racing','ready'].includes(phase))keys.add(event.code);
});addEventListener('keyup',event=>keys.delete(event.code));
addEventListener('blur',()=>{keys.clear();pause();});document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();});

function frame(now){
 const still=phase==='paused'||phase==='finished';
 if(document.hidden||still&&!frameDirty){last=now;requestAnimationFrame(frame);return;}
 frameDirty=false;
 profiler?.begin(now);
 const delta=Math.max(0,(now-last)/1000);last=now;
 if(car&&still)visual.update(presentation.pose,{brake:0});
 if(car&&phase!=='menu'&&!still){
  if(phase==='racing'){
   const controlsInput=input();
   clock.advance(delta,()=>{
    presentation.capture(car);
    const before=car.pos.clone();car.step(dt,controlsInput);effects.step(dt,car);const event=race.step(dt,before,car.pos,car.quat);
    if(!diagnosticRun)accounts.driveStep(before.distanceTo(car.pos),race.elapsed);
    if(event==='checkpoint'){
     accounts.checkpoint(race.passed,race.elapsed);
     const previousSplit=record?.splits?.[race.passed-1];splitDelta=Number.isFinite(previousSplit)?race.elapsed-previousSplit:null;
     // Crossing a gate only updates the counter and split; keep the road clear.
     updateHud();
    }
    if(event==='finish')finish();
    if(!Number.isFinite(car.pos.lengthSq())||car.pos.y<world.box.min.y-35||car.airTime>9){reset();}
    idleTime=car.kmh<5?idleTime+dt:0;return phase==='racing';
   });
  }
  else if(phase==='finishing'){
   clock.advance(delta,()=>{
    presentation.capture(car);const state=finishRunout.step(dt,car);effects.step(dt,car,false);
    if(state==='results')showResults();return phase!=='finished';
   });
  }
  const pose=presentation.sample(car,['racing','finishing'].includes(phase)?clock.accumulator/dt:1);
  // Use the live brake control, not filtered physics state, so release/pause
  // switches the lamp off immediately.
  visual.update(pose,{brake:phase==='racing'?input().brake:0});
  contactShadows.update(pose,world,phase!=='menu');
  driveAudio.update(car);
  if(['racing','ready'].includes(phase)){chaseCamera(delta);lighting(pose.pos,45);}
  if(['racing','ready'].includes(phase))speedDisplay.update(car,delta);
  if(now-lastHud>75){updateHud();lastHud=now;}
 }
 if(!$('toast').hidden&&now>toastUntil)$('toast').hidden=true;
 // Compile/allocate the driving pass while the timer is still stopped at Start.
 profiler?.updated();
 if(phase==='menu'){if(previewReady)controls.update();renderPreview();}else if(!(phase==='paused'&&beforePause==='menu')){
  scenery.update?.(camera,delta);
  motionView.render(scene,camera,presentation?.pose,visual.group,['ready','racing'].includes(phase)&&(!profiler||profiler.flags.motion));
 }
 profiler?.end(phase+(car?.airTime>.1?' / airborne':''));requestAnimationFrame(frame);
}requestAnimationFrame(frame);

try{
 const [types,maps]=await Promise.all([fetch('./src/layout-types.json').then(r=>r.json()),fetch('./tracks/layout-manifest.json').then(r=>r.json())]);runtime=new LayoutRuntime(types);roadSurfaces=configureDriveSurfaces(runtime.models,renderer);manifest=maps.filter(item=>item.file!=='parts-catalog.json');
 let pending=null;try{pending=sessionStorage.getItem('terrarush.playtest-layout');sessionStorage.removeItem('terrarush.playtest-layout');}catch{}
 const requested=new URLSearchParams(location.search).get('track');if(pending)await choose('editor-preview',JSON.parse(pending));else await choose(manifest.some(m=>m.file===requested)?requested:manifest.some(m=>m.file===current)?current:manifest[0]?.file||'practice');
 document.body.dataset.ready='true';console.info('TerraRush ready in '+Math.round(performance.now())+' ms');
}catch(e){error(e);$('best-menu-time').textContent='Load failed';}
