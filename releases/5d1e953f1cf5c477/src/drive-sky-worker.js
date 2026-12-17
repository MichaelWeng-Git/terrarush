import {decodeSky} from './drive-environment.js';

self.onmessage=({data:{bytes,profile}})=>{
  const sky=decodeSky(bytes,profile);
  self.postMessage(sky,[sky.data.buffer,sky.lighting.buffer]);
};
