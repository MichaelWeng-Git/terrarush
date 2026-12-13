import {AccountClient,ACCOUNT_RULES,ACCOUNT_TRACK,accountError,accountRoot} from './account-client.js';

const trophy='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3h8v5c0 4-2 6-4 6s-4-2-4-6V3Zm0 2H4v3c0 3 2 4 5 4m7-7h4v3c0 3-2 4-5 4m-3 2v5m-4 2h8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const person='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M5 21v-2a7 7 0 0 1 14 0v2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';
const close='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
const google='<svg class="google-g" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M21.6 12.23c0-.71-.06-1.39-.18-2.05H12v3.88h5.38a4.6 4.6 0 0 1-2 3.02v2.51h3.24c1.9-1.75 2.98-4.33 2.98-7.36Z"/><path fill="#34A853" d="M12 22c2.7 0 4.96-.9 6.62-2.41l-3.24-2.51c-.9.6-2.05.97-3.38.97-2.6 0-4.8-1.76-5.59-4.12H3.07v2.59A10 10 0 0 0 12 22Z"/><path fill="#FBBC05" d="M6.41 13.93a6 6 0 0 1 0-3.86V7.48H3.07a10 10 0 0 0 0 9.04l3.34-2.59Z"/><path fill="#EA4335" d="M12 5.95c1.47 0 2.79.51 3.83 1.52l2.87-2.87A9.62 9.62 0 0 0 12 2a10 10 0 0 0-8.93 5.48l3.34 2.59A5.99 5.99 0 0 1 12 5.95Z"/></svg>';
function time(milliseconds){if(!Number.isFinite(milliseconds)||milliseconds<=0)return '—';const value=Math.round(milliseconds);return `${Math.floor(value/60000).toString().padStart(2,'0')}:${((value%60000)/1000).toFixed(3).padStart(6,'0')}`;}

