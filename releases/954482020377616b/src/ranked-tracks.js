// The rules key identifies both the driving model and the track geometry.
// Public courses only. The editor catalogue and historical database rules
// can contain unpublished layouts and must never grant access to them.
export const LEADERBOARD_LIMIT=10;
export const RANKED_TRACKS=[
 {file:'jumper-airlines.json',name:'Jumper Airlines',rules:'jumper-airlines:grip-v9:1079c175'}
];
export function trackRules(file){return RANKED_TRACKS.find(track=>track.file===file)?.rules;}
