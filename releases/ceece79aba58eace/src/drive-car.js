import * as THREE from '../vendor/three/three.module.js';
import {DRIVE_TUNING as T,CAR_SCALE} from './drive-tuning.js';

// Contact lines match the supplied model's hubs, in metres.
export const WHEELS=[[-.94,1.2775],[.94,1.2775],[-.79,-1.2775],[.79,-1.2775]].map(axle=>axle.map(value=>value*CAR_SCALE));
const UP=new THREE.Vector3(0,1,0),FORWARD=new THREE.Vector3(0,0,1),X=new THREE.Vector3(1,0,0);
const clamp=THREE.MathUtils.clamp;
// Low open-wheel body: probes follow the new car's nose, cockpit and rear wing
// instead of keeping the tall roof collider of the old placeholder car.
const BODY=[
  {p:new THREE.Vector3(0,-.25,-1.05),r:.5},
  {p:new THREE.Vector3(0,-.28,.45),r:.43},
  {p:new THREE.Vector3(0,-.03,-.15),r:.43},
  {p:new THREE.Vector3(0,-.5,1.55),r:.27},
  {p:new THREE.Vector3(0,-.38,1.98),r:.30},
  {p:new THREE.Vector3(0,.07,-1.8),r:.38},
];

const BUMPERS=[-1,1].flatMap(side=>[-1.2,1.2].map(z=>({p:new THREE.Vector3(side*.55,-.4,z),r:.55,rail:true})));

// The shipped front wing extends to z=2.49, well beyond the old z=1.55
// nose probe. Overlapping samples enclose both flaps and the tall endplates;
// their bottoms remain above the carbon floor, so they do not snag asphalt.
const FRONT_WING=[1.99,2.35].flatMap(z=>Array.from({length:9},(_,i)=>({
  p:new THREE.Vector3(-1+i*.25,-.53,z),r:.18,
})));

const PROBES=[...BODY,...BUMPERS,...FRONT_WING,
  ...[-1,1].flatMap(s=>[
    {p:new THREE.Vector3(s*.64,.07,-1.8),r:.32},
    {p:new THREE.Vector3(s*.48,-.18,-.3),r:.34},
  ]),
].map(probe=>({...probe,p:probe.p.clone().multiplyScalar(CAR_SCALE),r:probe.r*CAR_SCALE}));

// Use the same production settings for the race and its pre-settled start.
export function createRaceCar(world){
  const car=new DriveCar(world);
  car.steeringSensitivity=1.6;
  return car;
}

