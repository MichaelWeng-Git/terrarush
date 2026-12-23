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
import {DriveRace,formatTime,findDriveSpawn} from './drive-race.js';
import {createDriveProfiler} from './drive-profiler.js';
import {preloadDrive} from './drive-preload.js';
import {editorLayout,preloadModel} from './menu-model.js';
import {PLAYABLE_TRACKS,LOCAL_DEVELOPMENT as local,SMOOTH_TWIST} from './ranked-tracks.js';
import {restoreDriveCache} from './drive-cache.js';
import {prepareRaceScene,prepareTextures,prepareDesertGrid,prepareDesertGeometry,warmDesertPass,showCourseRetry} from './drive-start.js';
import {createAccounts} from './accounts.js';

const $=id=>document.getElementById(id),canvas=$('game');
// Old playtest links stay unranked, but use the same car as every other race.
const practice=local&&new URLSearchParams(location.search).get('handling')==='arcade';
const physics=practice?'practice-'+PHYSICS_VERSION:PHYSICS_VERSION;
const accounts=createAccounts({practice});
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
let sharedDetail;
const profiler=local?createDriveProfiler(renderer):null;
// Keep the optional motion effect in the profiler. Normal races draw directly.
const motionView=new DriveMotion(renderer,!!profiler);
const hemi=new THREE.HemisphereLight(0xe3f4ff,0x53654f,DRIVE_LIGHTING.fallbackHemisphere);scene.add(hemi);
const courses=new Map();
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
 restart();diagnosticRun=true;
 if(loaded.desert){
  car.reset({position:new THREE.Vector3(92,125.77,-100),quaternion:new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),Math.PI/2)});
  for(let i=0;i<180;i++)car.step(dt,{});
  car.vel.set(160/3.6,0,0);
 }else{
  // The city ramp is straight ahead of its own starting grid.
  car.vel.set(0,0,180/3.6).applyQuaternion(race.initialSpawn.quaternion);
 }
 presentation.reset(car);setPhase('racing');clock.reset();chaseCamera(1,true);canvas.focus();
});
let diagnosticRun=false;
// Start in place to distinguish normal acceleration from the jump test teleport.
if(local)profiler?.setLaunchTest(()=>{
 if(!car||loading||!loaded?.ready)return;
 restart();diagnosticRun=true;
 setPhase('racing');clock.reset();profiler.flags.launch=true;canvas.focus();
});
// Start a repeatable high-speed approach above the city, without saving a run.
if(profiler&&local&&current===SMOOTH_TWIST.file)profiler.setCityTest(()=>{
 if(!car||loading||!loaded?.ready||!loaded.city)return;
 const first=race.gates.find(g=>g.kind==='checkpoint'&&g.order===0);
 restart();diagnosticRun=true;
 car.reset({position:first.position.clone().add(new THREE.Vector3(104,1,0)),
  quaternion:new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),-Math.PI/2)});
 for(let i=0;i<180;i++)car.step(dt,{});
 car.vel.set(-200/3.6,0,0);speedDisplay.reset(car);
 presentation.reset(car);setPhase('racing');clock.reset();chaseCamera(1,true);canvas.focus();
});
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
function readBest(){return accounts.records.read(physics,current);}
function updateMenuBest(){menuView.best(current,Number.isFinite(best)?formatTime(best):'No record',loaded.document.name);}
function restoreBest(file,mine){
 const known=file===current?best:accounts.records.read(physics,file)?.time??Infinity;
 const faster=accounts.records.restore(physics,file,known,mine);
 if(!faster)return;
 menuView.best(file,formatTime(faster.time));
 if(file!==current)return;
 record=faster;best=record.time;accounts.setLocalBest(best);
 $('best').textContent=formatTime(best);
}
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
 if(value==='menu')recoverPreviews();
}
function resize(){
 frameDirty=true;
 if(phase==='menu'){menuView.draw();return;}
 const width=canvas.clientWidth,height=canvas.clientHeight;
 if(!width||!height)return;
 const ratio=racePixelRatio(width,height,devicePixelRatio,loaded?.desert&&!local);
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
 chaseCamera(1,true);lighting(car.pos,45);
 loaded.scenery?.update?.(camera,0,sun);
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
async function loadDetail(next){
 const jobs=[visual.ready];
 if(next.detailed){
  sharedDetail??=Promise.all([roadSurfaces.setAsphalt(true),skyEnvironment.setEnabled(true)]);
  const barriersReady=concreteBarriers.attach(next.object);
  jobs.push(sharedDetail,next.object.userData.loadMarkerTextures(),barriersReady);
  if(!next.desert){
   const visibility=import('./drive-course-visibility.js').then(m=>m.prepareCourseVisibility(next.object,barriersReady));
   const buildings=next.city?import('./twist-city.js').then(async m=>{
    const city=await m.attachTwistCity(next.object,next.roadSections);
    next.roadSections=null;
    await sharedDetail;
    city.applyGround(next.cityGround,roadSurfaces.aggregate);
    return city;
   }):null;
   jobs.push(Promise.all([visibility,buildings]).then(([course,city])=>{
    next.scenery=city?{
     textures:city.textures,
     update(camera,delta,sun){
      course.update(camera,delta,sun);
      city.update(camera,delta,sun);
     },
     dispose(){city.dispose();course.dispose();}
    }:course;
   }));
  }
 }
 if(next.desert){
  jobs.push(terrainSurface.preload(),import('./drive-scenery.js').then(async({createDriveScenery})=>{
   next.scenery=createDriveScenery(renderer);
   await next.scenery.attach(next.object,next.document);
   next.object.traverse(mesh=>{
    if(!mesh.isMesh)return;
    if(mesh.material?.userData?.environmentBackdrop)mesh.renderOrder=2;
    else if(mesh.material?.userData?.desert)mesh.renderOrder=1;
   });
  }),prepareDesertGrid(next.world,next.race.initialSpawn,dt).then(restore=>{next.restoreGrid=restore;}));
 }
 await prepareRaceScene(next,jobs,async()=>{
  await new Promise(requestAnimationFrame);
  if(next===loaded)await uploadCourse(next);
 });
}
async function uploadCourse(next){
 await motionView.compile(scene,camera,profiler?.flags.motion);
 if(next!==loaded)return;
 await Promise.all([
  prepareTextures(renderer,scene,[...roadSurfaces.textures,...terrainSurface.textures,...(next.scenery?.textures??[])]),
  next.desert&&prepareDesertGeometry(renderer,next.object,()=>next===loaded)
 ]);
 if(next!==loaded)return;
 next.uploaded=true;
}

// Geometry, gates, terrain and collisions belong to the same instance. Keep
// both courses around so returning to a track never rebuilds its colliders.
const pendingEditor=editorLayout();
const driveInputs=new Map();
const missingPreviews=new Set();
for(const {file} of PLAYABLE_TRACKS){
 if(pendingEditor)break;
 const url=new URL(location.href);url.searchParams.set('track',file);
 driveInputs.set(file,preloadDrive(url));
 void preloadModel(url).then(model=>{
  if(!model){missingPreviews.add(file);recoverPreviews();}
 });
 const record=accounts.records.read(physics,file);
 menuView.best(file,record?formatTime(record.time):'No record');
 menuView.busy(file,false);
}
async function prepareCourse(file){
 const editor=file==='editor-preview';
 const {state,cache}=editor?inputs:driveInputs.get(file);
 const [types,layout]=await state;
 const data=editor?JSON.parse(pendingEditor):layout;
 if(!runtime){runtime=new LayoutRuntime(types);roadSurfaces=configureDriveSurfaces(runtime.models,renderer);}
 // The city has its own road shapes and baked cache fingerprint. Do not
 // leak those shapes into Jumper when the city loads first or in parallel.
 let builder=runtime;
 if(!editor&&data.roadParts){
  builder=new LayoutRuntime({...types,...data.roadParts});
  builder.models.material=runtime.models.material;
  builder.models.surfaceMaterial=runtime.models.surfaceMaterial;
 }
 const desert=file==='jumper-airlines.json'||data.source?.url==='https://polytrackcodes.com/tracks/jumper-airlines';
 const detailed=!editor||desert;
 if(detailed)preloadTrack(desert);
 const baked=!editor&&cache?await restoreDriveCache(await cache,builder,data).catch(()=>null):null;
 const next=builder.instantiate(data);
 try{
  next.desert=desert;next.detailed=detailed;
  next.city=file===SMOOTH_TWIST.file;
  next.overviewBounds=new THREE.Box3().setFromObject(next.object);
  if(next.city){
   const {CITY_LEVEL,cityRoadSections}=await import('./twist-roadside.js');
   const {cityAsphalt}=await import('./twist-streets.js');
   next.apron=cityAsphalt();
   next.object.userData.groundHeight=CITY_LEVEL;
   next.cityGround=new THREE.MeshStandardMaterial({roughness:.98});
   next.roadSections=cityRoadSections(next.object,next.document);
  }else if(detailed){
   const terrain=await DriveTerrain.prepare(next.object,next.document,baked);
   if(desert){terrain.material.userData.desert=true;terrainSurface.apply(terrain.material);}
   else terrain.material.color.setHex(0x688852);
  }
  void menuView.fallback(file,next.city?{...next,previewTerrain:baked}:next).catch(console.warn);
  if(detailed)await realisticMarkers.attach(next.object,next.document,{deferTextures:true});
  next.world=new DriveWorld(next.object);
  next.race=new DriveRace(data);
  next.race.setSpawn(findDriveSpawn(next.race,next.world));
  next.apron??=createGroundApron(next.object.userData.terrain);
  return next;
 }catch(e){builder.release(next.object);throw e;}
}
function course(file){
 if(!courses.has(file))courses.set(file,prepareCourse(file).catch(e=>{courses.delete(file);throw e;}));
 return courses.get(file);
}
// A failed thumbnail needs the same geometry as clicking the card. Reuse that
// work without selecting the track, switching records or interrupting a race.
function recoverPreviews(){
 if(phase!=='menu'||startRequested!==null||loading)return;
 for(const file of missingPreviews){
  missingPreviews.delete(file);
  void course(file).catch(console.warn);
 }
}

// A click during the initial lobby load takes priority over the default map.
let selection=null;
async function choose(file){
 // The previous default track may finish loading after a click on another
 // card. Only the newest request can enter the race or keep a card busy.
 const request=selection={file};
 loading=true;document.body.dataset.ready='false';menuView.busy(file,true);$('error').hidden=true;
 try{
  const next=await course(file);
  if(request!==selection)return;
  const data=next.document;
  if(loaded)scene.remove(loaded.object);
  else ground.geometry.dispose();
  loaded=next;current=file;world=next.world;race=next.race;
  roadSurfaces.setColourBias(next.desert&&!local?0:-.35);
  ground.geometry=next.apron;ground.material=next.cityGround??next.object.userData.terrain?.material??groundBaseMaterial;
  // Both the desert apron and city asphalt draw after opaque scenery.
  ground.renderOrder=next.desert||next.city?3:0;
  ground.position.y=world.groundHeight;scene.add(loaded.object);
  if(next.desert)profiler?.setTerrain(ground.material);
  next.overviewBounds.getCenter(overviewCenter);
  // Every playable track uses the production steering, chassis and fixed lens.
  // Archived sizing and speed-camera trials stay in the offline tools.
  car=createRaceCar(world);car.reset(race.initialSpawn);
  presentation=new DrivePresentation(car);clock.reset();visual.update(car);splitDelta=null;
  record=readBest();best=record?.time??Infinity;updateMenuBest();
  accounts.setTrack(current,data.name,best,restoreBest);
  const palette=data.env==='winter'?[0xc1d8e4,0xc9d7df]:data.env==='desert'?[0xd5be91,0xb5a071]:[0x90bcc7,0x63846c];
  if(!scene.environment)scene.background=new THREE.Color(palette[0]);
  scene.fog=next.city?new THREE.Fog(0xa4bad4,145,760):new THREE.Fog(scene.environment?0xb9cad2:palette[0],2500,7000);
  if(!next.detailed)ground.material.color.setHex(palette[1]);
  $('best').textContent=formatTime(best);
  const source=data.source?.url;const safeSource=typeof source==='string'&&/^https?:\/\//.test(source);$('source').hidden=!safeSource;if(safeSource)$('source').href=source;
  const url=new URL(location.href);url.searchParams.set('track',file);history.replaceState(null,'',url);
  next.details??=loadDetail(next);
  await next.details;
  if(request!==selection)return;
  if(!next.uploaded)await uploadCourse(next);
  if(request!==selection)return;
  if(next.restoreGrid){
   next.restoreGrid(car);presentation.reset(car);visual.update(car);
  }
  warmGrid();
  next.ready=true;loading=false;document.body.dataset.ready='true';
  if(startRequested!==null&&!accounts.isOpen()&&!document.hidden)restart();
  else{startRequested=null;menuView.clearStart();setPhase('menu');lighting(overviewCenter,Math.max(100,world.box.getSize(new THREE.Vector3()).length()*.6));updateHud();}
  document.dispatchEvent(new Event('course-ready'));console.info('TerraRush ready in '+Math.round(performance.now())+' ms');
 }catch(e){
  if(request!==selection)return;
  car=null;startRequested=null;menuView.clearStart();showCourseRetry(e);
 }finally{
  if(request===selection||file!==selection.file)menuView.busy(file,false);
 }
}
function requestStart(time=performance.now(),file=current){
 if(phase!=='menu'||startRequested!==null||!$('launch-help').hidden)return;
 startRequested=time;
 startMark('received');
 if(loading||!car)document.querySelectorAll('.track-card').forEach(card=>card.classList.toggle('starting',card.dataset.track===file));
 if(!loading&&loaded?.ready&&car&&current===file)restart();
 else void choose(file);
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
 visual.update(car);lighting(car.pos,45);
 loaded.scenery?.update?.(camera,0,sun);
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
 if(isRecord&&!diagnosticRun){best=race.elapsed;record={time:best,splits:[...race.splits],resets:race.resets,date:new Date().toISOString(),physics};try{accounts.records.save(physics,current,record);}catch{saved=false;}}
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
   if(diagnosticRun&&profiler?.flags.launch&&race.elapsed<5)controlsInput.throttle=1;
   clock.advance(delta,()=>{
    presentation.capture(car);
    const before=car.pos.clone();car.step(dt,controlsInput);effects.step(dt,car);
    // Street level is scenery. Recover before a dropped car reaches it.
    if(loaded.city&&car.pos.y<world.groundHeight+2){reset();return false;}
    const event=race.step(dt,before,car.pos,car.quat);
    if(!diagnosticRun)accounts.driveStep(before.distanceTo(car.pos),race.elapsed);
    if(event==='checkpoint'){
     if(!diagnosticRun)accounts.checkpoint(race.passed,race.elapsed);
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
  loaded.scenery?.update?.(camera,delta,sun);
  profiler?.sceneryUpdated();
  motionView.render(scene,camera,presentation?.pose,visual.group,profiler?.flags.motion,phase==='racing');
  startMark('submitted');
 }
 if(startRequested!==null&&(phase==='ready'||phase==='racing')){
  const clicked=startRequested;startRequested=null;
  requestAnimationFrame(()=>{
   console.info('TerraRush click to driving frame: '+Math.round(performance.now()-clicked)+' ms');
   driveAudio.unlock();
  });
 }
 profiler?.end(phase+(car?.airTime>.1?' / airborne':''),car?.pos);requestAnimationFrame(frame);
}requestAnimationFrame(frame);

if(pendingEditor){
 sessionStorage.removeItem('terrarush.playtest-layout');
 current='editor-preview';
}
menuView.onStart(requestStart);
if(!loading)void choose(current);
