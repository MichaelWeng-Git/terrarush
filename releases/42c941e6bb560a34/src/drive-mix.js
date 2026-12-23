import {DEFAULT_MIX} from './drive-audio.js';

// Device-local sound preferences, independent of driver profiles and race times.
export const MIX_KEY='terrarush:drive-mix:v1';
export function readMix(){
 const mix={...DEFAULT_MIX};
 try{
  const saved=JSON.parse(localStorage.getItem(MIX_KEY));
  for(const key of Object.keys(mix))if(Number.isFinite(saved?.[key]))mix[key]=Math.min(1,Math.max(0,saved[key]));
 }catch{/* Private browsing may disable storage. */}
 return mix;
}