export function createAccounts(){
 const mount=document.createElement('div');mount.id='accounts-root';
 // This template is static. Every remotely supplied value uses textContent.
 mount.innerHTML=`
 <dialog id="account-dialog" class="account-dialog" aria-labelledby="account-title" aria-describedby="account-intro">
  <div class="account-layout">
   <aside class="account-story" aria-hidden="true">
    <span class="account-wordmark"><svg viewBox="0 0 26 24"><path d="M3 19 11 5h4L7 19Zm8 0L19 5h4l-8 14Z" fill="currentColor"/></svg>TERRARUSH</span>
    <div class="account-story-copy"><span class="account-eyebrow">THE NEXT RUN IS YOURS.</span><strong>FIND<br>YOUR LINE.</strong><p>One more corner.<br>One more personal best.</p></div>
    <svg class="account-track-art" viewBox="0 0 400 420" preserveAspectRatio="xMidYMax slice">
     <g class="account-contours"><path d="M-60 328C5 258 43 366 113 303s82-31 155-85 99-10 185-93M-60 348C6 278 43 386 122 323s85-31 155-85 100-10 185-93M-60 368C6 298 42 406 131 343s88-31 155-85 101-10 185-93M-60 388C6 318 42 426 140 363s91-31 155-85 102-10 185-93M-60 408C6 338 42 446 149 383s94-31 155-85 103-10 185-93M-60 428C6 358 42 466 158 403s97-31 155-85 104-10 185-93"/></g>
     <path class="account-road-edge" d="M-30 378h121c44 0 30-65 77-65h109c51 0 54-55 14-70l-54-19c-49-17-22-75 21-64l167 43"/>
     <path class="account-road" d="M-30 378h121c44 0 30-65 77-65h109c51 0 54-55 14-70l-54-19c-49-17-22-75 21-64l167 43"/>
     <circle class="account-route-marker" cx="168" cy="313" r="6"/>
    </svg>
    <div class="account-story-footer"><span class="account-footer-rule"></span><span>YOUR NAME.<br>YOUR PLACE ON THE BOARD.</span></div>
   </aside>
   <section class="account-form-side">
    <button class="account-close" type="button" data-account-close aria-label="Close account">${close}</button>
    <div id="account-signed-out">
     <span class="account-eyebrow">DRIVER SIGN-IN</span><h2 id="account-title" tabindex="-1">JOIN THE GRID.</h2>
     <p id="account-intro" class="account-intro">Save your best times. Make your name on the leaderboard.</p>
     <div id="account-login-options">
      <button id="account-google" class="account-google" type="button">${google}<span>Continue with Google</span></button>
      <div id="account-email-section" hidden>
       <div id="account-login-divider" class="account-divider"><span>or use your email</span></div>
       <form id="account-email-form"><label for="account-email">Email address</label><input id="account-email" type="email" autocomplete="email" autocapitalize="none" spellcheck="false" placeholder="you@example.com" maxlength="254" required><button class="account-primary" type="submit">Send sign-in code <span aria-hidden="true">→</span></button></form>
      </div>
     </div>
     <form id="account-code-form" hidden><label for="account-code">6-digit email code</label><p id="account-code-note" class="account-small"></p><input id="account-code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" aria-describedby="account-code-note" required placeholder="000000"><button class="account-primary" type="submit">Verify &amp; sign in <span aria-hidden="true">→</span></button><button id="account-change-email" class="account-text-button" type="button">Use a different email</button></form>
     <p class="account-privacy"><svg viewBox="0 0 16 18" aria-hidden="true"><rect x="2.5" y="7.5" width="11" height="9" rx="2"/><path d="M5 7.5V5a3 3 0 0 1 6 0v2.5M8 11v2"/></svg><span>Only your driver name and times are public.<br>Your email stays private.</span></p>
    </div>
    <div id="account-signed-in" hidden>
     <span class="account-eyebrow">DRIVER ACCOUNT</span><h2 id="account-profile-title" tabindex="-1">YOUR NEXT BEST.</h2><p id="account-profile-intro" class="account-intro">Choose the name other drivers will see.</p>
     <form id="account-name-form"><label for="account-nickname">Driver name</label><input id="account-nickname" type="text" autocomplete="nickname" minlength="2" maxlength="24" aria-describedby="account-name-hint" required><p id="account-name-hint" class="account-small">2–24 characters. Letters, numbers, spaces, . _ -</p><button class="account-primary" type="submit">Save driver name <span aria-hidden="true">→</span></button></form>
     <button id="account-sign-out" type="button" class="account-text-button">Sign out</button>
    </div>
    <p id="account-message" class="account-message" role="status" aria-live="polite"></p>
    <a id="account-privacy-link" class="account-small" target="_blank" rel="noopener">Privacy &amp; your data</a>
    <button class="account-guest" type="button" data-account-close><span class="account-guest-copy"><strong id="account-guest-label">Continue as guest</strong><small id="account-guest-hint">Jump in. No account needed.</small></span><span class="account-guest-arrow" aria-hidden="true">↗</span></button>
   </section>
  </div>
 </dialog>
 <dialog id="leaderboard-dialog" class="leaderboard-dialog" aria-labelledby="leaderboard-title">
  <header class="leaderboard-heading"><div><span class="account-eyebrow">THE FASTEST LINE WINS.</span><h2 id="leaderboard-title">LEADERBOARD</h2></div><button class="account-close" type="button" data-board-close aria-label="Close leaderboard">${close}</button></header>
  <div class="leaderboard-track"><div><span class="leaderboard-track-label">TRACK</span><strong id="leaderboard-track-name">Jumper Airlines</strong></div><span id="leaderboard-connection" class="leaderboard-connection">Connecting…</span></div>
  <div class="leaderboard-personal"><div><span id="leaderboard-personal-label">THIS BROWSER</span><strong id="leaderboard-personal-time">—</strong></div><div><span>YOUR ONLINE RANK</span><strong id="leaderboard-personal-rank">—</strong></div><button id="leaderboard-account" type="button">Sign in</button></div>
  <div class="leaderboard-list-head"><span>RANK / DRIVER</span><span>BEST TIME</span></div>
  <div id="leaderboard-content" class="leaderboard-content" aria-live="polite"><p class="leaderboard-empty">Loading times…</p></div>
  <p id="leaderboard-message" class="account-message" role="status"></p>
  <footer class="leaderboard-footer"><span id="leaderboard-count">Online times only. One best time per driver.</span><button id="leaderboard-refresh" class="account-text-button" type="button">Refresh</button></footer>
 </dialog>`;
 document.body.append(mount);
 const $=id=>document.getElementById(id),account=$('account-dialog'),board=$('leaderboard-dialog');
 $('account-privacy-link').href=new URL('privacy.html',accountRoot()).href;
 const actions=document.querySelector('.top-actions');
 const boardButton=document.createElement('button');boardButton.type='button';boardButton.className='account-nav-button';boardButton.setAttribute('aria-label','Leaderboard');boardButton.innerHTML=trophy+'<span>Leaderboard</span>';
 const loginButton=document.createElement('button');loginButton.type='button';loginButton.className='account-nav-button account-nav-login';loginButton.innerHTML=person+'<span>Sign in</span>';
 actions.prepend(boardButton,loginButton);
 let phase='menu',track=ACCOUNT_TRACK,trackName='Jumper Airlines',localBest=Infinity,busy=false,email='',loading=true,onlineError='',run=null,runGeneration=0,runQueue=Promise.resolve(),submissionMessage='',boardGeneration=0;
 const client=new AccountClient({onChange:()=>renderAccount()});
 function message(text,error=false){$('account-message').textContent=text;$('account-message').dataset.error=String(error);}
 function renderAccount(){
  const signed=Boolean(client.session?.user),providers=client.config?.providers||['google','email'];
  loginButton.querySelector('span').textContent=signed?(client.profile?.nickname||'My account'):'Sign in';loginButton.title=signed?'Your driver account':'Sign in';
  loginButton.setAttribute('aria-label',signed?'My account':'Sign in');
  $('account-signed-out').hidden=signed;$('account-signed-in').hidden=!signed;
  $('account-google').hidden=!providers.includes('google');$('account-email-section').hidden=!providers.includes('email');
  $('account-login-divider').hidden=!providers.includes('google');
  $('account-google').disabled=busy||loading||!client.config;
  for(const element of mount.querySelectorAll('form button,form input'))element.disabled=busy||loading||!client.config;
  $('account-sign-out').disabled=busy;
  if(signed&&!busy&&document.activeElement!==$('account-nickname'))$('account-nickname').value=client.profile?.nickname||'';
  account.setAttribute('aria-labelledby',signed?'account-profile-title':'account-title');
  account.setAttribute('aria-describedby',signed?'account-profile-intro':'account-intro');
  $('account-title').textContent=$('account-code-form').hidden?'JOIN THE GRID.':'CHECK YOUR EMAIL.';
  $('account-intro').textContent=$('account-code-form').hidden?'Save your best times. Make your name on the leaderboard.':'Enter your sign-in code to get back on track.';
  $('account-guest-label').textContent=signed?'Back to racing':'Continue as guest';$('account-guest-hint').hidden=signed;
  $('leaderboard-account').textContent=signed?'My account':'Sign in';
 }
 function showAccount(){
  if(!['menu','finished'].includes(phase))return;
  board.close();renderAccount();message(loading?'Connecting…':onlineError||(!client.config?'Online accounts are not available yet. You can keep racing as a guest.':''),Boolean(onlineError));
  if(!account.open){account.showModal();$(client.session?.user?'account-profile-title':'account-title').focus({preventScroll:true});}
 }
 function closeAccount(){account.close();}
 function closeBoard(){board.close();}
 function renderPersonal(mine=null){
  $('leaderboard-personal-label').textContent=mine?'YOUR ONLINE BEST':'THIS BROWSER';
  $('leaderboard-personal-time').textContent=time(mine?.time_ms??(Number.isFinite(localBest)?localBest*1000:NaN));
  $('leaderboard-personal-rank').textContent=mine?'#'+mine.position:'—';
 }
 function emptyBoard(text){const p=document.createElement('p');p.className='leaderboard-empty';p.textContent=text;$('leaderboard-content').replaceChildren(p);}
 async function loadBoard(){
  const generation=++boardGeneration,user=client.session?.user?.id;
  renderPersonal();$('leaderboard-track-name').textContent=trackName;
  $('leaderboard-message').textContent=submissionMessage;
  if(loading){$('leaderboard-connection').textContent='Connecting…';emptyBoard('Connecting to online times…');return;}
  if(!client.config){$('leaderboard-connection').textContent='Offline';emptyBoard('The online leaderboard is not available yet. Keep racing — your personal best is saved in this browser.');$('leaderboard-count').textContent='No online results have been loaded.';return;}
  if(track!==ACCOUNT_TRACK){$('leaderboard-connection').textContent='Local track';emptyBoard('This track does not have an online leaderboard.');return;}
  $('leaderboard-refresh').disabled=true;$('leaderboard-connection').textContent='Updating…';emptyBoard('Loading times…');
  try{
   const data=await client.board();
   if(generation!==boardGeneration||user!==client.session?.user?.id)return;
   $('leaderboard-connection').textContent='Online';renderPersonal(data.mine);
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
  }catch(error){if(generation!==boardGeneration||user!==client.session?.user?.id)return;$('leaderboard-connection').textContent='Offline';emptyBoard('Could not load online times. Your browser best is still available above.');$('leaderboard-message').textContent=accountError(error);}
  finally{if(generation===boardGeneration)$('leaderboard-refresh').disabled=false;}
 }
 function showBoard(){if(!['menu','finished'].includes(phase))return;account.close();if(!board.open)board.showModal();void loadBoard();}
 async function task(work,success){
  if(busy)return;busy=true;renderAccount();message('');
  try{await work();if(success)message(success);}
  catch(error){message(accountError(error),true);}
  finally{busy=false;renderAccount();}
 }
 boardButton.addEventListener('click',showBoard);loginButton.addEventListener('click',showAccount);$('leaderboard-account').addEventListener('click',showAccount);$('leaderboard-refresh').addEventListener('click',()=>void loadBoard());
 for(const button of mount.querySelectorAll('[data-account-close]'))button.addEventListener('click',closeAccount);
 for(const button of mount.querySelectorAll('[data-board-close]'))button.addEventListener('click',closeBoard);
 for(const dialog of [account,board])dialog.addEventListener('click',event=>{if(event.target===dialog){const box=dialog.getBoundingClientRect();if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)dialog.close();}});
 $('account-google').addEventListener('click',()=>void task(()=>client.signInGoogle()));
 $('account-email-form').addEventListener('submit',event=>{event.preventDefault();email=$('account-email').value.trim().toLowerCase();void task(async()=>{
  await client.sendEmailCode(email);$('account-login-options').hidden=true;$('account-code-form').hidden=false;$('account-code-note').textContent='We sent a sign-in code to '+email+'.';$('account-code').value='';
 },'Check your email for the sign-in code.').then(()=>{if(!$('account-code-form').hidden)$('account-code').focus();});});
 $('account-code-form').addEventListener('submit',event=>{event.preventDefault();void task(async()=>{await client.verifyEmailCode(email,$('account-code').value.trim());$('account-code-form').hidden=true;$('account-login-options').hidden=false;},'Signed in. Choose your driver name, then start a new run.');});
 $('account-change-email').addEventListener('click',()=>{$('account-code-form').hidden=true;$('account-login-options').hidden=false;message('');renderAccount();$('account-email').focus();});
 $('account-name-form').addEventListener('submit',event=>{event.preventDefault();const nickname=$('account-nickname').value;void task(()=>client.setNickname(nickname),'Driver name saved. See you on the leaderboard.');});
 $('account-sign-out').addEventListener('click',()=>void task(async()=>{runGeneration++;boardGeneration++;run=null;renderPersonal();await client.signOut();},'Signed out. You can keep playing as a guest.'));
 // Login changes in another tab never grant a run ticket to the wrong session.
 addEventListener('storage',event=>{if(event.key===client.storageKey){
  const previousUser=client.session?.user?.id;
  void client.syncFromStorage().then(()=>{if(previousUser!==client.session?.user?.id){runGeneration++;boardGeneration++;run=null;if(board.open)void loadBoard();}}).catch(()=>{});
 }});
 const initialized=client.init().catch(error=>{onlineError=accountError(error);}).finally(()=>{loading=false;renderAccount();if(account.open)message(onlineError||(!client.config?'Online accounts are not available yet. You can keep racing as a guest.':''),Boolean(onlineError));if(board.open)void loadBoard();});
 renderAccount();
 return {
  isOpen:()=>account.open||board.open,
  setPhase(value){phase=value;if(!['menu','finished'].includes(value)){account.close();board.close();}},
  setTrack(file,name,best){track=file;trackName=name;localBest=best;runGeneration++;run=null;},
  setLocalBest(best){localBest=best;},
  prepareRun(){
   const generation=++runGeneration;run=null;submissionMessage='';
   if(!client.session?.user||!client.config||track!==ACCOUNT_TRACK)return;
   runQueue=initialized.then(()=>client.beginRun()).then(ticket=>{if(generation===runGeneration)run=ticket.id;}).catch(error=>{if(generation===runGeneration)submissionMessage=accountError(error);});
  },
  checkpoint(index,elapsed){
   const generation=runGeneration;
   runQueue=runQueue.then(async()=>{if(generation===runGeneration&&run)await client.checkpoint(run,index,Math.round(elapsed*1000));}).catch(error=>{if(generation===runGeneration){run=null;submissionMessage=accountError(error);}});
  },
  finish({elapsed,resets,diagnostic=false}){
   if(diagnostic){runGeneration++;run=null;return;}
   const generation=runGeneration;
   if(!client.session?.user){submissionMessage='Guest run saved in this browser. Sign in before a new run to join the online board.';return;}
   runQueue=runQueue.then(async()=>{
    if(generation!==runGeneration||!run)return;
    submissionMessage='Saving your online time…';const result=await client.submit(run,Math.round(elapsed*1000),resets);
    if(generation!==runGeneration)return;
    run=null;
    submissionMessage=result.improved?'New online personal best. Your place is on the board.':'Run saved. Your faster personal best stays on the board.';
    if(board.open)void loadBoard();
   }).catch(error=>{if(generation===runGeneration){run=null;submissionMessage=accountError(error);}});
  }
 };
}
