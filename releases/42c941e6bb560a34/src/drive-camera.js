import * as THREE from '../vendor/three/three.module.js';

const UP=new THREE.Vector3(0,1,0),FORWARD=new THREE.Vector3(0,0,1);
const wrap=angle=>Math.atan2(Math.sin(angle),Math.cos(angle));
export const DRIVE_VIEW=Object.freeze({back:5,height:1.65,fov:74,aimHeight:.65,lookAhead:4.5});
const FOLLOW_BACK=DRIVE_VIEW.back,FOLLOW_HEIGHT=DRIVE_VIEW.height;
const ANCHOR_HEIGHT=.8;
const ARM_SQ=FOLLOW_BACK**2+(FOLLOW_HEIGHT-ANCHOR_HEIGHT)**2;
const FAST_VIEW=Object.freeze({height:.72,fov:61.5,aimHeight:-.04});
// The wide test brings the eye down to the passing road. A shorter arm
// compensates for the wider lens so the rear tyres keep their grid width.
const WIDE_VIEW=Object.freeze({back:4.525,height:.94,fov:84,aimHeight:.74});
// A longer lens makes distant gates grow faster as the car approaches.
// Compensate at the rear axle so the car doesn't grow with the scenery.
const STRAIGHT_FOV=58;
const BASE_TAN=Math.tan(THREE.MathUtils.degToRad(DRIVE_VIEW.fov/2));
const TYRE_DEPTH=3.84; // Grid lens to rear tyre, in metres.
const MAX_BLEND_RATE=9/(DRIVE_VIEW.fov-FAST_VIEW.fov);

// Follow travel through the world, not chassis pitch, roll or wheel steering.
// The standard rig keeps its fixed lens. All views keep a level horizon.
export class DriveCamera {
  constructor(camera,{speedView=false}={}){
    this.camera=camera;this.heading=FORWARD.clone();this.up=UP.clone();
    this.speedView=speedView;this.wideEnabled=true;this.speedBlend=0;
    this.focus=new THREE.Vector3();this.aim=new THREE.Vector3();
    this.velocity=new THREE.Vector3();this.yaw=0;this.distance=FOLLOW_BACK;this.obstructionHold=0;this.obstructed=false;this.initialized=false;
  }
  update(car,world,delta,snap=false){
    // Scale the camera triangle with the chassis. The projected silhouette
    // stays the same size at the standard lens, including on the starting grid.
    const size=car.size??1;
    const dt=THREE.MathUtils.clamp(delta,0,.25),instant=snap||!this.initialized;
    const horizontalSpeed=Math.hypot(car.vel.x,car.vel.z);
    const openRoad=this.speedView==='open';
    let {back,height,fov,aimHeight}=DRIVE_VIEW;
    if(this.speedView){
      // Ease out above race speeds. Ignore suspension travel and parking creep.
      const wide=this.speedView==='wide';
      const t=THREE.MathUtils.clamp((horizontalSpeed*3.6-5)/230,0,1);
      const target=wide||openRoad?THREE.MathUtils.smoothstep(this.wideEnabled?horizontalSpeed*3.6:0,openRoad?45:20,openRoad?220:260):1-(1-t)**1.35;
      // Limit even an instant stop against a wall to 9 degrees per second.
      const step=(target-this.speedBlend)*(1-Math.exp(-dt/.28));
      const limit=dt*(openRoad?9/(DRIVE_VIEW.fov-STRAIGHT_FOV):MAX_BLEND_RATE);
      this.speedBlend=instant?target:this.speedBlend+THREE.MathUtils.clamp(step,-limit,limit);
      if(!target&&this.speedBlend<1e-5)this.speedBlend=0;
      if(openRoad){
        fov=THREE.MathUtils.lerp(fov,STRAIGHT_FOV,this.speedBlend);
        const zoom=BASE_TAN/Math.tan(THREE.MathUtils.degToRad(fov/2));
        back+=TYRE_DEPTH*(zoom-1);
        // Preserve the pitch of the starting camera at every speed.
        aimHeight-=(back-FOLLOW_BACK)*(height-aimHeight)/(FOLLOW_BACK+DRIVE_VIEW.lookAhead);
      }else{
        const lens=wide?WIDE_VIEW:FAST_VIEW;
        height=THREE.MathUtils.lerp(height,lens.height,this.speedBlend);
        back=wide?THREE.MathUtils.lerp(back,lens.back,this.speedBlend):Math.sqrt(ARM_SQ-(height-ANCHOR_HEIGHT)**2);
        fov=THREE.MathUtils.lerp(fov,lens.fov,this.speedBlend);
        aimHeight=THREE.MathUtils.lerp(aimHeight,lens.aimHeight,this.speedBlend);
      }
    }
    if(instant){
      const forward=FORWARD.clone().applyQuaternion(car.quat);forward.y=0;
      if(forward.lengthSq()>.01)this.yaw=Math.atan2(forward.x,forward.z);
      this.focus.copy(car.pos);this.velocity.copy(car.vel);this.distance=FOLLOW_BACK*size;
    }else{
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
        // On grades, vertical spring lag also lowered the eye towards the
        // rear wing. Follow the interpolated chassis directly on this axis.
        if(openRoad&&axis==='y'){this.focus.y=car.pos.y;continue;}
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
    const minimumFocus=car.pos.y-.55*size;
    if(this.focus.y<minimumFocus){this.focus.y=minimumFocus;this.velocity.y=Math.max(0,car.vel.y);}
    this.heading.set(Math.sin(this.yaw),0,Math.cos(this.yaw));this.up.copy(UP);
    // Preserve the obstruction fix while restoring the original travel-follow
    // camera. Two competing anchors made bridge edges pump the lens in/out.
    const anchor=car.pos.clone().addScaledVector(UP,(openRoad?FOLLOW_HEIGHT:ANCHOR_HEIGHT)*size);
    const desired=this.focus.clone().addScaledVector(this.heading,-back*size).addScaledVector(UP,height*size);
    const ray=desired.clone().sub(anchor),length=ray.length(),direction=ray.divideScalar(Math.max(length,1e-5));
    const hit=world.raycast(anchor,direction,length,'camera'),allowed=hit?Math.max(.2,hit.distance-.35):length;
    // A change of focal length isn't an obstruction. Only delay the arm
    // after a real hit so compensation tracks the lens during acceleration.
    if(instant||(openRoad&&!hit&&!this.obstructed)){this.distance=allowed;this.obstructionHold=0;}
    else if(allowed<this.distance){this.distance=allowed;this.obstructionHold=.24;}
    else{
      this.obstructionHold=hit?.24:Math.max(0,this.obstructionHold-dt);
      if(this.obstructionHold===0)this.distance+=(allowed-this.distance)*(1-Math.exp(-dt*2.8));
    }
    this.obstructed=!!hit||(this.obstructed&&!instant&&this.distance<length-.01);
    this.camera.position.copy(anchor).addScaledVector(direction,Math.min(this.distance,length));
    if(world.sphere)for(let i=0;i<3;i++){
      const contact=world.sphere(this.camera.position,.25,'camera');
      if(!contact)break;
      this.camera.position.addScaledVector(contact.normal,contact.depth+.01);
    }
    this.aim.copy(this.focus).addScaledVector(UP,aimHeight*size).addScaledVector(this.heading,DRIVE_VIEW.lookAhead*size);
    this.camera.up.copy(UP);this.camera.lookAt(this.aim);
    if(this.camera.fov!==fov){this.camera.fov=fov;this.camera.updateProjectionMatrix();}
    this.initialized=true;
  }
}
