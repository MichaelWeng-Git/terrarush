import {LOCAL_DEVELOPMENT,PLAYABLE_TRACKS,trackRules} from './ranked-tracks.js';
import {ACCOUNT_RULES} from './account-client.js';

// Bind the cache to the verified identity for the lifetime of this game.
// A nickname can change or be reused. Legacy browser-wide times have no owner.
export function driverRecords(client){
 const owner=client.verifiedId;
 if(!owner||!client.authorized)throw new Error('Sign in before loading race records.');
 const prefix=client.storageKey+':best:'+owner+':';
 const current=()=>client.session?.user?.id===owner;
 function key(physics,file){
  if(!current())throw new Error('AUTH_REQUIRED');
  // Keep the existing playtest time on the development origin only. The
  // published track always reads the official rules key, even on localhost.
  const localKey=LOCAL_DEVELOPMENT?PLAYABLE_TRACKS.find(t=>t.file===file)?.recordKey:null;
  const course=localKey??trackRules(file)??file;
  return prefix+physics+':'+course;
 }
 function read(physics,file){
  try{
   const value=JSON.parse(client.storage.getItem(key(physics,file)));
   return Number.isFinite(value?.time)&&value.time>0?value:null;
  }catch{return null;}
 }
 function save(physics,file,record){
  const previous=read(physics,file);
  if(previous&&previous.time<=record.time)return;
  client.storage.setItem(key(physics,file),JSON.stringify(record));
 }
 function restore(physics,file,best,mine){
  if(!current()||!trackRules(file)||!Number.isSafeInteger(mine?.time_ms)||
     mine.time_ms<=0||mine.time_ms>=Math.round(best*1000))return null;
  // No matching splits are available on a different device.
  const record={time:mine.time_ms/1000,physics};
  try{save(physics,file,record);}catch{/* Keep the verified result in memory. */}
  return record;
 }
 return {read,save,restore};
}

// Keep a separate outbox for new finishes. A browser-only legacy best is not
// evidence of an online run, and must never be uploaded automatically.
export function personalProgress(client,onChange,rules=ACCOUNT_RULES){
 const owner=client.verifiedId;
 if(!owner||!client.authorized)throw new Error('AUTH_REQUIRED');
 const key=client.storageKey+':pending-best:'+owner+':'+rules;
 const current=()=>client.session?.user?.id===owner;
 let queued=Infinity,cloud=Infinity,inFlight,retry,delay=1000;
 function readPending(){
  try{
   const ms=Number(client.storage.getItem(key));
   if(Number.isSafeInteger(ms)&&ms>0)queued=Math.min(queued,ms);
  }catch{/* A storage-restricted browser can still save directly online. */}
 }
 function emit(state){
  if(current())onChange({state,cloud,pending:queued});
 }
 async function drain(){
  while(current()){
   const sent=queued;
   emit('syncing');
   try{
    const result=await client.personalBest(Number.isFinite(sent)?sent:null,rules);
    if(!current())return;
    const best=result?.time_ms;
    if(!result||!('time_ms' in result)||best!==null&&(!Number.isSafeInteger(best)||best<=0))throw Error('INVALID_BEST');
    if(Number.isFinite(sent)&&(best===null||best>sent))throw Error('SAVE_UNCONFIRMED');
    if(best!==null)cloud=Math.min(cloud,best);
    delay=1000;
    // Another finish can arrive while a read or an older write is in flight.
    readPending();
    if(queued<cloud)continue;
    if(Number.isFinite(queued)){
     try{
      if(Number(client.storage.getItem(key))>=cloud)client.storage.removeItem(key);
     }catch{/* Replaying the same time is harmless. */}
     queued=Infinity;
    }
    emit('ready');
    return;
   }catch{
    if(!current())return;
    emit('offline');
    retry=setTimeout(sync,delay);
    delay=Math.min(60000,delay*3);
    return;
   }
  }
 }
 function sync(){
  if(!current())return;
  if(inFlight)return inFlight;
  clearTimeout(retry);
  readPending();
  inFlight=drain().finally(()=>{inFlight=null;});
  return inFlight;
 }
 function finish({elapsed,diagnostic}){
  const ms=Math.round(elapsed*1000);
  if(!current()||diagnostic||!Number.isSafeInteger(ms)||ms<=0)return;
  readPending();
  queued=Math.min(queued,ms);
  // Write synchronously before waiting for the ranked checkpoint queue.
  try{client.storage.setItem(key,String(queued));}catch{/* Try the cloud immediately. */}
  return sync();
 }
 return {sync,finish,stop(){clearTimeout(retry);}};
}

