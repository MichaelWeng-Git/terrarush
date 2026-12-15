// The rules key identifies both the driving model and the track geometry.
// Keep these in sync with the registered courses, verified by the database tests.
export const LEADERBOARD_LIMIT=10;
export const RANKED_TRACKS=[
 {file:'jumper-airlines.json',name:'Jumper Airlines',rules:'jumper-airlines:grip-v9:1079c175'},
 {file:'bioums-ii.json',name:'BIOUMS II',rules:'bioums-ii:grip-v9:87987ed5'},
 {file:'community-track-244.json',name:'Summer Term 2',rules:'community-track-244:grip-v9:b53bdf8f'},
 {file:'kackifyed-winter-5.json',name:'kackifyed winter 5',rules:'kackifyed-winter-5:grip-v9:ab73397d'}
];
export function trackRules(file){return RANKED_TRACKS.find(track=>track.file===file)?.rules;}