// Rigid chassis + four load-bearing suspension lines. Steering changes wheel
// headings; only forces/torques/impulses change the car's momentum and attitude.
export class DriveCar {
  constructor(world){
    this.world=world;this.mass=T.mass;this.inertia=new THREE.Vector3(...T.inertia);this.centerOfMass=new THREE.Vector3(...T.centerOfMass);
    this.pos=new THREE.Vector3();this.vel=new THREE.Vector3();this.quat=new THREE.Quaternion();this.angVel=new THREE.Vector3();
    this.speed=0;this.forwardSpeed=0;this.grounded=0;this.airTime=0;this.steer=0;this.steerAngle=0;this.throttle=0;this.brake=0;this.wheelSpin=0;
    this.wheelProbes=WHEELS.map(([x,z])=>({p:new THREE.Vector3(x,0,z),r:T.wheelRadius,wheel:true}));
    this.probes=[...PROBES,...this.wheelProbes];
    this.contacts=[];this.steeringSensitivity=1;this.landingTime=1;this.impactSpeed=0;this.aeroGroundEffect=0;this.drift=0;this.driftBlend=0;this.driftRequested=false;this.launchTime=0;
    this.wheels=WHEELS.map(([x,z],i)=>({mount:new THREE.Vector3(x,0,z).sub(this.centerOfMass),front:i<2,compression:0,load:0,slip:0,spin:0,hit:null,skid:0}));
  }
  reset(spawn){
    this.pos.copy(spawn.position);this.quat.copy(spawn.quaternion);this.vel.set(0,0,0);this.angVel.set(0,0,0);
    this.speed=0;this.forwardSpeed=0;this.grounded=0;this.airTime=0;this.steer=0;this.steerAngle=0;this.throttle=0;this.brake=0;this.wheelSpin=0;
    this.contacts=[];this.landingTime=1;this.impactSpeed=0;this.aeroGroundEffect=0;this.drift=0;this.driftBlend=0;this.driftRequested=false;this.launchTime=0;
    for(const wheel of this.wheels){wheel.compression=0;wheel.load=0;wheel.slip=0;wheel.skid=0;wheel.spin=0;wheel.hit=null;}
  }
  inverseInertia(vector){return vector.clone().applyQuaternion(this.quat.clone().invert()).divide(this.inertia).applyQuaternion(this.quat);}
  pointVelocity(lever){return new THREE.Vector3().crossVectors(this.angVel,lever).add(this.vel);}
  impulse(vector,lever){this.vel.addScaledVector(vector,1/this.mass);this.angVel.add(this.inverseInertia(new THREE.Vector3().crossVectors(lever,vector)));}
  contactImpulse(point,normal,rail=false){
    const lever=point.clone().sub(this.pos);
    // Grounded rail scrapes act through the bumper, retaining yaw but reducing
    // the roll lever. Airborne impacts still use full rigid-body response.
    const supportedRail=rail&&this.grounded>=2;
    if(supportedRail){
      const up=UP.clone().applyQuaternion(this.quat),forward=FORWARD.clone().applyQuaternion(this.quat);
      lever.addScaledVector(up,-lever.dot(up)*.9);
      // Soften the complete horizontal arm of a glancing scrape. Shortening
      // only its forward component can reverse the yaw torque, steering the
      // nose INTO the wall and trapping it at the old 0.6 angle threshold.
      // Keep the physical torque direction and blend into frontal response.
      const facing=Math.abs(normal.dot(forward));
      const yawArm=.03+.15*THREE.MathUtils.smoothstep(facing,0,.4)+.82*THREE.MathUtils.smoothstep(facing,.55,.9);
      const height=lever.dot(up);lever.multiplyScalar(yawArm).addScaledVector(up,height*(1-yawArm));
    }
    const velocity=this.pointVelocity(lever),into=velocity.dot(normal);
    if(into>=0)return;
    this.impactSpeed=Math.max(this.impactSpeed,-into);
    const effective=direction=>1/this.mass+new THREE.Vector3().crossVectors(this.inverseInertia(new THREE.Vector3().crossVectors(lever,direction)),lever).dot(direction);
    const magnitude=-(1+(!supportedRail&&into<-2?T.restitution:0))*into/effective(normal);
    this.impulse(normal.clone().multiplyScalar(magnitude),lever);
    const tangent=this.pointVelocity(lever);tangent.addScaledVector(normal,-tangent.dot(normal));
    const speed=tangent.length();if(speed<1e-5)return;tangent.divideScalar(speed);
    const friction=Math.min((rail?.08:T.bodyFriction)*magnitude,speed/effective(tangent));this.impulse(tangent.multiplyScalar(-friction),lever);
  }
  step(delta,input={}){
    if(!Number.isFinite(delta)||delta<=0)return;
    // Bound translation and rotation during a crash so grazing contacts cannot
    // skip a tire diameter between overlap solves. Normal road motion stays 120 Hz.
    const crash=this.grounded<2||this.impactSpeed>3;
    const maxStep=crash?Math.min(1/120,.22/Math.max(this.speed+this.angVel.length()*2.5,1)):1/120;
    const steps=Math.ceil(Math.min(delta,.1)/maxStep),dt=Math.min(delta,.1)/steps;
    for(let i=0;i<steps;i++)this.integrate(dt,input);
  }
  integrate(dt,input){
    const up=UP.clone().applyQuaternion(this.quat),forward=FORWARD.clone().applyQuaternion(this.quat),bodyX=X.clone().applyQuaternion(this.quat);
    const speed=this.vel.dot(forward),absoluteSpeed=Math.abs(speed),previousGrounded=this.grounded;
    // Freeze the existing wheel angle while only one axle remains supported.
    // A late key press cannot inject a new yaw impulse at the ramp's lip.
    const throttleInput=clamp(Number(input.throttle)||0,0,1),brakeInput=clamp(Number(input.brake)||0,0,1),steerInput=clamp(Number(input.steer)||0,-1,1);
    const steering=this.grounded>=3?steerInput:this.grounded>0?this.steer:0,sensitivity=clamp(Number(this.steeringSensitivity)||1,.6,1.6);
    const response=steering===0?T.steerReturn:steering*this.steer<0?T.steerReverse:T.steerRise;
    this.steer+=(steering-this.steer)*(1-Math.exp(-response*dt));
    this.steerAngle=-this.steer*sensitivity*T.steerAngle/(1+Math.pow(absoluteSpeed/T.steerSpeedScale,T.steerSpeedExponent));
    this.throttle+=(throttleInput-this.throttle)*(1-Math.exp(-dt*T.throttleRise));
    this.brake+=(brakeInput-this.brake)*(1-Math.exp(-dt*20));
    const force=new THREE.Vector3(0,-T.gravity*this.mass,0),torque=new THREE.Vector3();
    const apply=(f,lever)=>{force.add(f);torque.add(new THREE.Vector3().crossVectors(lever,f));};
    this.contacts=[];this.grounded=0;this.impactSpeed*=Math.exp(-dt*8);

    // Suspension damping uses contact-point velocity, including body rotation.
    for(const wheel of this.wheels){
      const mount=wheel.mount.clone().applyQuaternion(this.quat),origin=mount.clone().add(this.pos);
      let hit=this.world.raycast(origin,up.clone().negate(),T.suspensionReach,'suspension');
      if(hit&&hit.normal.dot(up)<.3)hit=null;
      wheel.hit=hit;wheel.compression=hit?Math.max(0,T.suspensionRest-hit.distance):0;wheel.load=0;wheel.slip=0;wheel.skid=0;
      this.contacts.push(hit);
      // The longer probe can find an approaching road, but a fully extended
      // spring cannot support the chassis before the tire actually reaches it.
      if(!hit||wheel.compression<=0)continue;
      const velocity=this.pointVelocity(hit.point.clone().sub(this.pos)).dot(hit.normal);
      // Hydraulic impact damping absorbs fast landings without making ordinary
      // road motion overdamped. It only acts after actual tire contact.
      const damping=velocity<0?T.bumpDamping+T.impactDamping*THREE.MathUtils.smoothstep(-velocity,2,8):T.reboundDamping;
      let load=T.spring*wheel.compression-damping*velocity;
      if(wheel.compression>.34*CAR_SCALE)load+=(wheel.compression-.34*CAR_SCALE)*160000/CAR_SCALE;
      wheel.load=clamp(load,0,this.mass*T.gravity*5);
    }
    for(let i=0;i<4;i++){
      const wheel=this.wheels[i],opposite=this.wheels[i^1];if(!wheel.hit)continue;
      if(wheel.compression>0&&opposite.compression>0)wheel.load=Math.max(0,wheel.load+T.antiRoll*(wheel.compression-opposite.compression));
      if(wheel.load>20)this.grounded++;
      apply(wheel.hit.normal.clone().multiplyScalar(wheel.load),wheel.hit.point.clone().sub(this.pos));
    }
    if(this.grounded){
      if(!previousGrounded&&this.airTime>.08)this.landingTime=0;
      this.airTime=0;this.landingTime+=dt;
    }else{this.airTime+=dt;}
    // Short, continuous drive recovery prevents a single rear tire catching a
    // landing from receiving the entire power of the drivetrain at once.
    const rearContacts=this.wheels.slice(2).filter(w=>w.load>20).length;
    const landingGrip=.35+.65*THREE.MathUtils.smoothstep(this.landingTime,0,.18);
    // Deliberate drift only: forward motion + W released + S + a direction.
    // Read current input, not filtered throttle/brake or the previous slip.
    // There is no handbrake shortcut, automatic latch or airborne initiation.
    this.driftRequested=throttleInput===0&&brakeInput>.15&&Math.abs(steerInput)>.1&&speed>T.driftMinSpeed&&this.grounded>=3&&rearContacts===2;
    const blendTarget=this.driftRequested?1:0;
    this.driftBlend+=(blendTarget-this.driftBlend)*(1-Math.exp(-dt*(blendTarget?T.driftEnter:T.driftRecover)));
    // Keep effect intensity separate from grip. Actual slip colors the marks;
    // changing smoke or rubber intensity cannot change the physics state.
    const slipAngle=Math.atan2(Math.abs(this.vel.dot(bodyX)),absoluteSpeed+1);
    const driftTarget=this.driftBlend*THREE.MathUtils.smoothstep(slipAngle,.08,.3);
    this.drift+=(driftTarget-this.drift)*(1-Math.exp(-dt*(driftTarget?5:3.5)));
    this.launchTime=this.throttle>.2&&absoluteSpeed<8&&this.grounded>=2?this.launchTime+dt:0;
    let drive=0,braking=0;
    if(this.throttle>.001){if(speed<-.6)braking=this.throttle;else drive=this.throttle*Math.min(T.maxDriveForce,T.power/Math.max(absoluteSpeed,1));}
    if(this.brake>.001){if(speed>.6)braking=Math.max(braking,this.brake);else if(speed>-15&&this.throttle<.1)drive=-this.brake*T.reverseForce;}
    drive*=landingGrip;if(speed>100)drive*=Math.max(0,1-(speed-100)/20);

    for(const wheel of this.wheels){
      const hit=wheel.hit;if(!hit||wheel.load<1){wheel.spin+=speed*dt/T.wheelRadius;continue;}
      const lever=hit.point.clone().sub(this.pos),velocity=this.pointVelocity(lever);
      const heading=forward.clone().applyAxisAngle(up,wheel.front?this.steerAngle:0);
      heading.addScaledVector(hit.normal,-heading.dot(hit.normal)).normalize();
      const lateralAxis=new THREE.Vector3().crossVectors(hit.normal,heading).normalize();
      const longitudinal=velocity.dot(heading),lateral=velocity.dot(lateralAxis);
      const rearBias=wheel.front?1:T.rearGripBias;
      // Raise available sideways grip without sharpening the small-input
      // corner stiffness: widen the slip curve in the same proportion.
      const gripRatio=T.lateralGrip*rearBias/(T.tireFriction*(wheel.front?1:1.05));
      const slipAngle=Math.atan2(lateral,Math.abs(longitudinal)+3),peak=(wheel.front?.13:.115)*gripRatio;
      const x=slipAngle/peak,a=Math.abs(x),curve=a<1?x*(1.5-.5*x*x):Math.sign(x)*Math.max(.96,1-(a-1)*.02);
      const capacity=T.tireFriction*(wheel.front?1:1.05)*wheel.load;
      const lateralCapacity=T.lateralGrip*rearBias*wheel.load*(wheel.front?1:1-(1-T.driftRearGrip)*this.driftBlend);
      let fy=-curve*lateralCapacity;
      fy=clamp(fy,-Math.abs(lateral)*this.mass/(4*dt),Math.abs(lateral)*this.mass/(4*dt));
      wheel.skid=THREE.MathUtils.smoothstep(Math.abs(lateral),1.5,5)*THREE.MathUtils.smoothstep(Math.abs(longitudinal),6,12);
      let fx=drive*(wheel.front?.2:.3)*(wheel.front?1:rearContacts===2?1:.5);
      let resistance=braking*T.brakeForce*(wheel.front?.3:.2)+wheel.load*.012+(this.throttle<.02?180:0);
      // Finish runout: passive drivetrain drag brings the uncontrolled car to
      // rest through tire contact; it cannot brake in mid-air or engage reverse.
      if(input.coast)resistance+=this.mass*2.8/4;
      fx-=Math.sign(longitudinal)*Math.min(resistance,Math.abs(longitudinal)*this.mass/(4*dt));
      // Normal driving reserves tire force for the turn before propulsion.
      // This avoids power-oversteer while keeping the original straight-line
      // engine/braking limits. Only the explicit drift blends to brake slip.
      const lateralUse=clamp(fy/lateralCapacity,-1,1);
      const availableDrive=capacity*Math.sqrt(Math.max(0,1-lateralUse*lateralUse));
      const grippedDrive=clamp(fx,-availableDrive,availableDrive);
      const demand=Math.hypot(fx/capacity,fy/lateralCapacity),scale=demand>1?1/demand:1;
      fx=THREE.MathUtils.lerp(grippedDrive,fx*scale,this.driftBlend);
      fy=THREE.MathUtils.lerp(fy,fy*scale,this.driftBlend);wheel.slip=1-scale;
      const tireForce=heading.multiplyScalar(fx).addScaledVector(lateralAxis,fy);
      // Retain pitch/roll load transfer, with a reduced lever for arcade stability.
      const tireLever=lever.clone().addScaledVector(up,-lever.dot(up)*T.tireLeverReduction);
      apply(tireForce,tireLever);wheel.spin+=longitudinal*dt/T.wheelRadius;
    }
    force.addScaledVector(this.vel,-T.drag*this.vel.length());
    // Most of the arcade downforce is a near-surface grip aid. Fade that part
    // away on takeoff instead of applying the entire road load through a jump.
    // Proximity varies continuously with clearance; the time filter also avoids
    // an instantaneous force change when the last tire clears a sharp edge.
    const proximity=Math.max(0,...this.wheels.map(w=>w.hit?1-THREE.MathUtils.smoothstep(w.hit.distance,T.suspensionRest,T.suspensionReach):0));
    const aeroTime=proximity>this.aeroGroundEffect?T.aeroAttachTime:T.aeroReleaseTime;
    this.aeroGroundEffect+=(proximity-this.aeroGroundEffect)*(1-Math.exp(-dt/aeroTime));
    const aeroRatio=T.airDownforceRatio+(1-T.airDownforceRatio)*this.aeroGroundEffect;
    // The remaining free-air load follows the chassis and airflow, never a
    // remembered road normal. No imaginary suspension support crosses a gap.
    // Lift is perpendicular to airflow: pitching in flight cannot create energy
    // or a thrust component along the velocity. Vertical freefall has no lift.
    const airSpeedSq=this.vel.lengthSq();
    if(airSpeedSq>1e-6){
      const airflow=this.vel.clone().multiplyScalar(1/Math.sqrt(airSpeedSq));
      const normalFlow=up.dot(airflow),tangentialSpeedSq=airSpeedSq*(1-normalFlow*normalFlow);
      const aeroNormal=up.clone().addScaledVector(airflow,-normalFlow);
      force.addScaledVector(aeroNormal,-Math.min(this.mass*40,T.downforce*tangentialSpeedSq)*aeroRatio);
    }
    if(!this.grounded){
      // Left/right keys have no authority without tire contact. Keep physical
      // takeoff momentum; throttle/brake pitch control remains independent.
      torque.addScaledVector(bodyX,this.throttle*(1-this.brake)*T.airPitchTorque);
    }
    const localOmega=this.angVel.clone().applyQuaternion(this.quat.clone().invert());
    const localTorque=torque.applyQuaternion(this.quat.clone().invert());
    localTorque.sub(new THREE.Vector3().crossVectors(localOmega,localOmega.clone().multiply(this.inertia)));
    localOmega.addScaledVector(localTorque.divide(this.inertia),dt);
    // Let ramp-induced pitch settle gradually during a long jump. No target
    // orientation is imposed, and steering retains its airborne yaw momentum.
    const damping=new THREE.Vector3(...(this.grounded?T.groundAngularDamping:T.airAngularDamping));
    // Brake arrests a ramp-induced rotation in flight, without pushing the car
    // upward, changing its velocity, or forcing it toward a target orientation.
    if(!this.grounded)damping.addScaledVector(new THREE.Vector3(...T.airBrakeDamping),this.brake);
    localOmega.set(localOmega.x*Math.exp(-damping.x*dt),localOmega.y*Math.exp(-damping.y*dt),localOmega.z*Math.exp(-damping.z*dt));
    this.angVel.copy(localOmega.applyQuaternion(this.quat));
    if(this.angVel.length()>8)this.angVel.setLength(8);
    this.vel.addScaledVector(force,dt/this.mass);if(this.vel.length()>140)this.vel.setLength(140);
    const previousPosition=this.pos.clone(),previousRotation=this.quat.clone();
    this.pos.addScaledVector(this.vel,dt);
    const rotationSpeed=this.angVel.length();if(rotationSpeed>1e-8)this.quat.premultiply(new THREE.Quaternion().setFromAxisAngle(this.angVel.clone().divideScalar(rotationSpeed),rotationSpeed*dt)).normalize();

    for(let i=0;i<this.wheelProbes.length;i++)this.wheelProbes[i].p.y=-Math.min(this.contacts[i]?.distance??T.suspensionRest,T.suspensionRest)+T.wheelRadius;
    const probes=this.probes;
    const accepts=(body,hit)=>hit&&(!body.rail||hit.rail)&&(!body.wheel||hit.normal.dot(up)<.85);
    // Swept chassis probes keep thin barriers solid. Impulses act at contact
    // points, so an offset impact changes angular as well as linear momentum.
    // Only the returned hit survives a query. Reuse the four probe vectors
    // for both sweep and overlap passes instead of cloning them per sphere.
    const local=new THREE.Vector3(),before=new THREE.Vector3(),after=new THREE.Vector3(),travel=new THREE.Vector3();
    for(const body of probes){
      local.copy(body.p).sub(this.centerOfMass);
      before.copy(local).applyQuaternion(previousRotation).add(previousPosition);
      after.copy(local).applyQuaternion(this.quat).add(this.pos);
      const distance=travel.subVectors(after,before).length();
      if(distance>.001){
        const direction=travel.divideScalar(distance),hit=this.world.raycast(before,direction,distance+body.r,body.rail?'rail':'all');
        if(accepts(body,hit)&&hit.normal.dot(direction)<-.08){
          const penetration=body.r-after.clone().sub(hit.point).dot(hit.normal);
          if(penetration>0){this.pos.addScaledVector(hit.normal,Math.min(penetration,distance+body.r));this.contactImpulse(hit.point,hit.normal,hit.rail);}
        }
      }
    }
    for(let iteration=0;iteration<2;iteration++){
      let corrected=false;
      for(const body of probes){
        const center=after.copy(body.p).sub(this.centerOfMass).applyQuaternion(this.quat).add(this.pos);
        const hit=this.world.sphere(center,body.r,body.rail?'rail':'all');
        if(!accepts(body,hit))continue;
        if(hit.rail&&this.grounded>=2){const lateral=hit.normal.clone().addScaledVector(up,-hit.normal.dot(up));if(lateral.lengthSq()<.01)continue;hit.normal.copy(lateral.normalize());}
        corrected=true;
        this.pos.addScaledVector(hit.normal,hit.depth+.001);this.contactImpulse(hit.point||center.clone().addScaledVector(hit.normal,-body.r),hit.normal,hit.rail);
      }
      // On a static course a second pass is identical until a correction
      // moves the chassis. Retain it for every landing and wall correction.
      if(!corrected)break;
    }
    // Collision correction can move/rotate the chassis after suspension forces
    // were evaluated. Refresh the visual hubs against the corrected pose.
    const settledUp=UP.clone().applyQuaternion(this.quat);
    this.contacts=this.wheels.map(wheel=>{
      const origin=wheel.mount.clone().applyQuaternion(this.quat).add(this.pos);
      const hit=this.world.raycast(origin,settledUp.clone().negate(),T.suspensionReach,'suspension');
      return hit&&hit.normal.dot(settledUp)>=.3?hit:null;
    });
    this.forwardSpeed=this.vel.dot(FORWARD.clone().applyQuaternion(this.quat));this.speed=this.vel.length();this.wheelSpin+=this.forwardSpeed*dt/T.wheelRadius;
  }
  get kmh(){return Math.round(Math.hypot(this.vel.x,this.vel.z)*3.6);}
}

