const clamp=(x,lo=0,hi=1)=>Math.max(lo,Math.min(hi,x));
// Same clean, engine-only preset as the audition. Saved mixer values override it.
export const DEFAULT_MIX=Object.freeze({master:1,engine:1,tone:1,wind:0,tires:0,impact:0});

// Virtual ratios only affect sound. Leave the driving model and the HUD alone.
const shiftAt=[61,93,133,179,228,282,348,433];
export function drivingSoundState(car,previousGear=0){
  const speed=clamp(car.speed||0,0,140);
  const forward=Number.isFinite(car.forwardSpeed)?car.forwardSpeed:speed;
  const kmh=Math.abs(forward)*3.6;
  const throttle=clamp((forward<-.6?car.brake:car.throttle)||0);
  let gear=previousGear;
  while(gear<shiftAt.length-1&&kmh>=shiftAt[gear])gear++;
  // A separate downshift point prevents hunting near a gear boundary.
  while(gear>0&&kmh<shiftAt[gear-1]*.85)gear--;
  const freeRev=car.grounded?0:throttle*1100;
  const rpm=Math.min(9900,Math.max(2450+throttle*1650,9100*kmh/shiftAt[gear])+freeRev);
  let scrub=0;
  // Longitudinal force saturation on a straight launch isn't a lateral skid.
  for(const w of car.wheels||[])if(w.load>20) scrub=Math.max(scrub,w.skid??w.slip??0);
  const roll=car.grounded?clamp(speed/60):0;
  return {
    gear,engineHz:rpm/20, // six exhaust pulses every two revolutions
    engineGain:.076+.082*rpm/9100+.15*throttle,
    intakeGain:(.01+.075*throttle)*rpm/9100,
    windGain:.29*clamp(speed/85)**2,
    roadGain:.14*roll,
    tireGain:car.grounded ? .25*clamp(speed/15)*clamp((scrub-.09)/.7) : 0,
  };
}

// Each voice is allocated once. The audio thread interpolates pitch, filtering
// and volume between rendered frames, including when the frame rate dips.
function createVoices(c,mix){
  const gain=(output,value=0)=>{
    const node=c.createGain();node.gain.value=value;node.connect(output);return node;
  };
  const filter=(source,type,hz,q)=>{
    const node=c.createBiquadFilter();
    node.type=type;node.frequency.value=hz;node.Q.value=q;source.connect(node);return node;
  };
  const compressor=c.createDynamicsCompressor();
  compressor.threshold.value=-14;compressor.ratio.value=4;
  // Leave the normal mix linear. Only tame coincident peaks from skidding
  // and hitting the barrier when all the mixer controls are at maximum.
  const limiter=c.createWaveShaper();
  limiter.curve=Float32Array.from({length:1025},(_,i)=>{
    const x=i/512-1;
    return Math.abs(x)<=.6?x:Math.sign(x)*(.6+.3*Math.tanh((Math.abs(x)-.6)/.3));
  });
  compressor.connect(limiter).connect(c.destination);
  const master=gain(compressor);
  // Each slider controls the entire bus, including pending impact tails.
  const motor=gain(master,mix.engine),air=gain(master,mix.wind);
  const tires=gain(master,mix.tires),hits=gain(master,mix.impact);
  const engine=c.createOscillator();
  // One cycle covers two crank revolutions. Uneven bank harmonics give the
  // lower register weight under the sixth-order firing note.
  const partials=Float32Array.of(0,.04,.12,.67,.18,.08,1,.13,.08,.24,.06,.04,.32,.05,.03,.13,0,0,.14,0,0,.06,0,0,.08);
  engine.setPeriodicWave(c.createPeriodicWave(new Float32Array(partials.length),partials));
  engine.frequency.value=2450/120;
  const exhaust=filter(engine,'lowpass',950,-1);
  const body=gain(motor);exhaust.connect(body);
  // Intake resonance follows the engine harmonics. Brightness never adds
  // broadband noise, and there is no random modulation of the motor pitch.
  const band=(source,output,type,hz,q)=>{
    const node=filter(source,type,hz,q),level=gain(output);node.connect(level);
    return {hz:node.frequency,level:level.gain};
  };
  const intake=band(engine,motor,'bandpass',850,1.2);

  // Seeded stereo noise is confined to wind, contact and impact effects.
  const buffer=c.createBuffer(2,Math.floor(c.sampleRate*3.7),c.sampleRate);
  let seed=1987;
  for(let ch=0;ch<2;ch++){
    const data=buffer.getChannelData(ch);
    for(let i=0;i<data.length;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;data[i]=seed/2147483648-1;}
  }
  const noise=c.createBufferSource();noise.buffer=buffer;noise.loop=true;
  const wind=band(noise,air,'lowpass',420,-1);
  const road=band(filter(noise,'lowpass',480,-1),tires,'bandpass',210,.8);
  const scrub=band(noise,tires,'bandpass',1350,2.8);
  const thump=band(noise,hits,'bandpass',95,1.7);
  const impact=band(noise,hits,'bandpass',680,.7);
  noise.start();engine.start();
  return {master:master.gain,buses:{engine:motor.gain,wind:air.gain,tires:tires.gain,impact:hits.gain},
    frequency:engine.frequency,cutoff:exhaust.frequency,
    engine:body.gain,intake,wind,road,scrub,thump,impact};
}

