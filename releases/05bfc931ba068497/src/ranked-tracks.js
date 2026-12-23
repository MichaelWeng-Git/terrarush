// The rules key identifies both the driving model and the track geometry.
// Only the lobby list grants access to layouts, race starts and personal results.
export const LEADERBOARD_LIMIT=10;
const JUMPER={file:'jumper-airlines.json',name:'Jumper Airlines',rules:'jumper-airlines:grip-v9:1079c175'};
export const SMOOTH_TWIST={
 file:'twist-and-turns-smooth.json',name:'Twist and Turns',carSize:1,speedView:false,
 rules:'twist-and-turns-smooth:grip-v9:5dcda480',recordKey:'twist-and-turns:city-highline-3-v1'
};
// The first local playtest used a bare track link. Keep it on the full
// course with the standard car. Enlarged cars require an explicit view.
export function twistAndTurns(view){
 const file='twist-and-turns.json',large=view==='classic'||view==='flow';
 return {file,name:'Twist and Turns',carSize:large?1.3:1,
  speedView:view==='flow'?'wide':view==='trial',
  recordKey:large?'twist-and-turns:car130-v1':file};
}
// Even a release being tested on localhost must use the public route list.
const source=new URL(import.meta.url);
export const LOCAL_DEVELOPMENT=['localhost','127.0.0.1','[::1]'].includes(source.hostname)&&source.pathname==='/src/ranked-tracks.js';
export const LOCAL_TRACKS=[twistAndTurns()];
const archive=LOCAL_DEVELOPMENT&&LOCAL_TRACKS.find(t=>t.file===new URLSearchParams(globalThis.location?.search).get('track'));
export const PLAYABLE_TRACKS=[JUMPER,archive||SMOOTH_TWIST];
// Archived layouts and their scores stay out of the public track picker.
export const RANKED_TRACKS=PLAYABLE_TRACKS.filter(track=>track.rules);
export function trackRules(file){return PLAYABLE_TRACKS.find(track=>track.file===file)?.rules;}
