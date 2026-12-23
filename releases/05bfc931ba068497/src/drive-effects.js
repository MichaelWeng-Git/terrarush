import * as THREE from '../vendor/three/three.module.js';
export const EFFECT_LIMITS=Object.freeze({smoke:96,marks:2048,markLife:24});
const up=new THREE.Vector3(0,1,0),forward=new THREE.Vector3(0,0,1);
// Several physics steps can add adjacent strips before the next render.
// Keep at most two contiguous uploads, including a ring-buffer wrap.
function appendRange(attribute,start,count){
 const pending=attribute.updateRanges,tail=pending.at(-1);
 if(tail&&tail.start+tail.count===start)tail.count+=count;
 else if(pending.length<2)attribute.addUpdateRange(start,count);
 else{
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0,attribute.array.length);
 }
 attribute.needsUpdate=true;
}
// Two bounded draw calls; no textures, new scene objects or growing trail arrays.
export class DriveEffects {
 constructor({exhaustOffset=new THREE.Vector3(0,-.38,-1.78)}={}){
  this.exhaustOffset=exhaustOffset;
  this.group=new THREE.Group();this.group.name='Tire smoke and rubber';this.group.userData.collision=false;
  this.time=0;this.smokeCursor=0;this.markCursor=0;this.lastSmoke=-100;this.lastMark=-100;this.seed=71;this.last=Array(4).fill(null);this.smokeClock=0;
  this.smokeGeometry=new THREE.BufferGeometry();
  this.smokePosition=new THREE.BufferAttribute(new Float32Array(EFFECT_LIMITS.smoke*3),3).setUsage(THREE.DynamicDrawUsage);
  this.smokeData=new THREE.BufferAttribute(new Float32Array(EFFECT_LIMITS.smoke*2).fill(-100),2).setUsage(THREE.DynamicDrawUsage);
  this.smokeVelocity=new THREE.BufferAttribute(new Float32Array(EFFECT_LIMITS.smoke*3),3).setUsage(THREE.DynamicDrawUsage);
  this.smokeGeometry.setAttribute('position',this.smokePosition);this.smokeGeometry.setAttribute('life',this.smokeData);this.smokeGeometry.setAttribute('velocity',this.smokeVelocity);
  this.clock={value:0};
  this.smokeMaterial=new THREE.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{time:this.clock,pixels:{value:720}},
   vertexShader:`attribute vec2 life;attribute vec3 velocity;uniform float time,pixels;varying float alpha,seed;
   void main(){float age=time-life.x;seed=life.y;alpha=step(0.0,age)*(1.0-smoothstep(.15,.85,age));
   vec3 p=position+velocity*age+vec3((seed-.5)*age*.4,age*.55,0.0);vec4 v=modelViewMatrix*vec4(p,1.0);
   gl_Position=projectionMatrix*v;gl_PointSize=alpha>0.0?clamp((.27+max(age,0.0)*1.2)*pixels/max(-v.z,1.0),1.0,100.0):0.0;}`,
   fragmentShader:`varying float alpha,seed;void main(){vec2 p=gl_PointCoord*2.0-1.0;vec2 q=p+.12*vec2(sin(p.y*8.0+seed*23.0),cos(p.x*7.0+seed*19.0));float r=length(q);
   float cloud=.65+.35*sin(p.x*6.0+seed)*sin(p.y*7.0-seed);
   float a=(1.0-smoothstep(.05,1.0,r))*alpha*.13*cloud;if(a<.005)discard;gl_FragColor=vec4(vec3(.50+.06*seed),a);
   #include <tonemapping_fragment>
   #include <colorspace_fragment>
   }`});
  this.smoke=new THREE.Points(this.smokeGeometry,this.smokeMaterial);this.smoke.frustumCulled=false;this.group.add(this.smoke);
  this.markGeometry=new THREE.BufferGeometry();
  this.markPosition=new THREE.BufferAttribute(new Float32Array(EFFECT_LIMITS.marks*18),3).setUsage(THREE.DynamicDrawUsage);
  this.markData=new THREE.BufferAttribute(new Float32Array(EFFECT_LIMITS.marks*12).fill(-100),2).setUsage(THREE.DynamicDrawUsage);
  this.markGeometry.setAttribute('position',this.markPosition);this.markGeometry.setAttribute('life',this.markData);
  this.markMaterial=new THREE.ShaderMaterial({transparent:true,depthWrite:false,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,uniforms:{time:this.clock},
   vertexShader:`attribute vec2 life;varying vec2 vLife;void main(){vLife=life;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
   fragmentShader:`uniform float time;varying vec2 vLife;void main(){float age=time-vLife.x;float a=vLife.y*(1.0-smoothstep(16.0,24.0,age))*.48;if(a<.005)discard;gl_FragColor=vec4(.045,.04,.035,a);
   #include <colorspace_fragment>
   }`});
  this.markMaterial.forceSinglePass=true;
  this.marks=new THREE.Mesh(this.markGeometry,this.markMaterial);this.marks.frustumCulled=false;this.marks.renderOrder=1;this.group.add(this.marks);this.reset();
 }
 random(){this.seed=(Math.imul(this.seed,1664525)+1013904223)>>>0;return this.seed/4294967296;}
 emitSmoke(point,velocity){
  const index=this.smokeCursor++%EFFECT_LIMITS.smoke;
  this.smokePosition.setXYZ(index,point.x,point.y,point.z);this.smokeData.setXY(index,this.time,this.random());
  this.smokeVelocity.setXYZ(index,velocity.x,velocity.y,velocity.z);
  this.smokePosition.needsUpdate=this.smokeData.needsUpdate=this.smokeVelocity.needsUpdate=true;this.smoke.visible=true;this.lastSmoke=this.time;
 }
 breakTrails(){this.last.fill(null);}
 reset(){this.breakTrails();this.lastSmoke=this.lastMark=-100;this.time=0;this.clock.value=0;this.smokeClock=0;this.smokeCursor=this.markCursor=this.firstMark=0;this.smokeData.array.fill(-100);this.markData.array.fill(-100);this.markData.clearUpdateRanges();this.markPosition.clearUpdateRanges();this.markGeometry.setDrawRange(0,0);this.smokeData.needsUpdate=this.markData.needsUpdate=true;this.smoke.visible=this.marks.visible=false;}
 trimMarks(){
  // Retire each strip once, at the same age it becomes transparent. Never
  // reorder the ring or split the draw when live strips span both ends.
  const limit=EFFECT_LIMITS.marks;
  this.firstMark=this.marks.visible?Math.max(this.firstMark,this.markCursor-limit):this.markCursor;
  while(this.firstMark<this.markCursor&&this.time-this.markData.array[(this.firstMark%limit)*12]>=EFFECT_LIMITS.markLife)this.firstMark++;
  const start=this.firstMark%limit,count=this.markCursor-this.firstMark;
  if(start+count>limit)this.markGeometry.setDrawRange(0,limit*6);
  else this.markGeometry.setDrawRange(start*6,count*6);
 }
 step(dt,car,emit=true){
  this.time+=dt;this.clock.value=this.time;this.smokeClock+=dt;this.smoke.visible=this.time-this.lastSmoke<.85;this.marks.visible=this.time-this.lastMark<EFFECT_LIMITS.markLife;
  const puff=this.smokeClock>=1/25;if(puff)this.smokeClock%=1/25;
  const heading=forward.clone().applyQuaternion(car.quat);
  const launching=car.launchTime>0&&car.launchTime<.65&&car.throttle>.3&&car.grounded>=2;
  if(emit&&puff&&launching){
   const exhaust=this.exhaustOffset.clone().multiplyScalar(car.size??1).sub(car.centerOfMass).applyQuaternion(car.quat).add(car.pos);
   this.emitSmoke(exhaust,heading.clone().multiplyScalar(-.9));
  }
  for(let i=0;i<4;i++){
   const w=car.wheels[i],hit=w.hit;
   if(!emit||!hit||w.load<50||hit.rail){this.last[i]=null;continue;}
   const smoking=i>=2&&puff&&car.driftBlend>.1&&w.skid>.5;
   if(!smoking&&(w.skid<.12||car.speed<6)){this.last[i]=null;continue;}
   const p=hit.point.clone().addScaledVector(hit.normal,.018);
   if(smoking)this.emitSmoke(p.clone().addScaledVector(up,.1),new THREE.Vector3());
   if(w.skid<.12||car.speed<6){this.last[i]=null;continue;}
   const side=new THREE.Vector3().crossVectors(hit.normal,heading).normalize().multiplyScalar(.13*(car.size??1));
   const prev=this.last[i],left=p.clone().add(side),right=p.clone().sub(side);
   if(prev){
    const d=prev.p.distanceTo(p);
    if(d<.32)continue;
    if(d<3&&prev.normal.dot(hit.normal)>.93){
     const n=this.markCursor++%EFFECT_LIMITS.marks;
     // Keep ordinary cornering identical; only the established drift builds
     // denser rubber, up to 89% opacity instead of the normal 48% maximum.
     const rubber=Math.max(.18,w.skid)*(1+.85*THREE.MathUtils.smoothstep(car.drift,0,1));
     [prev.left,prev.right,left,prev.right,right,left].forEach((v,j)=>{this.markPosition.setXYZ(n*6+j,v.x,v.y,v.z);this.markData.setXY(n*6+j,this.time,rubber);});
     appendRange(this.markPosition,n*18,18);appendRange(this.markData,n*12,12);
     this.marks.visible=true;this.lastMark=this.time;
    }
   }
   this.last[i]={p,left,right,normal:hit.normal.clone()};
  }
  if(this.firstMark<this.markCursor)this.trimMarks();
 }
 resize(height){this.smokeMaterial.uniforms.pixels.value=height;}
 dispose(){this.smokeGeometry.dispose();this.smokeMaterial.dispose();this.markGeometry.dispose();this.markMaterial.dispose();this.group.removeFromParent();}
}
