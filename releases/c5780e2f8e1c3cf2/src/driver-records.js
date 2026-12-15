import {ACCOUNT_RULES,ACCOUNT_TRACK} from './account-client.js';

// Bind the cache to the verified identity for the lifetime of this game.
// A nickname can change or be reused. Legacy browser-wide times have no owner.
export function driverRecords(client){
 const owner=client.verifiedId;
 if(!owner||!client.authorized)throw new Error('Sign in before loading race records.');
 const prefix=client.storageKey+':best:'+owner+':';
 const current=()=>client.session?.user?.id===owner;
 function key(physics,file){
  if(!current())throw new Error('AUTH_REQUIRED');
  return prefix+physics+':'+(file===ACCOUNT_TRACK?ACCOUNT_RULES:file);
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
  if(!current()||file!==ACCOUNT_TRACK||!Number.isSafeInteger(mine?.time_ms)||
     mine.time_ms<=0||mine.time_ms>=Math.round(best*1000))return null;
  // No matching splits are available on a different device.
  const record={time:mine.time_ms/1000,physics};
  try{save(physics,file,record);}catch{/* Keep the verified result in memory. */}
  return record;
 }
 return {read,save,restore};
}

// Each attempt has its own ordered queue. Starting another race can abandon
// an unfinished attempt, but must never cancel an already completed finish.
export function raceSubmissions(client,onStatus){
 const owner=client.verifiedId;
 let active=null;
 function valid(attempt){
  return client.session?.user?.id===owner&&(active===attempt||attempt.finished);
 }
 function failed(attempt,error){
  attempt.id=null;
  if(valid(attempt))onStatus({error});
 }
 function begin(){
  const attempt=active={id:null,finished:false};
  attempt.pending=client.beginRun().then(ticket=>{attempt.id=ticket.id;})
   .catch(error=>failed(attempt,error));
 }
 function checkpoint(index,elapsed){
  const attempt=active;
  if(!attempt||attempt.finished)return;
  attempt.pending=attempt.pending.then(async()=>{
   if(valid(attempt)&&attempt.id)await client.checkpoint(attempt.id,index,Math.round(elapsed*1000));
  }).catch(error=>failed(attempt,error));
 }
 function finish({elapsed,resets,diagnostic}){
  const attempt=active;
  active=null;
  if(!attempt||diagnostic)return;
  attempt.finished=true;
  return attempt.pending.then(async()=>{
   if(!valid(attempt)||!attempt.id)return;
   onStatus({saving:true});
   const result=await client.submit(attempt.id,Math.round(elapsed*1000),resets);
   if(valid(attempt))onStatus({result});
  }).catch(error=>failed(attempt,error));
 }
 return {begin,checkpoint,finish,cancel(){active=null;}};
}