// Each attempt has its own ordered queue. Starting another race can abandon
// an unfinished attempt, but must never cancel an already completed finish.
export function raceSubmissions(client,onStatus){
 const owner=client.verifiedId;
 const prefix=client.storageKey+':finish:'+owner+':';
 const current=()=>Boolean(owner)&&client.authorized&&client.session?.user?.id===owner;
 const transient=error=>error instanceof TypeError||['TimeoutError','AbortError'].includes(error.name)||error.status>=500||error.status===429;
 const inFlight=new Set();
 let active=null,retryTimer;
 function valid(attempt){
  return current()&&(active===attempt||attempt.finished);
 }
 function failed(attempt,error){
  attempt.id=null;
  if(valid(attempt))onStatus({error});
 }
 async function send(attempt,operation){
  // Checkpoint and finish RPCs accept an exact replay of the same event.
  for(let n=0;valid(attempt)&&attempt.id;n++){
   try{return await operation();}
   catch(error){
    if(n===2||!transient(error))throw error;
    await new Promise(resolve=>setTimeout(resolve,300*(n+1)));
   }
  }
 }
 function begin(rules=ACCOUNT_RULES){
  void flushDistance();
  const attempt=active={id:null,finished:false,splits:[],metres:0,elapsed:0,nextSample:15,lastSent:0};
  attempt.ticket=client.beginRun(rules).then(ticket=>{attempt.id=ticket.id;return ticket.id;})
   .catch(error=>failed(attempt,error));
  attempt.pending=attempt.ticket;
 }
 // Only physics steps count. Spawning, pausing, teleporting back to a
 // checkpoint and the post-finish animation never contribute a displacement.
 function driveStep(metres,elapsed){
  if(!active||!Number.isFinite(metres)||metres<0)return;
  active.metres+=metres;active.elapsed=elapsed;
  if(elapsed>=active.nextSample){
   active.nextSample=elapsed+15;
   void flushDistance();
  }
 }
 // This queue is independent of the checkpoint/time queue. A failed distance
 // write cannot block a finish. Later odometer readings include missed samples.
 async function flushDistance(){
  const attempt=active;
  if(!attempt)return;
  const mm=Math.round(attempt.metres*1000),ms=Math.round(attempt.elapsed*1000);
  if(mm<=attempt.lastSent||ms<=0)return;
  attempt.lastSent=mm;
  const ticket=await attempt.ticket;
  if(!ticket)return;
  for(let n=0;n<3&&client.session?.user?.id===owner;n++){
   try{
    const saved=await client.recordDistance(ticket,ms,mm);
    if(saved?.accepted&&client.session?.user?.id===owner)onStatus({distanceSaved:true});
    return;
   }catch(error){
    if(!transient(error))break;
    if(n<2)await new Promise(resolve=>setTimeout(resolve,300*(n+1)));
   }
  }
  if(attempt.lastSent===mm)attempt.lastSent=0;
 }
 // Store only actual finishes with a server-issued run ticket. No old personal
 // best is converted to a ranked result. The server still verifies every event.
 function persist(attempt){
  const {id,splits,time,resets}=attempt;
  try{client.storage.setItem(prefix+id,JSON.stringify({id,splits,time,resets}));}catch{}
 }
 function forget(id){
  try{client.storage.removeItem(prefix+id);}catch{}
 }
 async function flushSplits(attempt){
  while(attempt.splits.length&&valid(attempt)&&attempt.id){
   const [index,ms]=attempt.splits[0];
   await send(attempt,()=>client.checkpoint(attempt.id,index,ms));
   if(!valid(attempt))return;
   attempt.splits.shift();
  }
 }
 function checkpoint(index,elapsed){
  const attempt=active;
  if(!attempt||attempt.finished)return;
  attempt.splits.push([index,Math.round(elapsed*1000)]);
  attempt.pending=attempt.pending.then(()=>flushSplits(attempt)).catch(error=>{
   // A later checkpoint or the finish retries missed events in order.
   if(!transient(error))failed(attempt,error);
  });
 }
 async function deliver(attempt){
  const id=attempt.id;
  if(!id||!valid(attempt)||inFlight.has(id))return;
  inFlight.add(id);
  persist(attempt);
  try{
   await attempt.pending;
   if(!attempt.id){forget(id);return;}
   await flushSplits(attempt);
   if(!valid(attempt))return;
   // Once splits are accepted a reload should only repeat the finish.
   persist(attempt);
   onStatus({saving:true});
   const result=await send(attempt,()=>client.submit(id,attempt.time,attempt.resets));
   if(!valid(attempt))return;
   if(result?.accepted!==true&&typeof result?.improved!=='boolean')throw new TypeError('SAVE_UNCONFIRMED');
   forget(id);
   onStatus({result});
  }catch(error){
   if(!valid(attempt))return;
   if(transient(error)){
    clearTimeout(retryTimer);
    retryTimer=setTimeout(retry,15000);
   }else if(error.status!==401)forget(id);
   onStatus({error});
  }finally{inFlight.delete(id);}
 }
 async function retry(){
  if(!current())return;
  const jobs=[];
  try{
   for(let i=0;i<client.storage.length;i++){
    const key=client.storage.key(i);
    if(!key?.startsWith(prefix))continue;
    const saved=JSON.parse(client.storage.getItem(key));
    if(saved?.id&&prefix+saved.id===key&&Array.isArray(saved.splits)&&Number.isSafeInteger(saved.time)){
     jobs.push(deliver({...saved,finished:true}));
    }
   }
  }catch{/* Storage may be unavailable. Live submissions still work. */}
  await Promise.all(jobs);
 }
 function finish({elapsed,resets,diagnostic}){
  const attempt=active;
  if(!diagnostic)void flushDistance();
  active=null;
  if(!attempt||diagnostic)return;
  attempt.finished=true;attempt.time=Math.round(elapsed*1000);attempt.resets=resets;
  return attempt.id?deliver(attempt):attempt.ticket.then(()=>deliver(attempt));
 }
 return {begin,driveStep,flushDistance,checkpoint,finish,retry,cancel(){void flushDistance();active=null;}};
}
