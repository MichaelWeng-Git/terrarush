import {createLeaderboard} from './leaderboard.js';
import {createGarage} from './garage.js';
import {driverRecords,personalProgress,raceSubmissions} from './driver-records.js';
import {renderAvatar} from './account-avatar.js';
import {gameAccount as client,logOut} from './game-access.js';
import {RANKED_TRACKS,trackRules} from './ranked-tracks.js';
import {ACCOUNT_TRACK,accountError,accountRoot} from './account-client.js';

const trophy='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3h8v5c0 4-2 6-4 6s-4-2-4-6V3Zm0 2H4v3c0 3 2 4 5 4m7-7h4v3c0 3-2 4-5 4m-3 2v5m-4 2h8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const close='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
export function createAccounts({practice=false}={}){
 const mount=document.createElement('div');mount.id='accounts-root';
 // This template is static. Every remotely supplied value uses textContent.
 mount.innerHTML=`
 <section id="account-menu" class="account-menu" aria-label="Account settings" hidden>
  <div id="account-details">
   <strong id="account-name"></strong>
   <button id="account-edit" type="button" aria-label="Change name" title="Change name"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 16-1 5 5-1L21 7l-4-4Zm10-10 4 4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg></button>
  </div>
  <form id="account-name-form" hidden>
   <label for="account-nickname">Driver name</label>
   <input id="account-nickname" type="text" autocomplete="nickname" required>
   <button class="account-save" type="submit">Save</button>
   <button id="account-cancel" type="button" aria-label="Cancel edit">${close}</button>
  </form>
  <p id="account-message" class="account-message" role="status"></p>
  <footer>
   <a id="account-privacy-link" target="_blank" rel="noopener">Privacy</a>
   <button id="account-sign-out" type="button" aria-haspopup="dialog">Log out</button>
  </footer>
 </section>
 <dialog id="logout-confirmation" aria-labelledby="logout-question">
  <h2 id="logout-question">Are you sure you want to log out?</h2>
  <div>
   <button id="logout-yes" type="button">Yes</button>
   <button id="logout-no" type="button" autofocus>No</button>
  </div>
 </dialog>`;
 document.body.append(mount);
 const $=id=>document.getElementById(id),account=$('account-menu'),logout=$('logout-confirmation');
 $('account-privacy-link').href=new URL('privacy.html',accountRoot()).href;
 const actions=document.querySelector('.top-actions');
 const boardButton=document.createElement('button');boardButton.type='button';boardButton.className='account-nav-button';boardButton.setAttribute('aria-label','Leaderboard');boardButton.innerHTML=trophy+'<span>Leaderboard</span>';
 const profileButton=document.createElement('button');
 profileButton.type='button';profileButton.className='account-avatar';
 profileButton.setAttribute('aria-label','My account');
 profileButton.setAttribute('aria-controls',account.id);
 profileButton.setAttribute('aria-expanded','false');
 const garage=createGarage(mount,client);
 actions.append(garage.button,boardButton,profileButton);
 actions.after(account);
 let phase='menu',track=ACCOUNT_TRACK,trackName='Jumper Airlines',localBest=Infinity,busy=false,trackGeneration=0;
 const board=createLeaderboard(mount,{
  tracks:RANKED_TRACKS,
  getTrack:()=>({file:track,name:trackName}),
  getPlayerId:()=>client.session?.user?.id,
  readDistance:garage.readDistance,
  readTimes:rules=>client.board(rules),
  onRestore:mine=>restoreMine(mine)
 });
 const records=driverRecords(client);
 const submissions=raceSubmissions(client,({result,distanceSaved})=>{
  if(distanceSaved)garage.refresh();
  if(board.byDistance?distanceSaved:result)board.refresh();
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
 let restoreMine=()=>{},progressState=null;
 const saveStatus=document.createElement('span');
 saveStatus.className='finish-save-status';saveStatus.setAttribute('role','status');
 $('finish-actions').append(saveStatus);
 const menuStatus=document.createElement('span');
 menuStatus.className='menu-save-status';menuStatus.setAttribute('role','status');
 document.querySelector('.menu-links').append(menuStatus);
 // One personal-best queue per ruleset. Switching cards must not abandon a
 // completed finish or put a late reply on the currently selected course.
 const progressByTrack=new Map();
 function stopProgress(){for(const progress of progressByTrack.values())progress.stop();}
 function checkingBest(pending){
  for(const card of document.querySelectorAll('.track-card')){
   card.classList.toggle('checking-best',pending&&card.dataset.track===track);
  }
 }
 function displayProgress({state,pending}){
  progressState=state;
  const unsynced=state==='offline'&&Number.isFinite(pending);
  saveStatus.textContent=unsynced?'Not synced yet. Retrying…':'';
  menuStatus.textContent=unsynced?'Time pending sync. Retrying…':
   state==='offline'?'Offline. Retrying…':state==='syncing'&&!Number.isFinite(localBest)?'Checking best…':'';
  checkingBest(state!=='ready'&&!Number.isFinite(localBest));
 }
 function refreshBest(){
  if(practice)return;
  for(const progress of progressByTrack.values())void progress.sync();
  void submissions.retry();
 }
 addEventListener('online',refreshBest);
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden)void submissions.flushDistance();
  else if(phase==='menu'){refreshBest();board.refresh();}
 });
 addEventListener('pagehide',submissions.flushDistance);
 addEventListener('pagehide',stopProgress,{once:true});
 function showBoard(){
  if(phase!=='menu')return;
  closeAccount();board.show();if(!practice)void submissions.retry();
 }
 boardButton.setAttribute('aria-haspopup','dialog');
 garage.button.addEventListener('click',()=>{
  if(phase!=='menu')return;
  closeAccount();board.close();void garage.show();
 });
 boardButton.addEventListener('click',showBoard);
 profileButton.addEventListener('click',()=>account.hidden?showAccount():closeAccount());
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
  if(busy||logout.open)return;
  closeAccount();
  profileButton.focus({preventScroll:true});
  logout.showModal();
 });
 logout.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
 $('logout-no').addEventListener('click',()=>{if(!busy)logout.close();});
 $('logout-yes').addEventListener('click',()=>{
  if(busy||!logout.open)return;
  busy=true;
  // Leave the modal in place until navigation so the menu cannot flash back.
  stopProgress();submissions.cancel();board.close();
  logOut();
 });
 renderAccount();
 return {
  records,
  bindCar(car){
   garage.bindCar(car);
   if(client.preview&&location.hash==='#garage')void garage.show();
  },
  isOpen:()=>!account.hidden||board.open||logout.open||garage.open,
  setPhase(value){
   if(phase==='racing'&&value!=='racing')void submissions.flushDistance();
   phase=value;
   if(value!=='menu'){closeAccount();board.close();logout.close();garage.close();}
   else if(progressState==='offline')refreshBest();
  },
  setTrack(file,name,best,onRestore){
   track=file;trackName=name;localBest=best;submissions.cancel();
   // Practice has a separate local best and no ranked time or distance ticket.
   restoreMine=practice?()=>{}:mine=>onRestore(file,mine);
   checkingBest(false);menuStatus.textContent=practice?'Practice · Local only':'';
   const generation=++trackGeneration;
   progressState=null;
   const rules=trackRules(file);
   if(rules&&!practice){
    if(!progressByTrack.size)for(const course of RANKED_TRACKS){
     progressByTrack.set(course.file,personalProgress(client,status=>{
      const known=Math.min(status.cloud,status.pending);
      if(Number.isFinite(known))onRestore(course.file,{time_ms:known});
      if(course.file===track)displayProgress(status);
     },course.rules));
    }
    refreshBest();
    // Prepare the top ten with the lobby's existing request for the player's result.
    board.preloadTimes(rules).then(data=>{
     if(data&&generation===trackGeneration&&client.authorized)restoreMine(data.mine);
    }).catch(()=>{/* The driver's own cached time remains available offline. */});
   }
  },
  setLocalBest(best){
   localBest=best;
   if(Number.isFinite(best))checkingBest(false);
  },
  prepareRun(){
   saveStatus.textContent='';
   if(practice)return;
   const rules=trackRules(track);if(rules)submissions.begin(rules);
  },
  driveStep:submissions.driveStep,
  checkpoint:submissions.checkpoint,
  finish(run){
   void progressByTrack.get(track)?.finish(run);
   return submissions.finish(run);
  }
 };
}
