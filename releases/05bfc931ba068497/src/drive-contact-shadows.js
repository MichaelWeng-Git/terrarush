import * as THREE from '../vendor/three/three.module.js';
import {WHEELS} from './drive-car.js';
import {DRIVE_TUNING as T,CAR_SCALE} from './drive-tuning.js';

// A small contact patch under each supported tire anchors it to the road even
// when the directional shadow is limited by resolution. No shadow follows a
// car across open air: each patch needs a real, close suspension surface hit.
export class DriveContactShadows {
  constructor(){
    const size=32,pixels=new Uint8Array(size*size*4);
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const radius=Math.hypot((x+.5-size/2)/(size/2),(y+.5-size/2)/(size/2));
      pixels[(y*size+x)*4+3]=Math.round(255*Math.max(0,1-radius)**1.7);
    }
    const texture=new THREE.DataTexture(pixels,size,size);texture.magFilter=THREE.LinearFilter;texture.minFilter=THREE.LinearFilter;texture.needsUpdate=true;
    const material=new THREE.MeshBasicMaterial({map:texture,transparent:true,opacity:.65,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
    const geometry=new THREE.PlaneGeometry(.78*CAR_SCALE,.92*CAR_SCALE);
    this.group=new THREE.Group();this.patches=WHEELS.map(()=>{const patch=new THREE.Mesh(geometry,material);patch.renderOrder=2;patch.visible=false;this.group.add(patch);return patch;});
    this.up=new THREE.Vector3();this.origin=new THREE.Vector3();this.down=new THREE.Vector3();this.normal=new THREE.Vector3(0,0,1);
  }
  update(car,world,active){
    this.group.visible=active;if(!active)return;
    const size=car.size??1;
    this.up.set(0,1,0).applyQuaternion(car.quat);this.down.copy(this.up).negate();
    for(let i=0;i<4;i++){
      const [x,z]=WHEELS[i],patch=this.patches[i];
      this.origin.set(x*size,0,z*size).sub(car.centerOfMass).applyQuaternion(car.quat).add(car.pos);
      const hit=world.raycast(this.origin,this.down,T.suspensionRest*size,'suspension');
      patch.visible=!!hit&&hit.normal.dot(this.up)>.3;
      if(!patch.visible)continue;
      patch.scale.setScalar(size);
      patch.position.copy(hit.point).addScaledVector(hit.normal,.012);
      patch.quaternion.setFromUnitVectors(this.normal,hit.normal);
    }
  }
}
