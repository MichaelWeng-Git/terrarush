// Results begin at the gate, independently of speed or airborne state.
export const FINISH_DURATION=1.05;
export class DriveFinish {
  constructor(){this.reset();}
  reset(){this.state='idle';this.elapsed=0;}
  begin(car){this.reset();this.state='presenting';car.throttle=car.brake=car.steer=0;}
  step(dt,car){
    if(this.state==='presenting'){
      car.step(dt,{coast:true});this.elapsed+=dt;
      if(this.elapsed>=FINISH_DURATION)this.state='results';
    }
    return this.state;
  }
}
