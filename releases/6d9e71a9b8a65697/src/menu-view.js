import * as THREE from '../vendor/three/three.module.js';
import {menuInput} from './track-card-input.js';
import {preloadModel} from './menu-model.js';
import {buildMenuGeometry,MENU_FRAME_PADDING} from './menu-geometry.js';

// The first preview shares the racing canvas. Copy additional views to 2D
// canvases on demand so every tile can rotate without more WebGL contexts.
const canvas=document.getElementById('game');
export const renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:true,powerPreference:'high-performance'});
const views=new Map();
function makeView(card){
 const target=card.querySelector('canvas'),copy=target===canvas?null:target.getContext('2d');
 const studio=new THREE.Scene(),eye=new THREE.OrthographicCamera(-1,1,1,-1,.01,12);
 let model,angle=0,radius=0,halfHeight=0;
 const tilt=.49;
 function render(){
  if(!model||document.body.dataset.phase!=='menu'||!canvas.clientHeight)return;
  const width=canvas.clientWidth,height=canvas.clientHeight,aspect=width/height;
  const scale=Math.min(2,devicePixelRatio);
  if(renderer.getPixelRatio()!==scale||canvas.width!==Math.floor(width*scale)||canvas.height!==Math.floor(height*scale)){
   renderer.setDrawingBufferSize(width,height,scale);
  }
  eye.top=MENU_FRAME_PADDING*Math.max(halfHeight,radius/aspect);
  eye.bottom=-eye.top;eye.right=eye.top*aspect;eye.left=-eye.right;
  eye.position.setFromSphericalCoords(4,Math.PI/2-tilt,angle);
  eye.lookAt(0,0,0);eye.updateProjectionMatrix();
  const shadows=renderer.shadowMap.enabled;
  renderer.shadowMap.enabled=false;
  try{
   renderer.render(studio,eye);
   if(copy){
    if(copy.canvas.width!==canvas.width)copy.canvas.width=canvas.width;
    if(copy.canvas.height!==canvas.height)copy.canvas.height=canvas.height;
    copy.clearRect(0,0,canvas.width,canvas.height);
    copy.drawImage(canvas,0,0);
   }
  }finally{renderer.shadowMap.enabled=shadows;}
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
 const file=card.dataset.track;
 const url=new URL(location.href);url.searchParams.set('track',file);
 const cached=file==='editor-preview'?null:preloadModel(url).then(data=>{if(data)show(data);});
 return {
  render,card,
  rotate(dx){angle-=dx*2*Math.PI/Math.max(320,card.clientWidth*1.5);draw(file);},
  async fallback(loaded){
   if(cached)await cached;
   if(model)return;
   const data=buildMenuGeometry(loaded);
   // With neither compressed file available, show a light road silhouette
   // on the dark city card instead of charcoal on navy.
   if(loaded.city&&!loaded.previewTerrain){
    for(let i=7;i<data.length;i+=4)data[i]=255-data[i];
   }
   show(data);
  }
 };
}
for(const card of document.querySelectorAll('.track-card'))views.set(card.dataset.track,makeView(card));
const primary=views.values().next().value;
function draw(changed){
 for(const [file,view] of views)if(view!==primary&&(!changed||changed===file))view.render();
 primary.render();
}
menuInput.onRotate((dx,file)=>views.get(file).rotate(dx));
export const menuView={
 draw,onStart:menuInput.onStart,clearStart:menuInput.clear,
 best(file,label,name){
  const {card}=views.get(file);
  if(name)card.querySelector('h2').textContent=name;
  card.querySelector('strong').textContent=label;
  card.querySelector('button').setAttribute('aria-label','Drive '+card.querySelector('h2').textContent+'. '+label);
 },
 busy(file,value){views.get(file).card.querySelector('button').setAttribute('aria-busy',String(value));},
 fallback(file,loaded){return views.get(file).fallback(loaded);}
};
