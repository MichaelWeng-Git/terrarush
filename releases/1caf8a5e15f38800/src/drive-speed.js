// Road speed, independent of yaw/pitch. Filter only the displayed reading;
// timing, motion and physical velocity continue to use the real simulation.
export class DriveSpeed {
  constructor(){this.value=0;}
  reset(car){this.value=car?Math.hypot(car.vel.x,car.vel.z)*3.6:0;}
  update(car,dt){
    const target=Math.hypot(car.vel.x,car.vel.z)*3.6;
    this.value+=(target-this.value)*(1-Math.exp(-Math.min(dt,.1)/.14));
    if(target<.4&&this.value<.7)this.value=0;
    return Math.round(this.value);
  }
}
