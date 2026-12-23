import * as THREE from '../vendor/three/three.module.js';

const UP=new THREE.Vector3(0,1,0),FORWARD=new THREE.Vector3(0,0,1);
const wrap=angle=>Math.atan2(Math.sin(angle),Math.cos(angle));
export const DRIVE_VIEW=Object.freeze({back:5,height:1.65,fov:74,aimHeight:.65,lookAhead:4.5});
const FOLLOW_BACK=DRIVE_VIEW.back,FOLLOW_HEIGHT=DRIVE_VIEW.height;

// Follow travel through the world, not chassis pitch, roll or wheel steering.
// Keep a level horizon and fixed lens; airborne tricks never orbit the camera.
export class DriveCamera {
  constructor(camera){
    this.camera=camera;this.heading=FORWARD.clone();this.up=UP.clone();
    this.focus=new THREE.Vector3();this.aim=new THREE.Vector3();
    this.velocity=new THREE.Vector3();this.yaw=0;this.distance=FOLLOW_BACK;this.obstructionHold=0;this.initialized=false;
  }
  update(car,world,delta,snap=false){
    const dt=THREE.MathUtils.clamp(delta,0,.25),instant=snap||!this.initialized;
    if(instant){
      const forward=FORWARD.clone().applyQuaternion(car.quat);forward.y=0;
      if(forward.lengthSq()>.01)this.yaw=Math.atan2(forward.x,forward.z);
      this.focus.copy(car.pos);this.velocity.copy(car.vel);this.distance=FOLLOW_BACK;
    }else{
      const horizontalSpeed=Math.hypot(car.vel.x,car.vel.z);
      // No swivel at rest, in reverse, during a flip, or in near-vertical travel.
      const upright=UP.clone().applyQuaternion(car.quat).dot(UP)>.25;
      if(car.grounded>=2&&upright&&car.forwardSpeed>3&&horizontalSpeed>4){
        const difference=wrap(Math.atan2(car.vel.x,car.vel.z)-this.yaw);
        const deadZone=THREE.MathUtils.degToRad(2);
        if(Math.abs(difference)>deadZone){
          const response=(difference-Math.sign(difference)*deadZone)*(1-Math.exp(-dt*2.4));
          this.yaw+=THREE.MathUtils.clamp(response,-dt*Math.PI/3,dt*Math.PI/3);
        }
      }
      // Follow the shared render pose with velocity feed-forward, damping contact
      // corrections vertically more than forward motion. No speed-dependent lag.
      for(const axis of ['x','y','z']){
        const omega=axis==='y'?5:16,decay=Math.exp(-omega*dt);
        const targetVelocity=car.vel[axis],previousTarget=car.pos[axis]-targetVelocity*dt;
        const offset=this.focus[axis]-previousTarget,relativeVelocity=this.velocity[axis]-targetVelocity;
        const term=relativeVelocity+omega*offset;
        this.focus[axis]=car.pos[axis]+(offset+term*dt)*decay;
        this.velocity[axis]=targetVelocity+(relativeVelocity-omega*term*dt)*decay;
      }
    }
    // A hard landing abruptly arrests vertical velocity. Do not let the spring
    // continue below the chassis and start its collision ray inside the road.
    const minimumFocus=car.pos.y-.55;
    if(this.focus.y<minimumFocus){this.focus.y=minimumFocus;this.velocity.y=Math.max(0,car.vel.y);}
    this.heading.set(Math.sin(this.yaw),0,Math.cos(this.yaw));this.up.copy(UP);
    // Preserve the obstruction fix while restoring the original travel-follow
    // camera. Two competing anchors made bridge edges pump the lens in/out.
    const anchor=car.pos.clone().addScaledVector(UP,.8);
    const desired=this.focus.clone().addScaledVector(this.heading,-FOLLOW_BACK).addScaledVector(UP,FOLLOW_HEIGHT);
    const ray=desired.clone().sub(anchor),length=ray.length(),direction=ray.divideScalar(Math.max(length,1e-5));
    const hit=world.raycast(anchor,direction,length,'camera'),allowed=hit?Math.max(.2,hit.distance-.35):length;
    if(instant){this.distance=allowed;this.obstructionHold=0;}
    else if(allowed<this.distance){this.distance=allowed;this.obstructionHold=.24;}
    else{
      this.obstructionHold=hit?.24:Math.max(0,this.obstructionHold-dt);
      if(this.obstructionHold===0)this.distance+=(allowed-this.distance)*(1-Math.exp(-dt*2.8));
    }
    this.camera.position.copy(anchor).addScaledVector(direction,Math.min(this.distance,length));
    if(world.sphere)for(let i=0;i<3;i++){
      const contact=world.sphere(this.camera.position,.25,'camera');
      if(!contact)break;
      this.camera.position.addScaledVector(contact.normal,contact.depth+.01);
    }
    this.aim.copy(this.focus).addScaledVector(UP,DRIVE_VIEW.aimHeight).addScaledVector(this.heading,DRIVE_VIEW.lookAhead);
    this.camera.up.copy(UP);this.camera.lookAt(this.aim);
    if(this.camera.fov!==DRIVE_VIEW.fov){this.camera.fov=DRIVE_VIEW.fov;this.camera.updateProjectionMatrix();}
    this.initialized=true;
  }
}
