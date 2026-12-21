import {PLAYABLE_TRACKS} from './ranked-tracks.js';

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
// Only the local layout editor can send an unsaved playtest to the game.
export function editorLayout(){
 const source=new URL(import.meta.url);
 if(!['localhost','127.0.0.1','[::1]'].includes(source.hostname)||source.pathname.includes('/releases/'))return null;
 try{return sessionStorage.getItem('terrarush.playtest-layout');}catch{return null;}
}
let pending;
export function preloadModel(url){
 const {file}=menuTrack(url);
 if(pending?.file===file)return pending.promise;
 const path=new URL('../assets/menu-models/'+file.replace(/\.json$/,'.bin'),import.meta.url);
 const promise=fetch(path,{priority:'high'}).then(async response=>{
  if(!response.ok)throw Error('Preview unavailable');
  const stream=response.body.pipeThrough(new DecompressionStream('gzip'));
  return decodeModel(await new Response(stream).arrayBuffer());
 }).catch(()=>null); // The local layout can always supply a replacement.
 pending={file,promise};
 return promise;
}
