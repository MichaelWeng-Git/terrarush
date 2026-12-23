import {courseFiles} from './course-catalog.js';

// A release may change scripts without changing the artwork. Key the public
// cache by file content so an OAuth round trip or a new build reuses the art.
const root=new URL('../',import.meta.url);
const versioned=/\/releases\/[a-f0-9]{16}\/$/.test(root.pathname);
const pending=new Map(),queue=[],catalog=new Map(),progress=new Map();
const listeners=new Set();
let running=0,started=false,cachePromise,received=0,total=0,retrying=0;
let lastActivity=Date.now();
for(const [path,size,hash] of courseFiles){
 const url=new URL(path,root).href;
 catalog.set(url,{size,hash});total+=size;
}
export function courseActivity(){return lastActivity;}
function update(url,n){
 const meta=catalog.get(url);
 if(!meta)return;
 lastActivity=Date.now();
 n=Math.min(n,meta.size);
 received+=n-(progress.get(url)||0);progress.set(url,n);
 for(const fn of listeners)fn();
}
export function watchCourse(element){
 if(!element)return;
 let previous='';
 const display=()=>{
  const text=retrying?'Reconnecting…':received===total?'Preparing track…':'Loading track · '+Math.floor(100*received/total)+'%';
  if(text!==previous)element.textContent=previous=text;
 };
 listeners.add(display);display();
 return ()=>listeners.delete(display);
}
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const hex=buffer=>Array.from(new Uint8Array(buffer),v=>v.toString(16).padStart(2,'0')).join('');

// Only idle time counts towards a network timeout. On an interrupted
// transfer, resume from the last byte if the server supports byte ranges.
export async function downloadArt(url,meta,{request=fetch,sleep=wait,report=()=>{},idle=15000,verify=false}={}){
 let parts=[],offset=0,etag;
 for(let attempt=0;;attempt++){
  const ctrl=new AbortController();
  let timer;
  const touch=()=>{clearTimeout(timer);timer=setTimeout(()=>ctrl.abort(),idle);};
  try{
   touch();
   const headers={};
   if(offset){
    headers.Range='bytes='+offset+'-';
    if(etag)headers['If-Range']=etag;
   }
   const response=await request(url,{headers,signal:ctrl.signal,priority:'low',cache:attempt?'reload':'default'});
   if(!response.ok){
    if(response.status===416){offset=0;parts=[];}
    throw Error('HTTP '+response.status+' for '+url);
   }
   if(response.status===206){
    if(!response.headers.get('Content-Range')?.startsWith('bytes '+offset+'-')){
     offset=0;parts=[];throw Error('Invalid range for '+url);
    }
   }else{offset=0;parts=[];}
   etag=response.headers.get('etag');
   if(!etag||etag.startsWith('W/'))etag=null;
   const reader=response.body.getReader();
   for(;;){
    touch();
    const {value,done}=await reader.read();
    if(done)break;
    parts.push(value);offset+=value.byteLength;report(offset);
   }
   clearTimeout(timer);
   const blob=new Blob(parts,{type:response.headers.get('content-type')||''});
   if(verify&&(offset!==meta.size||hex(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()))!==meta.hash)){
    if(offset>=meta.size){offset=0;parts=[];}
    throw Error('Incomplete or invalid track file '+url);
   }
   report(meta.size);
   return blob;
  }catch(error){
   clearTimeout(timer);
   if(attempt>=3)throw error;
   retrying++;report(offset);
   try{await sleep(450*2**attempt);}
   finally{retrying--;report(offset);}
  }
 }
}
async function load(url){
 const meta=catalog.get(url);
 const key=new URL('/.terrarush-art/'+meta.hash,root).href;
 let cache;
 if(versioned){
  try{
   cache=await (cachePromise??=caches.open('terrarush-art-v1'));
   const saved=await cache.match(key);
   if(saved){
    const blob=await saved.blob();
    if(blob.size===meta.size){update(url,meta.size);return blob;}
   }
  }catch{ /* Private browsing and full disks can disable persistent storage. */ }
 }
 const blob=await downloadArt(url,meta,{verify:versioned&&!!globalThis.crypto?.subtle,report:n=>update(url,n)});
 if(cache)void cache.put(key,new Response(blob)).catch(()=>{});
 return blob;
}
function pump(){
 // Leave bandwidth for the sign-in flow, the movie and the menu.
 while(running<4&&queue.length){
  const {url,resolve,reject}=queue.shift();running++;
  load(url).then(resolve,error=>{pending.delete(url);reject(error);}).finally(()=>{running--;pump();});
 }
}
function enqueue(url){
 if(!pending.has(url)){
  pending.set(url,new Promise((resolve,reject)=>queue.push({url,resolve,reject})));
  pump();
 }
 return pending.get(url);
}
export function preloadArt(){
 if(started)return;
 started=true;
 // Start the sky and barriers early and interleave foliage with the scans.
 const urls=[...catalog.keys()].sort((a,b)=>Number(a.includes('/materials/'))-Number(b.includes('/materials/')));
 void Promise.allSettled(urls.map(enqueue));
}
export async function raceFile(input){
 const url=new URL(input,root);url.search='';
 if(!catalog.has(url.href))return fetch(input);
 return new Response(await enqueue(url.href));
}
export async function loadRaceModel(loader,url){
 const response=await raceFile(url);
 if(!response.ok)throw Error('Missing race model '+url);
 return loader.parseAsync(await response.arrayBuffer(),new URL('.',url).href);
}
