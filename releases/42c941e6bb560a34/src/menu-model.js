import {LOCAL_DEVELOPMENT,PLAYABLE_TRACKS} from './ranked-tracks.js';

// Separate low and high bytes of adjacent coordinate deltas before gzip.
// Flat ground and repeated road sections then compress to very short runs.
export function encodeModel(data){
 const bytes=new Uint8Array(data.byteLength),count=(data.length-4)/4;
 bytes.set(new Uint8Array(data.buffer,data.byteOffset,8));
 for(let c=0;c<4;c++){
  const first=8+2*c*count;
  let previous=0;
  for(let i=0;i<count;i++){
   const value=data[4+i*4+c],delta=value-previous;
   bytes[first+i]=delta;bytes[first+count+i]=delta>>8;
   previous=value;
  }
 }
 return bytes;
}
export function decodeModel(buffer){
 const bytes=new Uint8Array(buffer),count=(bytes.length-8)/8;
 if(bytes[0]!==1||count<3||count%3||count>3000000)throw Error('Invalid track preview');
 const data=new Int16Array(bytes.length/2);
 data[0]=1;data[1]=bytes[2];
 for(let c=0;c<4;c++){
  const first=8+2*c*count;
  let previous=0;
  for(let i=0;i<count;i++){
   previous+=bytes[first+i]|(bytes[first+count+i]<<8);
   data[4+i*4+c]=previous;
  }
 }
 return data;
}
export function menuTrack(url){
 const file=new URL(url,globalThis.location?.href).searchParams.get('track');
 return PLAYABLE_TRACKS.find(t=>t.file===file)??PLAYABLE_TRACKS[0];
}

// A signed-out track link crosses both the landing page and Google sign-in.
// Carry only an allowlisted filename in this tab, never a URL or query string.
const requestedTrack='terrarush:requested-track';
export function rememberTrack(url,storage){
 const file=menuTrack(url).file;
 try{storage?.setItem(requestedTrack,file);}catch{/* Storage can be disabled. */}
}
export function gameMenuUrl(storage){
 const url=new URL('../play.html',import.meta.url);
 try{
  const file=storage?.getItem(requestedTrack);
  if(PLAYABLE_TRACKS.some(track=>track.file===file))url.searchParams.set('track',file);
 }catch{/* Keep the default track. */}
 return url.href;
}
export function clearRequestedTrack(storage){
 try{storage?.removeItem(requestedTrack);}catch{}
}
// Only the local layout editor can send an unsaved playtest to the game.
export function editorLayout(){
 if(!LOCAL_DEVELOPMENT)return null;
 try{return sessionStorage.getItem('terrarush.playtest-layout');}catch{return null;}
}
const pending=new Map();
export function preloadModel(url){
 const {file}=menuTrack(url);
 if(pending.has(file))return pending.get(file);
 const path=new URL('../assets/menu-models/'+file.replace(/\.json$/,'.bin'),import.meta.url);
 const promise=fetch(path,{priority:'high',signal:AbortSignal.timeout(8000)}).then(async response=>{
  if(!response.ok)throw Error('Preview unavailable');
  const stream=response.body.pipeThrough(new DecompressionStream('gzip'));
  return decodeModel(await new Response(stream).arrayBuffer());
 }).catch(()=>null); // The local layout can always supply a replacement.
 pending.set(file,promise);
 return promise;
}
