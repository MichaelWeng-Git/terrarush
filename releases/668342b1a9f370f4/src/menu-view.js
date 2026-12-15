import * as THREE from '../vendor/three/three.module.js';
import {createHexTrackCard,arrangeHexTrackCards} from './hex-track-card.js';
import {bindTrackCardInput} from './track-card-input.js';
import {menuTrack,preloadModel} from './menu-model.js';
import {buildMenuGeometry} from './menu-geometry.js';

// Mounted only after authentication. Reuse one WebGL context for both views,
// but never render the scenery, race shaders or sky in the track selector.
const canvas=document.getElementById('game'),card=document.querySelector('.track-card');
const track=menuTrack(location.href);
let editor=false;
try{editor=Boolean(sessionStorage.getItem('terrarush.playtest-layout'));}catch{}
if(!editor)document.getElementById('track-title').textContent=track.name;
createHexTrackCard(card);
arrangeHexTrackCards(document.getElementById('tracks'));

export const renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:true});
const studio=new THREE.Scene(),eye=new THREE.OrthographicCamera(-1,1,1,-1,.01,12);
let model,angle=0,radius=0,halfHeight=0,queued=false,start;
const tilt=.49;
function draw(){
 if(!model||document.body.dataset.phase!=='menu'||!canvas.clientHeight)return;
 const width=canvas.clientWidth,height=canvas.clientHeight,aspect=width/height;
 const scale=Math.min(2,devicePixelRatio);
 if(renderer.getPixelRatio()!==scale||canvas.width!==Math.floor(width*scale)||canvas.height!==Math.floor(height*scale)){
  renderer.setPixelRatio(scale);renderer.setSize(width,height,false);
 }
 eye.top=1.04*Math.max(halfHeight,radius/aspect);
 eye.bottom=-eye.top;eye.right=eye.top*aspect;eye.left=-eye.right;
 eye.position.setFromSphericalCoords(4,Math.PI/2-tilt,angle);
 eye.lookAt(0,0,0);eye.updateProjectionMatrix();
 const shadows=renderer.shadowMap.enabled;
 renderer.shadowMap.enabled=false;
 try{renderer.render(studio,eye);}finally{renderer.shadowMap.enabled=shadows;}
}
function show(data){
 if(model)return;
 const geometry=new THREE.BufferGeometry(),count=(data.length-4)/4;
 const position=new Float32Array(count*3),color=new Uint8Array(count*3);
 const tones=Array.from({length:256},(_,n)=>Math.round(255*new THREE.Color().setScalar(n/255).convertSRGBToLinear().r));
 const s=Math.sin(tilt),c=Math.cos(tilt);
 for(let i=0;i<count;i++){
  const k=4+4*i,j=3*i;
  const x=data[k]/30000,y=data[k+1]/30000,z=data[k+2]/30000;
  position[j]=x;position[j+1]=y;position[j+2]=z;
  color[j]=color[j+1]=color[j+2]=tones[data[k+3]];
  const r=Math.sqrt(x*x+z*z);
  radius=Math.max(radius,r);
  halfHeight=Math.max(halfHeight,r*s+Math.abs(y)*c);
 }
 angle+=data[1]?Math.atan2(-1.3,.06):Math.atan2(.06,-1.3);
 geometry.setAttribute('position',new THREE.BufferAttribute(position,3));
 geometry.setAttribute('color',new THREE.BufferAttribute(color,3,true));
 model=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide,toneMapped:false}));
 studio.add(model);
 draw();
 requestAnimationFrame(()=>requestAnimationFrame(()=>{
  console.info('TerraRush map visible in '+Math.round(performance.now())+' ms');
 }));
}
bindTrackCardInput(card,()=>{
 if(start)start();else queued=true;
},dx=>{
 angle-=dx*2*Math.PI/Math.max(320,card.clientWidth*1.5);
 draw();
});
const cached=editor?null:preloadModel(location.href).then(data=>{
 if(data)show(data);
}); // A live editor layout or unavailable cache uses the same clay geometry.

export const menuView={
 draw,
 onStart(callback){start=callback;if(queued){queued=false;start();}},
 async prepare(){
  // Leave the slow-network fallback free to build the real circuit.
  if(cached&&!model)await Promise.race([cached,new Promise(resolve=>setTimeout(resolve,350))]);
  if(model)await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
 },
 fallback(loaded){if(!model)show(buildMenuGeometry(loaded));}
};