export function createCarVisual(){
  const group=new THREE.Group(),paint=new THREE.MeshStandardMaterial({color:0xf5a623,roughness:.36,metalness:.35}),dark=new THREE.MeshStandardMaterial({color:0x13222d,roughness:.7}),glass=new THREE.MeshStandardMaterial({color:0x94cddd,roughness:.18,metalness:.6});
  const part=(size,position,material)=>{const mesh=new THREE.Mesh(new THREE.BoxGeometry(...size.map(n=>n*CAR_SCALE)),material);mesh.position.set(...position.map(n=>n*CAR_SCALE));mesh.castShadow=true;group.add(mesh);return mesh;};
  part([1.75,.5,3.65],[0,.13,0],paint);part([1.45,.5,1.6],[0,.62,-.35],glass);part([1.55,.1,1.65],[0,.91,-.35],paint);
  part([1.9,.12,.4],[0,.65,-1.78],dark);part([.2,.5,.2],[-.65,.38,-1.7],dark);part([.2,.5,.2],[.65,.38,-1.7],dark);
  const white=new THREE.MeshStandardMaterial({color:0xf2f8e6,emissive:0xf2e7bf,emissiveIntensity:.6}),red=new THREE.MeshStandardMaterial({color:0xd52e25,emissive:0x901008,emissiveIntensity:.6});
  for(const x of [-.56,.56]){part([.38,.12,.07],[x,.24,1.85],white);part([.32,.1,.07],[x,.2,-1.85],red);}
  const wheels=[];
  for(const [x,z] of WHEELS){const pivot=new THREE.Group();pivot.position.set(x,-.5*CAR_SCALE,z);const wheel=new THREE.Mesh(new THREE.CylinderGeometry(T.wheelRadius,T.wheelRadius,.32*CAR_SCALE,12),dark);wheel.rotation.z=Math.PI/2;wheel.castShadow=true;pivot.add(wheel);group.add(pivot);wheels.push(pivot);}
  return {group,update(car){group.position.copy(car.pos).sub(car.centerOfMass.clone().applyQuaternion(car.quat));group.quaternion.copy(car.quat);wheels.forEach((wheel,i)=>{wheel.position.y=-Math.min(car.contacts[i]?.distance??T.suspensionRest,T.suspensionRest)+T.wheelRadius;wheel.rotation.y=i<2?car.steerAngle:0;wheel.children[0].rotation.x=car.wheels[i].spin;});},dispose(){group.traverse(obj=>obj.geometry?.dispose());for(const material of [paint,dark,glass,white,red])material.dispose();}};
}
