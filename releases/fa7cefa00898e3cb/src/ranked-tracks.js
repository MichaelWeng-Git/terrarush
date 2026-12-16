// The rules key identifies both the driving model and the track geometry.
// Only the lobby list grants access to layouts, race starts and personal results.
export const LEADERBOARD_LIMIT=10;
export const PLAYABLE_TRACKS=[
 {file:'jumper-airlines.json',name:'Jumper Airlines',rules:'jumper-airlines:grip-v9:1079c175'}
];
// The other boards need only their registered names and rules, not race assets.
export const RANKED_TRACKS=[
 ...PLAYABLE_TRACKS,
 {file:'bioums-ii.json',name:'BIOUMS II',rules:'bioums-ii:grip-v9:87987ed5'},
 {file:'community-track-244.json',name:'Summer Term 2',rules:'community-track-244:grip-v9:b53bdf8f'},
 {file:'kackifyed-winter-5.json',name:'kackifyed winter 5',rules:'kackifyed-winter-5:grip-v9:ab73397d'}
];
export function trackRules(file){return PLAYABLE_TRACKS.find(track=>track.file===file)?.rules;}
