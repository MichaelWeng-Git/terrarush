import {menuTrack} from './menu-model.js';

// Start the small race inputs alongside the card, before the renderer imports
// finish. Share these requests with the standalone page and the sign-in flow.
let pending;
export function preloadDrive(url){
 const {file}=menuTrack(url);
 if(pending?.file===file)return pending;
 const get=async (path,options)=>{
  const response=await fetch(new URL(path,import.meta.url),{priority:'high',...options});
  if(!response.ok)throw Error('Could not load '+path);
  return response;
 };
 const json=path=>get(path).then(r=>r.json());
 const state=Promise.all([json('./layout-types.json'),json('../tracks/layout-manifest.json'),json('../tracks/'+file)]);
 state.catch(()=>{}); // play.js reports critical load errors after authorization.
 const packed=name=>typeof DecompressionStream==='undefined'?null:
  get('../assets/menu-models/'+name+'.bin',{signal:AbortSignal.timeout(6000)}).then(response=>
   new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  ).catch(()=>null);
 const cache=file==='jumper-airlines.json'?packed('jumper-airlines-drive'):null;
 pending={file,state,cache,car:packed('car')};
 return pending;
}
