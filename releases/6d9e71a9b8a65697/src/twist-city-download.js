import {raceFile} from './course-download.js';

export const directory=new URL('../assets/scenery/city/',import.meta.url);
const models=['glass-office-building','modern-office-skyscraper'];
let pending;
export function preloadTwistCity(){
 // The lobby requests the two local binaries only. Leave texture decoding
 // and geometry creation until the driver actually selects this course.
 pending??=Promise.all(models.map(async name=>{
  const response=await raceFile(new URL(name+'-game.glb',directory));
  if(!response.ok)throw Error('Missing city model '+name);
  return response.arrayBuffer();
 })).catch(error=>{pending=null;throw error;});
 return pending;
}
