const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));

// Use actual movement and tire load, never the displayed/smoothed speed text.
export function drivingSoundState(car){
  const speed=Math.max(0,car.speed||0),kmh=speed*3.6;
  const limits=[0,42,78,118,165,220,300,500];
  let gear=0;while(gear<limits.length-2&&kmh>limits[gear+1])gear++;
  const rev=clamp((kmh-limits[gear])/(limits[gear+1]-limits[gear]),0,1);
  const throttle=clamp(car.throttle||0,0,1);
  const slip=Math.max(0,...(car.wheels||[]).filter(w=>w.load>20).map(w=>w.slip||0));
  return {
    engineHz:65+145*rev+throttle*25+(car.grounded?0:throttle*30),
    engineGain:.014+.04*throttle+.012*rev,
    windGain:.055*clamp(speed/85,0,1.5)**2,
    tireGain:car.grounded?.035*clamp(speed/55,0,1)*clamp((slip-.12)/.6,0,1):0,
  };
}

// Small local synthesis graph, unlocked by the existing Start/keyboard gesture.
// The game remains fully usable if Web Audio is unavailable or blocked.
export class DriveAudio {
  constructor(){this.context=null;this.active=false;this.failed=false;}
  unlock(){
    if(this.failed)return;
    try{
      if(!this.context){
        const AudioContext=globalThis.AudioContext||globalThis.webkitAudioContext;
        if(!AudioContext)return;
        const c=this.context=new AudioContext();
        this.master=c.createGain();this.master.gain.value=0;
        const compressor=c.createDynamicsCompressor();compressor.threshold.value=-18;compressor.ratio.value=3;
        this.master.connect(compressor).connect(c.destination);
        this.engine=c.createOscillator();this.engine.setPeriodicWave(c.createPeriodicWave(new Float32Array(9),new Float32Array([0,1,.52,.23,.15,.12,.06,.025,.01])));
        this.engine.frequency.value=65;this.engineGain=c.createGain();this.engineGain.gain.value=0;
        const filter=c.createBiquadFilter();filter.type='lowpass';filter.frequency.value=2300;filter.Q.value=.4;
        this.engine.connect(filter).connect(this.engineGain).connect(this.master);this.engine.start();
        const buffer=c.createBuffer(1,c.sampleRate*2,c.sampleRate),data=buffer.getChannelData(0);
        // Fixed noise seed makes the sound graph reproducible.
        let seed=1987;for(let i=0;i<data.length;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;data[i]=seed/2147483648-1;}
        const noise=c.createBufferSource();noise.buffer=buffer;noise.loop=true;
        this.windFilter=c.createBiquadFilter();this.windFilter.type='lowpass';this.windFilter.frequency.value=450;this.windFilter.Q.value=.5;
        this.windGain=c.createGain();this.windGain.gain.value=0;
        noise.connect(this.windFilter).connect(this.windGain).connect(this.master);
        const tireFilter=c.createBiquadFilter();tireFilter.type='bandpass';tireFilter.frequency.value=1700;tireFilter.Q.value=.7;
        this.tireGain=c.createGain();this.tireGain.gain.value=0;noise.connect(tireFilter).connect(this.tireGain).connect(this.master);
        noise.start();
      }
      if(this.context.state==='suspended')this.context.resume().catch(()=>{});
    }catch{this.failed=true;this.context?.close().catch(()=>{});this.context=null;}
  }
  setActive(value){
    this.active=value;
    if(this.context)this.master.gain.setTargetAtTime(value?.75:0,this.context.currentTime,.025);
  }
  update(car){
    if(!this.context||!this.active||this.context.state!=='running')return;
    const t=this.context.currentTime,state=drivingSoundState(car);
    this.engine.frequency.setTargetAtTime(state.engineHz,t,.075);
    this.engineGain.gain.setTargetAtTime(state.engineGain,t,.08);
    this.windFilter.frequency.setTargetAtTime(300+Math.min(car.speed,100)*19,t,.12);
    this.windGain.gain.setTargetAtTime(state.windGain,t,.12);
    this.tireGain.gain.setTargetAtTime(state.tireGain,t,.06);
  }
}
