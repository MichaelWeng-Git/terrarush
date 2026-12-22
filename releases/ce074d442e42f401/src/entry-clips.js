const films=[
 ['bridge-flight','Jumper Airlines','跨桥飞跃'],
 ['valley-flight','Jumper Airlines','山谷腾空'],
 ['twist-flight','Twist and Turns','跃过坡顶'],
 ['twist-spiral','Twist and Turns','螺旋长弯'],
];
export const ENTRY_CLIPS=films.map(([id,map,title],i)=>({
 id,map,title,duration:9,letter:String.fromCharCode(65+i),
 src:new URL('../assets/menu-films/'+id+'.mp4',import.meta.url).href,
 poster:new URL('../assets/menu-films/'+id+'.jpg',import.meta.url).href
}));
// Start this slate with all four films, even on browsers that had a saved
// selection from the old Jumper-only review. Leave that selection intact.
export const FILM_SELECTION='terrarush:film-selection:v2';
export function selectedFilms(){
 if(!['localhost','127.0.0.1'].includes(location.hostname))return ENTRY_CLIPS;
 try{
  const ids=JSON.parse(localStorage.getItem(FILM_SELECTION));
  if(Array.isArray(ids)){
   const selected=ENTRY_CLIPS.filter(c=>ids.includes(c.id));
   if(selected.length)return selected;
  }
 }catch{}
 return ENTRY_CLIPS;
}