function fade(param,value,t){
  param.cancelScheduledValues(t);
  param.setTargetAtTime(value,t,.008);
  if(value===0)param.setValueAtTime(0,t+.065);
}

export class DriveAudio {
  constructor(mix){
    this.context=null;this.active=false;this.failed=false;this.gear=0;
    this.mix={...DEFAULT_MIX};this.setMix(mix);
  }
  setMix(mix={}){
    for(const key of Object.keys(DEFAULT_MIX)){
      if(!Number.isFinite(mix?.[key]))continue;
      const value=clamp(mix[key]);
      if(this.mix[key]===value)continue;
      this.mix[key]=value;
      if(!this.voices)continue;
      const param=key==='master'&&this.active?this.voices.master:this.voices.buses[key];
      if(param)fade(param,value,this.context.currentTime);
    }
  }
  prepare(){
    if(this.context||this.failed)return;
    const AudioContext=globalThis.AudioContext||globalThis.webkitAudioContext;
    if(!AudioContext)return;
    // On browsers requiring a gesture, retry when the player starts.
    try{this.context=new AudioContext();}catch{}
  }
  unlock(){
    if(this.failed)return;
    try{
      this.prepare();
      if(!this.context)return;
      this.voices??=createVoices(this.context,this.mix);
      if(this.context.state==='suspended')this.context.resume().catch(()=>{});
    }catch{this.dispose();this.failed=true;}
  }
  setActive(value){
    if(this.active===value)return;
    this.active=value;
    this.previousSpeed=null;this.fall=0;this.lastImpact=0;this.shiftEnd=0;
    if(!value&&this.voices){
      fade(this.voices.master,0,this.context.currentTime);
    }
  }
  update(car){
    if(!this.active||!this.voices||this.context?.state!=='running')return;
    const t=this.context.currentTime,m=this.mix,v=this.voices;
    const state=drivingSoundState(car,this.gear);
    const hit=car.impactSpeed||0;
    const fresh=this.previousSpeed===null||(this.previousSpeed>2&&car.speed<.05&&!hit);
    if(fresh){
      fade(v.master,m.master,t);
      for(const param of [v.thump.level,v.impact.level]){
        param.cancelScheduledValues(t);param.setTargetAtTime(0,t,.004);
      }
      this.shiftEnd=0;this.fall=0;
    }else if(state.gear>this.gear)this.shiftEnd=t+.095;
    this.gear=state.gear;this.previousSpeed=car.speed;
    const cut=t<this.shiftEnd ? .56 : 1;
    const target=(param,value,lag)=>param.setTargetAtTime(value,t,fresh ? .006 : lag);
    target(v.frequency,state.engineHz/6,.046);
    target(v.cutoff,520+state.engineHz*(1+4*m.tone)+330*state.engineGain,.055);
    target(v.engine,state.engineGain*cut,.026);
    target(v.intake.hz,state.engineHz*2,.046);
    target(v.intake.level,state.intakeGain*(.4+m.tone)*cut,.03);
    target(v.wind.hz,300+clamp(car.speed||0,0,100)*8,.12);
    target(v.wind.level,state.windGain,.12);
    target(v.road.level,state.roadGain,.035);
    target(v.scrub.hz,1350-state.tireGain*1250,.045);
    target(v.scrub.level,state.tireGain,.04);

    // Capture pre-contact descent even when suspension absorbs the entire
    // impact. A decaying wall impact should also trigger only once.
    const landing=car.grounded?this.fall:0;
    this.fall=car.grounded?0:Math.max(0,-(car.vel?.y||0));
    const impulse=Math.max(landing,hit>this.lastImpact+2?hit:0);
    this.lastImpact=hit;
    if(impulse>2.5&&!fresh){
      const strength=clamp((impulse-2.5)/10);
      for(const [param,scale,decay] of [[v.thump.level,3.2,.052],[v.impact.level,.65,.024]]){
        param.cancelScheduledValues(t);
        param.setTargetAtTime(strength*scale,t,.002);
        param.setTargetAtTime(0,t+.014,decay);
      }
    }
  }
  dispose(){
    this.active=false;
    this.context?.close().catch(()=>{});
    this.context=null;this.voices=null;
  }
}
