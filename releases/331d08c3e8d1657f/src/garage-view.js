import * as THREE from '../vendor/three/three.module.js';
import {carStylist,cloneGarageMaterial} from './garage-kit.js';

// Small light cards for the showroom reflections. No HDR download or scenery.
function studio(){
 const canvas=document.createElement('canvas');canvas.width=512;canvas.height=256;
 const ctx=canvas.getContext('2d'),sky=ctx.createLinearGradient(0,0,0,256);
 for(const [k,color] of [[0,'#919cb4'],[.4,'#565b6b'],[.5,'#373743'],[.51,'#101119'],[1,'#464952']])sky.addColorStop(k,color);
 ctx.fillStyle=sky;ctx.fillRect(0,0,512,256);
 ctx.fillStyle='#fff';ctx.fillRect(38,32,177,29);ctx.fillRect(318,50,145,12);
 ctx.fillStyle='#e3edff';ctx.fillRect(15,95,205,10);ctx.fillRect(268,110,122,13);
 const env=new THREE.CanvasTexture(canvas);
 env.mapping=THREE.EquirectangularReflectionMapping;env.colorSpace=THREE.SRGBColorSpace;
 return env;
}

function shadow(){
 const pad=document.createElement('canvas');pad.width=256;pad.height=512;
 const ctx=pad.getContext('2d');
 ctx.filter='blur(16px)';ctx.fillStyle='#000d';
 ctx.fillRect(56,89,144,345);
 for(const x of [41,177])for(const y of [76,365])ctx.fillRect(x,y,38,64);
 // Feather only the shadow before its nearest corner reaches the preview crop.
 // A radial falloff stays inside the frame at every turntable angle.
 ctx.filter='none';
 ctx.globalCompositeOperation='destination-in';
 const fade=ctx.createRadialGradient(128,256,144,128,256,180);
 fade.addColorStop(0,'#000');fade.addColorStop(.25,'#000d');
 fade.addColorStop(.75,'#0002');fade.addColorStop(1,'#0000');
 ctx.fillStyle=fade;ctx.fillRect(0,0,pad.width,pad.height);
 const plane=new THREE.Mesh(new THREE.PlaneGeometry(3.4,6.8),new THREE.MeshBasicMaterial({
  map:new THREE.CanvasTexture(pad),transparent:true,depthWrite:false,toneMapped:false
 }));
 plane.rotation.x=-Math.PI/2;
 return plane;
}

export function garageView(host,visual){
 const renderer=new THREE.WebGLRenderer({alpha:true,antialias:true});
 renderer.setPixelRatio(Math.min(devicePixelRatio,2));
 const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(28,1,.1,50);
 scene.environment=studio();
 scene.add(new THREE.HemisphereLight(0xf3f6ff,0xabafbd,1.12));
 for(const [x,y,z,power] of [[3,7,3,2.17],[-4,3,-4,2.65],[2,1,-5,.52]]){
  const light=new THREE.DirectionalLight(0xffffff,power);
  light.position.set(x,y,z);scene.add(light);
 }
 // Keep the race model's joint transforms and materials out of the showroom.
 // Flatten visible meshes at their current pose, once, without reloading the car.
 const model=new THREE.Group(),materials=new Map(),geometries=new Map();
 visual.group.updateWorldMatrix(true,true);
 const inverse=visual.group.matrixWorld.clone().invert();
 const copy=m=>{if(!materials.has(m))materials.set(m,cloneGarageMaterial(m));return materials.get(m);};
 for(const part of visual.group.children)part.traverseVisible(node=>{
  if(!node.isMesh)return;
  if(!geometries.has(node.geometry))geometries.set(node.geometry,node.geometry.clone());
  const mesh=new THREE.Mesh(geometries.get(node.geometry),Array.isArray(node.material)?node.material.map(copy):copy(node.material));
  mesh.applyMatrix4(inverse.clone().multiply(node.matrixWorld));
  model.add(mesh);
 });
 const bounds=new THREE.Box3().setFromObject(model);
 model.position.sub(bounds.getCenter(new THREE.Vector3()));
 const shade=shadow();shade.position.y=bounds.min.y+model.position.y-.008;
 const turntable=new THREE.Group();turntable.add(model,shade);scene.add(turntable);
 const apply=carStylist(model);
 const length=bounds.getSize(new THREE.Vector3()).z;
 const canvas=renderer.domElement;
 canvas.setAttribute('aria-label','Rotate car with left and right arrow keys');canvas.tabIndex=0;
 host.replaceChildren(canvas);
 let angle=-.94,drag=null,frame=0;
 function draw(){
  if(frame)return;
  frame=requestAnimationFrame(()=>{
   frame=0;turntable.rotation.y=angle;
   // Offset the near wing's perspective bias at three-quarter angles.
   turntable.position.x=-length*.032*Math.sin(2*angle);
   renderer.render(scene,camera);
  });
 }
 function resize(){
  const w=host.clientWidth,h=host.clientHeight;if(!w||!h)return;
  renderer.setSize(w,h,false);
  camera.aspect=w/h;
  // Allow the nearest corner of the front wing to swing towards the
  // camera on wide screens without clipping or covering the rotate hint.
  const distance=length*Math.max(1.82,2.53/camera.aspect);
  camera.position.set(0,distance*.385,distance*.923);
  camera.lookAt(0,-.23,0);camera.updateProjectionMatrix();draw();
 }
 const observer=new ResizeObserver(resize);observer.observe(host);resize();
 canvas.onpointerdown=e=>{
  if(e.button!==0||drag)return;
  drag={x:e.clientX,angle,id:e.pointerId};canvas.setPointerCapture(e.pointerId);
 };
 canvas.onpointermove=e=>{
  if(drag?.id!==e.pointerId)return;
  angle=drag.angle+(e.clientX-drag.x)*6.28/host.clientWidth;draw();
 };
 canvas.onlostpointercapture=()=>{drag=null;};
 canvas.onkeydown=e=>{
  if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return;
  e.preventDefault();angle+=e.key==='ArrowRight'?.24:-.24;draw();
 };
 return {
  update(kit){apply(kit);draw();},
  dispose(){
   observer.disconnect();cancelAnimationFrame(frame);
   for(const geo of geometries.values())geo.dispose();
   for(const m of materials.values())m.dispose();
   shade.material.map.dispose();shade.material.dispose();shade.geometry.dispose();
   scene.environment.dispose();renderer.dispose();renderer.forceContextLoss();canvas.remove();
  }
 };
}
