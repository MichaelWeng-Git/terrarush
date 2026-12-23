// Opt-in local diagnostics: play.html?profile=1. Never shown in the normal game.
export function createDriveProfiler(renderer){
  if(!new URLSearchParams(location.search).has('profile'))return null;
  const panel=document.createElement('aside');panel.className='drive-profiler';
  Object.assign(panel.style,{position:'fixed',right:'12px',bottom:'120px',zIndex:1000,background:'#111e',color:'white',padding:'12px',font:'12px monospace',maxWidth:'340px'});
  const output=document.createElement('pre');panel.append(output);document.body.append(panel);
  const flags={motion:false,launch:false};let terrain,fullCompile,fullKey,plain=false,sampleCount=0,samples=[],warmUntil=performance.now()+2500,lastTime=0,start=0,updateEnd=0,gpu=null,gpuTimes=[],queries=[];
  const gl=renderer.getContext(),extension=renderer.extensions.get('EXT_disjoint_timer_query_webgl2');
  renderer.info.autoReset=false;
  // Keep a fixed launch sample alongside the warmed rolling average. The
  // first jump (and its first use of geometry) can fall inside the warmup.
  const launch=document.createElement('pre');panel.append(launch);
  let sceneryEnd=0,elapsed=0,intervals=[],slowest=0,worst='',prevUpdate=0,prevScene=0,prevRender=0,prevX=0,prevZ=0;
  function reset(){
    flags.launch=false;
    sampleCount=0;lastTime=0;samples=[];gpuTimes=[];warmUntil=performance.now()+2000;
    elapsed=0;intervals=[];slowest=0;worst='';launch.textContent='';output.textContent='';
  }
  function button(label,run){const b=document.createElement('button');b.textContent=label;b.onclick=()=>{reset();run(b);};panel.append(b);}
  button('Reset sample',()=>{});
  button('Terrain: full',b=>{if(!terrain)return;plain=!plain;terrain.onBeforeCompile=plain?()=>{}:fullCompile;terrain.customProgramCacheKey=plain?()=>'profile-plain':fullKey;terrain.needsUpdate=true;b.textContent='Terrain: '+(plain?'plain':'full');});
  button('Motion: off',b=>{flags.motion=!flags.motion;b.textContent='Motion: '+(flags.motion?'on':'off');});
  button('Shadows: on',b=>{renderer.shadowMap.enabled=!renderer.shadowMap.enabled;b.textContent='Shadows: '+(renderer.shadowMap.enabled?'on':'off');});
  button('Pixels: '+renderer.getPixelRatio(),b=>{renderer.setPixelRatio(renderer.getPixelRatio()>1?1:1.5);b.textContent='Pixels: '+renderer.getPixelRatio();});
  const mean=v=>v.length?v.reduce((a,b)=>a+b,0)/v.length:0;
  const p95=v=>v.length?v.toSorted((a,b)=>a-b)[Math.floor((v.length-1)*.95)]:0;
  return {flags,reset,setTerrain(material){terrain=material;fullCompile=material.onBeforeCompile;fullKey=material.customProgramCacheKey;},
    setJumpTest(run){button('First jump test',run);},
    setLaunchTest(run){button('Grid launch test',run);},
    setFinishTest(run){button('Finish crossing test',run);},
    setCityTest(run){button('City 200 km/h',run);},
    setWallTest(run){button('Angled wall test',run);},
    begin(now){start=performance.now();updateEnd=start;renderer.info.reset();
      if(extension){while(queries.length&&gl.getQueryParameter(queries[0].q,gl.QUERY_RESULT_AVAILABLE)){const {q,time}=queries.shift();if(time>warmUntil&&!gl.getParameter(extension.GPU_DISJOINT_EXT))gpuTimes.push(gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6);gl.deleteQuery(q);}if(queries.length<4){gpu=gl.createQuery();gl.beginQuery(extension.TIME_ELAPSED_EXT,gpu);}}
      const interval=lastTime?now-lastTime:0;lastTime=now;this.interval=interval;
    },
    updated(){sceneryEnd=updateEnd=performance.now();},
    sceneryUpdated(){sceneryEnd=performance.now();},
    end(phase,pos){const end=performance.now();if(gpu){gl.endQuery(extension.TIME_ELAPSED_EXT);queries.push({q:gpu,time:start});gpu=null;}
      if(phase.startsWith('racing')&&elapsed<5000){
        // A gap between animation callbacks includes the previous frame's work.
        if(this.interval>0){
          intervals.push(this.interval);
          if(this.interval>slowest){
            slowest=this.interval;
            worst='At '+(elapsed/1000).toFixed(2)+' s · X/Z '+Math.round(prevX)+'/'+Math.round(prevZ)+'\nCPU update/scene/draw '+[prevUpdate,prevScene,prevRender].map(t=>t.toFixed(1)).join('/')+' ms';
          }
          elapsed+=this.interval;
          if(elapsed>=5000){
            const sorted=intervals.toSorted((a,b)=>a-b);
            const p99=sorted[Math.ceil(sorted.length*.99)-1];
            launch.textContent='Launch 5s · '+sorted.length+' frames · '+sorted.filter(t=>t>25).length+' over 25 ms\np99 '+p99.toFixed(1)+' ms · max '+slowest.toFixed(1)+' ms\n'+worst;
          }
        }
        prevUpdate=updateEnd-start;prevScene=sceneryEnd-updateEnd;prevRender=end-sceneryEnd;
        prevX=pos?.x;prevZ=pos?.z;
      }
      if(end<=warmUntil||this.interval<=0)return;
      samples.push([this.interval,updateEnd-start,end-updateEnd]);
      if(samples.length>300)samples.shift();
      if(gpuTimes.length>300)gpuTimes.splice(0,gpuTimes.length-300);
      // Keep the same cadence once the rolling sample window is full.
      if(++sampleCount%30===0){const frames=samples.map(s=>s[0]),updates=samples.map(s=>s[1]),renders=samples.map(s=>s[2]);output.textContent=`${phase} · ${samples.length} frames\nFPS ${(1000/mean(frames)).toFixed(1)} · frame p95 ${p95(frames).toFixed(1)} ms\nCPU update ${mean(updates).toFixed(2)} / p95 ${p95(updates).toFixed(2)} ms\nCPU render ${mean(renders).toFixed(2)} / p95 ${p95(renders).toFixed(2)} ms\nGPU ${extension?mean(gpuTimes).toFixed(2)+' ms':'timer unavailable'}\nDraws ${renderer.info.render.calls} · triangles ${renderer.info.render.triangles}\nBuffer ${renderer.domElement.width}×${renderer.domElement.height}`;}
    }};
}
