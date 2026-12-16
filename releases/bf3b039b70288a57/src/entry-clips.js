const films=[
 ['bridge-flight','Jumper Airlines','跨桥飞跃'],
 ['valley-flight','Jumper Airlines','山谷腾空'],
 ['ridge-drift','Jumper Airlines','沿山脊横移'],
];
export const ENTRY_CLIPS=films.map(([id,map,title],i)=>({
 id,map,title,letter:String.fromCharCode(65+i),
 src:new URL('../assets/menu-films/'+id+'.mp4',import.meta.url).href,
 poster:new URL('../assets/menu-films/'+id+'.jpg',import.meta.url).href
}));
export const FILM_SELECTION='terrarush:film-selection:v1';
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
