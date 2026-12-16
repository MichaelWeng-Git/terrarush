export const LOGIN_COMPLETE_MS=3000;
export function entryState({signedIn=false,callback=false,needsDriverName=false,error=false}={}){
 if(error||needsDriverName)return 'auth';
 return signedIn?(callback?'success':'home'):'landing';
}
export function createShuffleBag(items,random=Math.random){
 if(!items.length)throw new Error('At least one film is required');
 let bag=[],last;
 return {next(){
  if(!bag.length){bag=[...items];for(let i=bag.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[bag[i],bag[j]]=[bag[j],bag[i]];}if(bag.length>1&&bag.at(-1)===last)[bag[0],bag[bag.length-1]]=[bag.at(-1),bag[0]];}
  last=bag.pop();return last;
 }};
}
