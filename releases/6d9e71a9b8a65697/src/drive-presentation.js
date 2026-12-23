import * as THREE from '../vendor/three/three.module.js';
import {DRIVE_TUNING as T} from './drive-tuning.js';

// Consume real elapsed time at 120 Hz, even at 10–20 rendered frames per second.
// Only a stall longer than 250 ms is bounded; tab changes pause the game separately.
export class DriveClock {
  constructor(){this.step=1/120;this.accumulator=0;}
  reset(){this.accumulator=0;}
  advance(delta,integrate){
    this.accumulator+=THREE.MathUtils.clamp(delta,0,.25);
    while(this.accumulator+1e-10>=this.step){
      this.accumulator=Math.max(0,this.accumulator-this.step);
      if(integrate(this.step)===false){this.reset();break;}
    }
    return this.accumulator/this.step;
  }
}

// Both the car mesh and camera read this same interpolated pose. Physics remains
// authoritative for collisions, checkpoints and the speedometer.
export class DrivePresentation {
  constructor(car){
    this.previous={pos:new THREE.Vector3(),vel:new THREE.Vector3(),quat:new THREE.Quaternion(),contacts:[],wheels:[]};
    this.pose={pos:new THREE.Vector3(),vel:new THREE.Vector3(),quat:new THREE.Quaternion(),contacts:[],wheels:[]};
    this.reset(car);
  }
  capture(car){
    const p=this.previous;p.pos.copy(car.pos);p.vel.copy(car.vel);p.quat.copy(car.quat);p.steerAngle=car.steerAngle;
    for(let i=0;i<car.wheels.length;i++){
      p.contacts[i]=car.contacts[i]?.distance??car.suspensionRest??T.suspensionRest;
      p.wheels[i]=car.wheels[i].spin;
    }
  }
  reset(car){this.capture(car);return this.sample(car,1);}
  sample(car,alpha){
    const p=this.previous,r=this.pose,a=THREE.MathUtils.clamp(alpha,0,1);
    r.pos.lerpVectors(p.pos,car.pos,a);r.vel.lerpVectors(p.vel,car.vel,a);r.quat.slerpQuaternions(p.quat,car.quat,a);
    r.size=car.size;r.centerOfMass=car.centerOfMass;r.grounded=car.grounded;r.forwardSpeed=car.forwardSpeed;
    r.airTime=car.airTime;r.impactSpeed=car.impactSpeed;
    r.steerAngle=THREE.MathUtils.lerp(p.steerAngle,car.steerAngle,a);
    for(let i=0;i<car.wheels.length;i++){
      const contact=r.contacts[i]??={};
      const wheel=r.wheels[i]??={};
      contact.distance=THREE.MathUtils.lerp(p.contacts[i],car.contacts[i]?.distance??car.suspensionRest??T.suspensionRest,a);
      wheel.spin=THREE.MathUtils.lerp(p.wheels[i],car.wheels[i].spin,a);
    }
    return r;
  }
}
