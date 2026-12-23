import * as THREE from '../vendor/three/three.module.js';
import {renderer,menuView} from './menu-view.js';
import {drivingKeys} from './track-card-input.js';
import {LayoutRuntime} from './layout-runtime.js';
import {DriveWorld} from './drive-world.js';
import {createRaceCar} from './drive-car.js';
import {createCarVisual} from './car-visual.js';
import {DriveCamera} from './drive-camera.js';
import {DriveAudio} from './drive-audio.js';
import {readMix,MIX_KEY} from './drive-mix.js';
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
import {DriveMotion,racePixelRatio} from './drive-motion.js';
import {DriveClock,DrivePresentation} from './drive-presentation.js';
import {PHYSICS_VERSION} from './drive-tuning.js';
import {DriveRace,PRACTICE,formatTime,findDriveSpawn} from './drive-race.js';
import {createDriveProfiler} from './drive-profiler.js';
import {preloadDrive} from './drive-preload.js';
import {editorLayout} from './menu-model.js';
import {restoreDriveCache} from './drive-cache.js';
import {prepareRaceScene,prepareTextures,prepareDesertGrid,warmDesertPass,prepareDesertGeometry,showCourseRetry} from './drive-start.js';
import {createAccounts} from './accounts.js';

const $=id=>document.getElementById(id),canvas=$('game');
const accounts=createAccounts();
renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=DRIVE_LIGHTING.exposure;
const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(55,1,.15,10000);
const chaseRig=new DriveCamera(camera);
const driveAudio=new DriveAudio(readMix());
// Opening the system output device can block for several frames. Prepare
// it silently in the lobby, keeping playback tied to the start gesture.
const prepareAudio=()=>{if(!document.hidden&&phase==='menu')driveAudio.prepare();};
if(window.requestIdleCallback)window.requestIdleCallback(prepareAudio);
else requestAnimationFrame(()=>setTimeout(prepareAudio,0));
addEventListener('storage',event=>{
 if(event.key===MIX_KEY||event.key===null)driveAudio.setMix(readMix());
});
const concreteBarriers=createDriveBarriers(renderer);
const realisticMarkers=createDriveMarkers(renderer);
const terrainSurface=createTerrainSurface(renderer);
let scenery;
const profiler=createDriveProfiler(renderer);
// Keep the optional motion effect in the profiler. Normal races draw directly.
const motionView=new DriveMotion(renderer,!!profiler);
const hemi=new THREE.HemisphereLight(0xe3f4ff,0x53654f,DRIVE_LIGHTING.fallbackHemisphere);scene.add(hemi);
const sun=new THREE.DirectionalLight(DRIVE_LIGHTING.sunColor,DRIVE_LIGHTING.sun);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);sun.shadow.normalBias=.04;sun.shadow.bias=-.0002;scene.add(sun,sun.target);
const skyEnvironment=createDriveEnvironment(renderer,scene,{sun,hemi,skyLast:true});
function preloadTrack(desert){
 const assets=[skyEnvironment.preload(),realisticMarkers.preload(),concreteBarriers.preload()];
 if(desert)assets.push(terrainSurface.preload());
 // The required loads below report errors and retry a rejected preload.
 void Promise.allSettled(assets);
}
const groundBaseMaterial=new THREE.MeshStandardMaterial({color:0x617b65,roughness:1});
const ground=new THREE.Mesh(createGroundApron(),groundBaseMaterial);ground.position.y=-8;ground.receiveShadow=true;scene.add(ground);
const inputs=preloadDrive(location.href);
const visual=createCarVisual({preloaded:inputs.car,onError:()=>notice('Car model could not load. Using the fallback car.',6)});visual.group.visible=false;scene.add(visual.group);
accounts.bindCar(visual);
const speedDisplay=new DriveSpeed(),effects=new DriveEffects({exhaustOffset:visual.exhaustOffset});scene.add(effects.group);
const contactShadows=new DriveContactShadows();scene.add(contactShadows.group);
let runtime,roadSurfaces,loaded,world,car,race,current=inputs.file,loading=false,phase='menu',beforePause='racing',presentation,last=performance.now(),best=Infinity,overviewCenter=new THREE.Vector3(),toastUntil=0,lastHud=0,idleTime=0,record=null,splitDelta=null;
const keys=new Set(),dt=1/120,clock=new DriveClock(),finishRunout=new DriveFinish();
profiler?.setJumpTest(()=>{
 if(!car||loading||!loaded?.ready)return;
 restart();car.reset({position:new THREE.Vector3(92,125.77,-100),quaternion:new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),Math.PI/2)});
 for(let i=0;i<180;i++)car.step(dt,{});
 diagnosticRun=true;car.vel.set(160/3.6,0,0);presentation.reset(car);setPhase('racing');clock.reset();chaseCamera(1,true);canvas.focus();
});
let diagnosticRun=false;
profiler?.setWallTest(()=>{
 if(!car||loading||!loaded?.ready)return;restart();diagnosticRun=true;
 const spawn=race.initialSpawn;
 car.reset({position:new THREE.Vector3(2,0,12).applyQuaternion(spawn.quaternion).add(spawn.position),quaternion:spawn.quaternion.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),Math.PI/6))});
 for(let i=0;i<180;i++)car.step(dt,{});
 car.vel.set(0,0,7).applyQuaternion(car.quat);presentation.reset(car);setPhase('racing');clock.reset();chaseCamera(1,true);canvas.focus();
});
profiler?.setFinishTest(()=>{
 if(!car||loading||!loaded?.ready)return;restart();diagnosticRun=true;
 const gate=race.gates.find(g=>g.kind==='finish');if(!gate)return;
 car.reset({position:new THREE.Vector3(gate.center,.8,-7).applyQuaternion(gate.quaternion).add(gate.position),quaternion:gate.quaternion.clone()});
 for(let i=0;i<120;i++)car.step(dt,{});
 car.vel.set(0,0,25).applyQuaternion(gate.quaternion);race.passed=race.orders.length;race.elapsed=47.12;
 presentation.reset(car);setPhase('racing');clock.reset();chaseCamera(1,true);canvas.focus();
});
let finishResult=null,frameDirty=true,startRequested=null;
function startMark(label){
 if(profiler&&startRequested!==null)console.info('TerraRush start '+label+' '+Math.round(performance.now()-startRequested)+' ms');
}
function notice(text,seconds=2,kind='info'){$('toast').textContent=text;$('toast').dataset.kind=kind;$('toast').hidden=false;toastUntil=performance.now()+seconds*1000;}
function readBest(){return accounts.records.read(PHYSICS_VERSION,current);}
function updateMenuBest(){const hasBest=Number.isFinite(best);$('best-menu-time').textContent=hasBest?formatTime(best):'No record';$('start').setAttribute('aria-label','Drive '+$('track-title').textContent+'. '+(hasBest?'Best '+formatTime(best):'No record'));}
function syncDriveAudio(){
 driveAudio.setActive(!document.hidden&&['ready','racing','finishing'].includes(phase));
}
function setPhase(value){
 const wasMenu=phase==='menu'||phase==='paused'&&beforePause==='menu';
 const keepInput=phase==='ready'&&value==='racing';profiler?.reset();phase=value;document.body.dataset.phase=value;
 accounts.setPhase(value);
 syncDriveAudio();
 if(!keepInput)keys.clear();
 $('menu').hidden=value!=='menu';$('hud').hidden=value==='menu'||value==='paused'&&beforePause==='menu';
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
 $('ready-hint').hidden=value!=='ready';$('reset-hint').hidden=true;$('reset').parentElement.hidden=false;document.body.dataset.moving='false';
 // A phase change within the race must not clear the WebGL backing store.
 frameDirty=true;
 if(inMenu!==wasMenu||value==='menu')resize();
}
function resize(){
 frameDirty=true;
 if(phase==='menu'){menuView.draw();return;}
 const width=canvas.clientWidth,height=canvas.clientHeight;
 if(!width||!height)return;
 const ratio=racePixelRatio(width,height,devicePixelRatio);
 if(renderer.getPixelRatio()!==ratio||canvas.width!==Math.floor(width*ratio)||canvas.height!==Math.floor(height*ratio)){
  renderer.setDrawingBufferSize(width,height,ratio);
 }
 effects.resize(height*ratio);camera.clearViewOffset();camera.aspect=width/height;camera.updateProjectionMatrix();
}
addEventListener('resize',resize);
resize();
function lighting(target,radius){
 // Quantize in the light's image plane to whole shadow texels, avoiding shimmer
 // as the camera/car move. Depth and light direction remain continuous.
 const offset=skyEnvironment.sunDirection.clone().multiplyScalar(radius*1.9),right=new THREE.Vector3().crossVectors(new THREE.Vector3(0,1,0),offset).normalize(),up=new THREE.Vector3().crossVectors(offset,right).normalize();
 const stable=target.clone(),texel=radius*2/sun.shadow.mapSize.x;
 sun.shadow.normalBias=THREE.MathUtils.clamp(texel*2,.06,.65);
 for(const axis of [right,up]){const position=target.dot(axis);stable.addScaledVector(axis,Math.round(position/texel)*texel-position);}
 sun.position.copy(stable).add(offset);sun.target.position.copy(stable);Object.assign(sun.shadow.camera,{left:-radius,right:radius,top:radius,bottom:-radius,near:1,far:radius*5});sun.shadow.camera.updateProjectionMatrix();
}
// Use the same framebuffer and shaders as gameplay. Compile alone leaves
// buffers, shadows and textures uninitialized until the first real draw.
function warmGrid(){
 if(phase!=='menu'||document.hidden||!car)return;
 camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();
 chaseCamera(1,true);lighting(car.pos,45);scenery?.update?.(camera,0,sun);
 visual.group.visible=true;
 renderer.setScissor(0,0,1,1);renderer.setScissorTest(true);
 try{
  const draw=()=>motionView.render(scene,camera,presentation.pose,visual.group,profiler?.flags.motion,false);
  if(loaded.desert)warmDesertPass([loaded.object,effects.group,contactShadows.group],draw);
  else draw();
 }finally{
  renderer.setScissorTest(false);
  visual.group.visible=false;
  menuView.draw();
 }
}
async function loadDetail(next,detailed){
 next.desert=next.detailed=detailed;
 const jobs=[visual.ready];
 if(detailed)jobs.push(
  roadSurfaces.setAsphalt(true),next.object.userData.loadMarkerTextures(),
  terrainSurface.preload(),concreteBarriers.attach(next.object),skyEnvironment.setEnabled(true),
  prepareDesertGrid(world,race.initialSpawn,dt).then(restore=>{next.restoreGrid=restore;}),
  import('./drive-scenery.js').then(async({createDriveScenery})=>{
   scenery=createDriveScenery(renderer);
   await scenery.attach(next.object,next.document);
   next.object.traverse(mesh=>{
    if(!mesh.isMesh)return;
    if(mesh.material?.userData?.environmentBackdrop)mesh.renderOrder=2;
    else if(mesh.material?.userData?.desert)mesh.renderOrder=1;
   });
  })
 );
 await prepareRaceScene(next,jobs,async()=>{
  await new Promise(requestAnimationFrame);
  await motionView.compile(scene,camera,profiler?.flags.motion);
  await Promise.all([
   prepareTextures(renderer,scene,[...roadSurfaces.textures,...terrainSurface.textures,...(scenery?.textures??[])]),
   next.desert&&prepareDesertGeometry(renderer,next.object,()=>next===loaded)
  ]);
  if(next.restoreGrid){
   next.restoreGrid(car);presentation.reset(car);visual.update(car);
  }
  warmGrid();
 });
 next.ready=true;
}
async function choose(file,data,cache=null){
 if(loading)return;loading=true;$('start').setAttribute('aria-busy','true');$('best-menu-time').textContent='Loading…';$('error').hidden=true;
 try{
  current=file;
  $('track-title').textContent=data.name;record=readBest();best=record?.time??Infinity;updateMenuBest();
  accounts.setTrack(current,data.name,best,mine=>{
   const faster=accounts.records.restore(PHYSICS_VERSION,current,best,mine);
   if(!faster)return;
   record=faster;best=record.time;accounts.setLocalBest(best);
   updateMenuBest();$('best').textContent=formatTime(best);
  });
  const detailedRoad=file==='jumper-airlines.json'||data.source?.url==='https://polytrackcodes.com/tracks/jumper-airlines';
  if(detailedRoad)preloadTrack(true);
  const baked=cache?await restoreDriveCache(await cache,runtime,data).catch(()=>null):null;
  const nextRace=new DriveRace(data),next=runtime.instantiate(data);
  // Frame the circuit, rather than the much wider surrounding terrain.
  next.overviewBounds=new THREE.Box3().setFromObject(next.object);
  try{if(detailedRoad){const terrain=await DriveTerrain.prepare(next.object,next.document,baked);terrain.material.userData.desert=true;terrainSurface.apply(terrain.material);profiler?.setTerrain(terrain.material);}}catch(e){runtime.release(next.object);throw e;}
  if(loaded)runtime.release(loaded.object);world?.dispose();car=null;
  loaded=next;ground.geometry.dispose();ground.geometry=createGroundApron(next.object.userData.terrain);ground.renderOrder=detailedRoad?3:0;ground.material=detailedRoad?next.object.userData.terrain.material:groundBaseMaterial;scene.add(loaded.object);
  void menuView.fallback(next).catch(console.warn);
  next.overviewBounds.getCenter(overviewCenter);
  lighting(overviewCenter,Math.max(100,next.overviewBounds.getSize(new THREE.Vector3()).length()*.6));
  if(detailedRoad)await realisticMarkers.attach(next.object,next.document,{deferTextures:true});
  world=new DriveWorld(next.object);race=nextRace;race.setSpawn(findDriveSpawn(race,world));car=createRaceCar(world);car.reset(race.respawn);presentation=new DrivePresentation(car);clock.reset();visual.update(car);splitDelta=null;
  const palette=data.env==='winter'?[0xc1d8e4,0xc9d7df]:data.env==='desert'?[0xd5be91,0xb5a071]:[0x90bcc7,0x63846c];scene.background=new THREE.Color(palette[0]);scene.fog=new THREE.Fog(palette[0],2500,7000);if(!detailedRoad)ground.material.color.setHex(palette[1]);ground.position.y=world.groundHeight??Math.min(-8,world.box.min.y-18);
  updateMenuBest();$('track-title').textContent=data.name;$('best').textContent=formatTime(best);
  const source=data.source?.url;const safeSource=typeof source==='string'&&/^https?:\/\//.test(source);$('source').hidden=!safeSource;if(safeSource)$('source').href=source;
  const url=new URL(location.href);url.searchParams.set('track',file);history.replaceState(null,'',url);setPhase('menu');lighting(overviewCenter,Math.max(100,world.box.getSize(new THREE.Vector3()).length()*.6));updateHud();
  await loadDetail(next,detailedRoad);
  loading=false;$('start').setAttribute('aria-busy','false');
  if(startRequested!==null&&!accounts.isOpen()&&!document.hidden)restart();
  else{startRequested=null;menuView.clearStart();}
 }catch(error){
  car=null;throw error;
 }
}
function requestStart(time=performance.now()){
 if(phase!=='menu'||startRequested!==null||!$('launch-help').hidden)return;
 startRequested=time;
 startMark('received');
 if(loading||!car)document.querySelector('.track-card')?.classList.add('starting');
 if(!loading&&loaded?.ready&&car)restart();
}
function restart(){
 if(!car||loading||!loaded?.ready)return;diagnosticRun=false;finishRunout.reset();effects.reset();speedDisplay.reset();race.restart();car.reset(race.respawn);splitDelta=null;idleTime=0;clock.reset();
 accounts.prepareRun();
 if(startRequested===null)driveAudio.unlock();
 // Jumper already settled the suspension while loading the course.
 if(loaded.restoreGrid)loaded.restoreGrid(car);
 else for(let i=0;i<180;i++)car.step(dt,{});
 presentation.reset(car);setPhase('ready');$('toast').hidden=true;chaseCamera(1,true);
 // Never replay acceleration pressed on a loading card. Start with a new
 // key press after the full grid appears, with the clock still at zero.
 visual.update(car);lighting(car.pos,45);scenery?.update?.(camera,0,sun);
 // At rest the normal pass is sufficient. Do not draw an extra HDR frame on click.
 updateHud();canvas.focus();menuView.clearStart();
 last=performance.now();
 startMark('controls');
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
function menu(){if(!car)return;setPhase('menu');camera.up.set(0,1,0);lighting(overviewCenter,Math.max(100,world.box.getSize(new THREE.Vector3()).length()*.6));updateMenuBest();}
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
menuView.onStart(requestStart);
$('restart').onclick=restart;$('reset').onclick=reset;$('race-pause').onclick=()=>pause();$('resume').onclick=resume;$('dialog-menu').onclick=menu;$('dialog-restart').onclick=restart;
$('finish-home').onclick=menu;$('finish-again').onclick=restart;
addEventListener('keydown',event=>{
 if(accounts.isOpen())return;
 if(phase==='finished'&&event.code==='Escape'){event.preventDefault();menu();return;}
 if(phase==='paused'&&event.code==='Escape'){event.preventDefault();if(!event.repeat)resume();return;}
 if(event.target.matches('input,select,textarea')||event.metaKey||event.ctrlKey||event.altKey)return;
 if(event.target.closest('button,a,summary')&&['Enter','Space'].includes(event.code))return;
 const driving=drivingKeys;
 const actions=['Space','KeyP','KeyR','KeyT','Enter','Backspace','Escape'];
 if([...driving,...actions].includes(event.code))event.preventDefault();
 if(['Escape','KeyP','Space'].includes(event.code)){if(event.repeat)return;if(phase==='paused')resume();else pause();return;}
 if(['KeyT','Backspace'].includes(event.code)&&!event.repeat){if(phase!=='menu')restart();return;}
 if(['KeyR','Enter'].includes(event.code)&&!event.repeat){if(phase==='menu')requestStart();else if(phase==='finished')restart();else reset();return;}
 if(phase==='ready'&&!event.repeat&&driving.includes(event.code)){driveAudio.unlock();setPhase('racing');clock.reset();}
 if(['racing','ready'].includes(phase))keys.add(event.code);
});addEventListener('keyup',event=>keys.delete(event.code));
addEventListener('blur',()=>{keys.clear();pause();});
document.addEventListener('visibilitychange',()=>{
 if(document.hidden)pause();
 syncDriveAudio();
});

// Once the grid camera has settled, hold its last full-quality frame. Audio
// continues to unlock normally. Input, a resize or new assets redraw at once.
let gridFrames=0;
function frame(now){
 const still=phase==='paused'||phase==='finished';
 if(document.hidden||still&&!frameDirty){last=now;requestAnimationFrame(frame);return;}
 if(phase!=='ready'||frameDirty)gridFrames=0;
 else if(!profiler&&++gridFrames>15){
  driveAudio.update(car);
  if(!$('toast').hidden&&now>toastUntil)$('toast').hidden=true;
  last=now;requestAnimationFrame(frame);return;
 }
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
  if((phase==='racing'||phase==='ready')&&now-lastHud>75){updateHud();lastHud=now;}
 }
 if(!$('toast').hidden&&now>toastUntil)$('toast').hidden=true;
 // Compile/allocate the driving pass while the timer is still stopped at Start.
 profiler?.updated();
 if(phase!=='menu'&&!(phase==='paused'&&beforePause==='menu')){
  startMark('draw');
  scenery?.update?.(camera,delta,sun);
  motionView.render(scene,camera,presentation?.pose,visual.group,profiler?.flags.motion,phase==='racing');
  startMark('submitted');
 }
 if(startRequested!==null&&(phase==='ready'||phase==='racing')){
  const clicked=startRequested;startRequested=null;
  requestAnimationFrame(()=>{
   console.info('TerraRush click to driving frame: '+Math.round(performance.now()-clicked)+' ms');
   driveAudio.unlock();syncDriveAudio();
  });
 }
 profiler?.end(phase+(car?.airTime>.1?' / airborne':''));requestAnimationFrame(frame);
}requestAnimationFrame(frame);

try{
 const [types,layout]=await inputs.state;
 runtime=new LayoutRuntime(types);roadSurfaces=configureDriveSurfaces(runtime.models,renderer);
 const pending=editorLayout();
 if(pending){
  sessionStorage.removeItem('terrarush.playtest-layout');
  await choose('editor-preview',JSON.parse(pending));
 }else await choose(inputs.file,layout,inputs.cache);
 document.body.dataset.ready='true';document.dispatchEvent(new Event('course-ready'));console.info('TerraRush ready in '+Math.round(performance.now())+' ms');
}catch(e){menuView.clearStart();$('start').disabled=true;showCourseRetry(e);$('best-menu-time').textContent='Load failed';}
