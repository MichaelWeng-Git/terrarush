// The rules key identifies both the driving model and the track geometry.
// Only the lobby list grants access to layouts, race starts and personal results.
export const LEADERBOARD_LIMIT=10;
export const PLAYABLE_TRACKS=[
 {file:'jumper-airlines.json',name:'Jumper Airlines',rules:'jumper-airlines:grip-v9:1079c175'}
];
// Archived layouts and their scores stay out of the public track picker.
export const RANKED_TRACKS=[...PLAYABLE_TRACKS];
export function trackRules(file){return PLAYABLE_TRACKS.find(track=>track.file===file)?.rules;}
