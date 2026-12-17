import {LEADERBOARD_LIMIT} from './ranked-tracks.js';
const PREVIEW_MS=15000;
// Both the local design preview and the signed-in game use this view.
// All player data is passed in, never interpolated into the template.
function time(milliseconds){if(!Number.isFinite(milliseconds)||milliseconds<=0)return '—';const value=Math.round(milliseconds);return `${Math.floor(value/60000).toString().padStart(2,'0')}:${((value%60000)/1000).toFixed(3).padStart(6,'0')}`;}

export function createLeaderboard(mount,{tracks,getTrack,getPlayerId,readDistance,readTimes,onRestore}){
 mount.insertAdjacentHTML('beforeend',` <dialog id="leaderboard-dialog" class="leaderboard-dialog" aria-labelledby="leaderboard-title">
  <h2 id="leaderboard-title" tabindex="-1" autofocus>LEADERBOARD</h2>
  <section class="leaderboard-panel">
   <div class="leaderboard-tabs" role="group" aria-label="Rank by">
    <button id="leaderboard-distance" type="button" aria-pressed="false" aria-controls="leaderboard-content">Distance</button>
    <div class="leaderboard-track">
     <button id="leaderboard-track-name" type="button" aria-pressed="true" aria-expanded="false" aria-controls="leaderboard-choices leaderboard-content">
      <span></span><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m4 7 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
     </button>
     <div id="leaderboard-choices" role="group" aria-label="Choose leaderboard track" hidden></div>
    </div>
   </div>
   <div id="leaderboard-content" aria-live="polite" aria-atomic="true"></div>
  </section>
 </dialog>`);
 const $=id=>mount.querySelector('#'+id),board=$('leaderboard-dialog');
 const distanceButton=$('leaderboard-distance'),trackButton=$('leaderboard-track-name');
 const content=$('leaderboard-content');
 const choices=$('leaderboard-choices'),label=trackButton.querySelector('span');
 let byDistance=false,boardGeneration=0,selected,lastTimes,lastDistance,pendingDistance;
 // A short-lived preview for this player and track only. Never restore a
 // personal best from the preview, and always request the current standings.
 function rememberTimes(user,rules,data){
  lastTimes=Array.isArray(data?.entries)&&data.entries.length?{user,rules,entries:data.entries,expires:Date.now()+PREVIEW_MS}:null;
 }
 // Start the weekly query when the dialog opens. A quick click joins that
 // request, while a newly saved distance can force a more recent read.
 function fetchDistance(user,force=false){
  if(!force&&pendingDistance?.user===user)return pendingDistance.promise;
  const request={user};
  pendingDistance=request;
  request.promise=Promise.resolve().then(readDistance).then(data=>{
   if(pendingDistance===request&&user===getPlayerId()&&Array.isArray(data?.entries)){
    // The leaderboard week starts on Monday in Singapore.
    const nextWeek=Date.parse(data.week_start+'T00:00:00+08:00')+7*86400000;
    const expires=Date.now()+PREVIEW_MS;
    lastDistance={user,entries:data.entries,expires:nextWeek<expires?nextWeek:expires};
   }
   return data;
  }).finally(()=>{if(pendingDistance===request)pendingDistance=null;});
  return request.promise;
 }
 function hideTracks(focus=false){
  choices.hidden=true;trackButton.setAttribute('aria-expanded','false');
  if(focus)trackButton.focus({preventScroll:true});
 }
 function openTracks(keyboard=false){
  choices.replaceChildren();
  for(const track of tracks){
   const option=document.createElement('button');
   option.type='button';option.textContent=track.name;
   if(track.file===selected.file)option.setAttribute('aria-current','true');
   option.addEventListener('click',()=>{
    selected=track;byDistance=false;hideTracks(true);void loadBoard();
   });
   choices.append(option);
  }
  trackButton.setAttribute('aria-expanded','true');choices.hidden=false;
  if(keyboard)(choices.querySelector('[aria-current]')||choices.firstChild)?.focus();
 }
 trackButton.addEventListener('keydown',event=>{
  if(event.key==='ArrowDown'){event.preventDefault();openTracks(true);}
 });
 choices.addEventListener('keydown',event=>{
  const items=[...choices.children],i=items.indexOf(event.target);
  if(i<0)return;
  const pos={ArrowDown:i+1,ArrowUp:i-1,Home:0,End:items.length-1}[event.key];
  if(pos===undefined)return;
  event.preventDefault();items[(pos+items.length)%items.length].focus();
 });
 board.addEventListener('cancel',event=>{
  if(!choices.hidden){event.preventDefault();hideTracks(true);}
 });
 board.addEventListener('focusin',event=>{if(!event.target.closest('.leaderboard-track'))hideTracks();});
 board.addEventListener('pointerdown',event=>{if(!event.target.closest('.leaderboard-track'))hideTracks();});

 function emptyBoard(text){
  const p=document.createElement('p');p.className='leaderboard-empty';p.textContent=text;
  content.replaceChildren(p);
 }
 function renderRows(data){
  // Older servers may send more rows. Keep mine for the track card only.
  const entries=data.entries.slice(0,LEADERBOARD_LIMIT);
  if(!entries.length){
   emptyBoard(byDistance?'No distance recorded yet':'No times yet');
   return;
  }
  const list=document.createElement('ol');
  list.setAttribute('aria-label',byDistance?'Weekly distance in kilometres':'Fastest times');
  for(const entry of entries){
   const row=document.createElement('li');row.className='leaderboard-row';
   // Equal results share the same place, even at the podium cutoff.
   row.dataset.position=entry.position;
   const rank=document.createElement('span');rank.className='leaderboard-rank';rank.textContent=String(entry.position).padStart(2,'0');
   const name=document.createElement('strong');name.className='leaderboard-driver';name.textContent=entry.nickname;
   if(entry.is_me){const you=document.createElement('small');you.textContent='YOU';name.append(you);}
   const score=document.createElement('span');score.className='leaderboard-score';
   score.textContent=byDistance?(entry.distance_mm/1e6).toFixed(2)+' km':time(entry.time_ms);
   row.append(rank,name,score);list.append(row);
  }
  content.replaceChildren(list);
 }
 function selectTab(){
  distanceButton.setAttribute('aria-pressed',String(byDistance));
  trackButton.setAttribute('aria-pressed',String(!byDistance));
  label.textContent=selected.name;
 }
 async function loadBoard(force=false){
  const generation=++boardGeneration,user=getPlayerId();
  const stale=()=>generation!==boardGeneration||!board.open||user!==getPlayerId();
  const selection=selected;
  if(!byDistance&&!selection.rules){
   selectTab();emptyBoard('No leaderboard for this track');
   content.removeAttribute('aria-busy');return;
  }
  content.setAttribute('aria-busy','true');
  // Keep the visible tab and its rows together until their replacement is ready.
  // Clearing the list here would collapse the centered dialog to a single row.
  const preview=byDistance?lastDistance:lastTimes;
  if(preview&&preview.user===user&&Date.now()<preview.expires&&(byDistance||preview.rules===selection.rules)){
   selectTab();renderRows(preview);
  }
  try{
   const data=await (byDistance?fetchDistance(user,force):readTimes(selection.rules));
   if(stale())return;
   selectTab();
   if(!byDistance){
    rememberTimes(user,selection.rules,data);
    if(selection.file===getTrack().file)onRestore(data.mine);
   }
   renderRows(data);
  }catch{
   if(stale())return;
   selectTab();
   const retry=document.createElement('button');retry.type='button';retry.className='leaderboard-retry';
   retry.textContent='Try again';retry.addEventListener('click',()=>void loadBoard());
   emptyBoard('Could not load leaderboard');content.firstChild.append(retry);
  }finally{
   if(generation===boardGeneration)content.removeAttribute('aria-busy');
  }
 }
 distanceButton.addEventListener('click',()=>{hideTracks();byDistance=true;void loadBoard();});
 trackButton.addEventListener('click',event=>{
  const switchOnly=byDistance&&!event.target.closest('svg');
  if(byDistance){byDistance=false;void loadBoard();}
  if(switchOnly||!choices.hidden)hideTracks();else openTracks(event.detail===0);
 });
 board.addEventListener('click',event=>{if(event.target===board)board.close();});
 board.addEventListener('close',()=>{
  if(board.open)return;
  boardGeneration++;pendingDistance=null;content.removeAttribute('aria-busy');
 });
 return {
  get open(){return board.open;},
  get byDistance(){return byDistance;},
  async preloadTimes(rules){
   const generation=boardGeneration,user=getPlayerId();
   const data=await readTimes(rules);
   if(user!==getPlayerId())return null;
   if(generation===boardGeneration)rememberTimes(user,rules,data);
   return data;
  },
  show(){
   selected=tracks.find(track=>track.file===getTrack().file)||tracks[0];
   byDistance=false;hideTracks();selectTab();content.replaceChildren();
   if(!board.open)board.showModal();
   void loadBoard();
   // A failed prefetch should never interrupt the time leaderboard.
   void fetchDistance(getPlayerId()).catch(()=>{});
  },
  refresh(){if(board.open)void loadBoard(true);},
  close(){boardGeneration++;lastTimes=null;lastDistance=null;pendingDistance=null;board.close();}
 };
}
