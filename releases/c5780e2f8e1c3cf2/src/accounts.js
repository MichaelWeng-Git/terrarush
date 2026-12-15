import {driverRecords,raceSubmissions} from './driver-records.js';
import {renderAvatar} from './account-avatar.js';
import {gameAccount as client,leaveGame} from './game-access.js';
import {ACCOUNT_RULES,ACCOUNT_TRACK,accountError,accountRoot} from './account-client.js';

const trophy='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3h8v5c0 4-2 6-4 6s-4-2-4-6V3Zm0 2H4v3c0 3 2 4 5 4m7-7h4v3c0 3-2 4-5 4m-3 2v5m-4 2h8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const close='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
function time(milliseconds){if(!Number.isFinite(milliseconds)||milliseconds<=0)return '—';const value=Math.round(milliseconds);return `${Math.floor(value/60000).toString().padStart(2,'0')}:${((value%60000)/1000).toFixed(3).padStart(6,'0')}`;}

export function createAccounts(){
 const mount=document.createElement('div');mount.id='accounts-root';
 // This template is static. Every remotely supplied value uses textContent.
 mount.innerHTML=`
 <section id="account-menu" class="account-menu" aria-label="Account settings" hidden>
  <div id="account-details">
   <strong id="account-name"></strong>
   <button id="account-edit" type="button" aria-label="Edit driver name"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 16-1 5 5-1L21 7l-4-4Zm10-10 4 4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg></button>
  </div>
  <form id="account-name-form" hidden>
   <label for="account-nickname">Driver name</label>
   <input id="account-nickname" type="text" autocomplete="nickname" minlength="2" maxlength="24" required>
   <button class="account-save" type="submit">Save</button>
   <button id="account-cancel" type="button" aria-label="Cancel edit">${close}</button>
  </form>
  <p id="account-message" class="account-message" role="status"></p>
  <footer>
   <a id="account-privacy-link" target="_blank" rel="noopener">Privacy</a>
   <button id="account-sign-out" type="button">Sign out</button>
  </footer>
 </section>
 <dialog id="leaderboard-dialog" class="leaderboard-dialog" aria-labelledby="leaderboard-title">
  <header class="leaderboard-heading"><div><span class="account-eyebrow">THE FASTEST LINE WINS.</span><h2 id="leaderboard-title">LEADERBOARD</h2></div><button class="account-close" type="button" data-board-close aria-label="Close leaderboard">${close}</button></header>
  <div class="leaderboard-track"><div><span class="leaderboard-track-label">TRACK</span><strong id="leaderboard-track-name">Jumper Airlines</strong></div><span id="leaderboard-connection" class="leaderboard-connection">Connecting…</span></div>
  <div class="leaderboard-personal"><div><span id="leaderboard-personal-label">YOUR BEST</span><strong id="leaderboard-personal-time">—</strong></div><div><span>YOUR RANK</span><strong id="leaderboard-personal-rank">—</strong></div><button id="leaderboard-account" type="button">My account</button></div>
  <div class="leaderboard-list-head"><span>RANK / DRIVER</span><span>BEST TIME</span></div>
  <div id="leaderboard-content" class="leaderboard-content" aria-live="polite"><p class="leaderboard-empty">Loading times…</p></div>
  <p id="leaderboard-message" class="account-message" role="status"></p>
  <footer class="leaderboard-footer"><span id="leaderboard-count">Online times only. One best time per driver.</span><button id="leaderboard-refresh" class="account-text-button" type="button">Refresh</button></footer>
 </dialog>`;
 document.body.append(mount);
 const $=id=>document.getElementById(id),account=$('account-menu'),board=$('leaderboard-dialog');
 $('account-privacy-link').href=new URL('privacy.html',accountRoot()).href;
 const actions=document.querySelector('.top-actions');
 const boardButton=document.createElement('button');boardButton.type='button';boardButton.className='account-nav-button';boardButton.setAttribute('aria-label','Leaderboard');boardButton.innerHTML=trophy+'<span>Leaderboard</span>';
 const profileButton=document.createElement('button');
 profileButton.type='button';profileButton.className='account-avatar';
 profileButton.setAttribute('aria-label','My account');
 profileButton.setAttribute('aria-controls',account.id);
 profileButton.setAttribute('aria-expanded','false');
 actions.append(boardButton,profileButton);
 actions.after(account);
 let phase='menu',track=ACCOUNT_TRACK,trackName='Jumper Airlines',localBest=Infinity,busy=false,submissionMessage='',boardGeneration=0;
 const records=driverRecords(client);
 const submissions=raceSubmissions(client,({saving,result,error})=>{
  if(error)submissionMessage=accountError(error);
  else if(saving)submissionMessage='Saving your time…';
  else submissionMessage=result.improved?'New personal best.':'Run saved. Your faster personal best stays on the board.';
  if(board.open){
   $('leaderboard-message').textContent=submissionMessage;
   if(result)void loadBoard();
  }
 });
 const accessChanged=client.onChange;
 client.onChange=()=>{accessChanged();if(client.authorized)renderAccount();};
 const form=$('account-name-form'),nickname=$('account-nickname');
 function renderAccount(){
  renderAvatar(profileButton,client.session?.user,client.profile?.nickname);
  $('account-name').textContent=client.profile?.nickname||'';
  for(const element of account.querySelectorAll('input,button'))element.disabled=busy;
 }
 function editName(editing){
  form.hidden=!editing;$('account-details').hidden=editing;
  $('account-message').textContent='';
  if(editing){nickname.value=client.profile.nickname;nickname.focus();nickname.select();}
 }
 function closeAccount(){
  account.hidden=true;profileButton.setAttribute('aria-expanded','false');
 }
 function showAccount(){
  if(phase!=='menu')return;
  board.close();renderAccount();editName(false);
  account.hidden=false;profileButton.setAttribute('aria-expanded','true');
  profileButton.focus({preventScroll:true});
 }
 function outside(event){
  if(!account.hidden&&!account.contains(event.target)&&!profileButton.contains(event.target))closeAccount();
 }
 document.addEventListener('pointerdown',outside);
 document.addEventListener('focusin',outside);
 document.addEventListener('keydown',event=>{
  if(account.hidden||event.key!=='Escape')return;
  event.stopPropagation();event.preventDefault();
  if(!form.hidden&&!busy){editName(false);$('account-edit').focus();}
  else{closeAccount();profileButton.focus();}
 });
 let restoreMine=()=>{};
 function renderPersonal(mine=null){
  const localMs=Math.round(localBest*1000);
  const useLocal=Number.isFinite(localMs)&&(!mine||localMs<mine.time_ms);
  $('leaderboard-personal-label').textContent=useLocal?'YOUR LOCAL BEST':'YOUR BEST';
  $('leaderboard-personal-time').textContent=time(useLocal?localMs:mine?.time_ms);
  $('leaderboard-personal-rank').textContent=mine?'#'+mine.position:'—';
 }
 function emptyBoard(text){const p=document.createElement('p');p.className='leaderboard-empty';p.textContent=text;$('leaderboard-content').replaceChildren(p);}
 async function loadBoard(){
  const generation=++boardGeneration,user=client.session?.user?.id;
  renderPersonal();$('leaderboard-track-name').textContent=trackName;
  $('leaderboard-message').textContent=submissionMessage;
  if(track!==ACCOUNT_TRACK){$('leaderboard-connection').textContent='Local track';emptyBoard('This track does not have an online leaderboard.');return;}
  $('leaderboard-refresh').disabled=true;$('leaderboard-connection').textContent='Updating…';emptyBoard('Loading times…');
  try{
   const data=await client.board();
   if(generation!==boardGeneration||user!==client.session?.user?.id)return;
   $('leaderboard-connection').textContent=client.preview?'Local preview':'Online';restoreMine(data.mine);renderPersonal(data.mine);
   const fragment=document.createDocumentFragment();
   for(const entry of data.entries||[]){
    const row=document.createElement('div');row.className='leaderboard-row'+(entry.is_me?' leaderboard-row-me':'');
    const rank=document.createElement('span');rank.className='leaderboard-rank';rank.textContent=String(entry.position).padStart(2,'0');
    const name=document.createElement('strong');name.className='leaderboard-driver';name.textContent=entry.nickname;
    if(entry.is_me){const you=document.createElement('small');you.textContent='YOU';name.append(you);}
    const score=document.createElement('span');score.className='leaderboard-time';score.textContent=time(entry.time_ms);
    row.append(rank,name,score);fragment.append(row);
   }
   if(data.entries?.length)$('leaderboard-content').replaceChildren(fragment);else emptyBoard('No times yet. Be the first to finish a signed-in run.');
   $('leaderboard-count').textContent=`${Number(data.total)||0} drivers · Best 50 · Current track & handling`;
  }catch(error){if(generation!==boardGeneration||user!==client.session?.user?.id)return;$('leaderboard-connection').textContent='Offline';emptyBoard('Could not load ranked times. Your saved personal best is available on this device.');$('leaderboard-message').textContent=accountError(error);}
  finally{if(generation===boardGeneration)$('leaderboard-refresh').disabled=false;}
 }
 function showBoard(){if(phase!=='menu')return;closeAccount();if(!board.open)board.showModal();void loadBoard();}
 boardButton.addEventListener('click',showBoard);
 profileButton.addEventListener('click',()=>account.hidden?showAccount():closeAccount());
 $('leaderboard-account').addEventListener('click',showAccount);
 $('leaderboard-refresh').addEventListener('click',()=>void loadBoard());
 board.querySelector('[data-board-close]').addEventListener('click',()=>board.close());
 board.addEventListener('click',event=>{
  if(event.target!==board)return;
  const box=board.getBoundingClientRect();
  if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)board.close();
 });
 $('account-edit').addEventListener('click',()=>editName(true));
 $('account-cancel').addEventListener('click',()=>{editName(false);$('account-edit').focus();});
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  if(busy)return;
  busy=true;renderAccount();$('account-message').textContent='';
  try{await client.setNickname(nickname.value);editName(false);}
  catch(error){$('account-message').textContent=accountError(error);}
  finally{
   busy=false;renderAccount();
   if(!account.hidden)(form.hidden?$('account-edit'):nickname).focus();
  }
 });
 $('account-sign-out').addEventListener('click',()=>{
  if(busy)return;
  submissions.cancel();boardGeneration++;
  void client.signOut().finally(leaveGame);
 });
 renderAccount();
 return {
  records,
  isOpen:()=>!account.hidden||board.open,
  setPhase(value){phase=value;if(value!=='menu'){closeAccount();board.close();}},
  setTrack(file,name,best,onRestore){
   track=file;trackName=name;localBest=best;submissions.cancel();
   restoreMine=onRestore;
   const generation=++boardGeneration;
   if(track===ACCOUNT_TRACK){
    // Even a player outside the public top 50 has a separate "mine" result.
    client.board(ACCOUNT_RULES,1).then(data=>{
     if(generation===boardGeneration)restoreMine(data.mine);
    }).catch(()=>{/* The driver's own cached time remains available offline. */});
   }
  },
  setLocalBest(best){localBest=best;},
  prepareRun(){
   submissionMessage='';
   if(track===ACCOUNT_TRACK)submissions.begin();
  },
  checkpoint:submissions.checkpoint,
  finish:submissions.finish
 };
}
