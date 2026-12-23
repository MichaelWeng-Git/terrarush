import {PLAYABLE_TRACKS,SMOOTH_TWIST} from './ranked-tracks.js';
import {preloadArt} from './course-download.js';
import {menuTrack,preloadModel} from './menu-model.js';

// Start the small race inputs alongside the card, before the renderer imports
// finish. Share these requests with the standalone page and the sign-in flow.
const pending=new Map();
let types,car;
export function preloadDrive(url){
 const {file}=menuTrack(url);
 if(pending.has(file))return pending.get(file);
 const get=async (path,options)=>{
  for(let attempt=0;;attempt++){
   try{
    const response=await fetch(new URL(path,import.meta.url),{priority:'high',signal:AbortSignal.timeout(15000),...options});
    if(!response.ok)throw Error('Could not load '+path);
    return response;
   }catch(error){
    if(attempt>=2||options?.signal?.aborted)throw error;
    await new Promise(resolve=>setTimeout(resolve,450*2**attempt));
   }
  }
 };
 const json=path=>get(path).then(r=>r.json());
 types??=json('./layout-types.json');
 const state=Promise.all([types,json('../tracks/'+file)]);
 state.catch(()=>{}); // play.js reports critical load errors after authorization.
 const packed=name=>typeof DecompressionStream==='undefined'?null:
  get('../assets/menu-models/'+name+'.bin',{signal:AbortSignal.timeout(6000)}).then(response=>
   new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  ).catch(()=>null);
 const cache=packed(file.replace(/\.json$/,'-drive'));
 car??=packed('car');
 // The city card shares the two downloaded models with the race.
 // Only the track picker can request them. Retry failed preloads on entry.
 if(file===SMOOTH_TWIST.file&&PLAYABLE_TRACKS.includes(SMOOTH_TWIST)){
  void import('./twist-city-download.js').then(m=>m.preloadTwistCity()).catch(()=>{});
 }
 const inputs={file,state,cache,car};
 pending.set(file,inputs);
 return inputs;
}

// Fetch public data before sign-in and before a selection, without creating
// another renderer or constructing the game world under the landing film.
export function preloadCourses(url){
 for(const track of PLAYABLE_TRACKS){
  const target=new URL(url);
  target.searchParams.set('track',track.file);
  void preloadModel(target);preloadDrive(target);
 }
 preloadArt();
}
