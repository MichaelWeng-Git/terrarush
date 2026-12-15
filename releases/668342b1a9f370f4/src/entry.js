import {drawSuccess} from './entry-success.js';
import {gameAccount as client} from './game-access.js';
import {prepareMenu} from './entry-game.js';
import {accountError,accountRoot} from './account-client.js';
import {entryState,createShuffleBag,LOGIN_COMPLETE_MS} from './entry-flow.js';
import {selectedFilms} from './entry-clips.js';

const $=id=>document.getElementById(id);
const lifecycle=new AbortController(),{signal}=lifecycle;
const clips=selectedFilms();
const query=new URLSearchParams(location.search);
const hasCallback=query.has('code')||query.has('error')||/access_token=|error=/.test(location.hash);
const game=new URL('../play.html',import.meta.url).href;
let screen='loading',busy=false,serviceError='',successTimer=null;
$('entry-about').href=new URL('about.html',accountRoot()).href;
$('entry-privacy').href=new URL('privacy.html',accountRoot()).href;
drawSuccess($('success'));

function films(){
 const videos=[...document.querySelectorAll('.film video')],button=$('film-toggle'),bag=createShuffleBag(clips);
 const reduced=matchMedia('(prefers-reduced-motion:reduce)'),failed=new Set();
 let active=-1,suspended=true,userPaused=reduced.matches||Boolean(navigator.connection?.saveData),transitioning=false,transitionTimer=null;
 let first=bag.next();
 function identify(clip){
  $('film-name').textContent=clip.map;
  $('film-poster').src=clip.poster;
 }
 identify(first);
 function pauseAll(){for(const video of videos)video.pause();}
 function updateButton(){button.setAttribute('aria-label',userPaused?'Play background':'Pause background');button.innerHTML=userPaused?'<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 3 17 10 5 17Z" fill="currentColor"/></svg>':'<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 4v12M14 4v12" stroke="currentColor" stroke-width="3"/></svg>';}
 async function next(){
  if(transitioning||suspended||userPaused||document.hidden||failed.size===clips.length)return;
  transitioning=true;const previous=active,index=active===0?1:0,video=videos[index];let clip=first||bag.next();first=null;for(let i=0;failed.has(clip.id)&&i<clips.length*2;i++)clip=bag.next();
  video.dataset.clip=clip.id;video.src=clip.src;video.muted=true;video.playsInline=true;
  try{
   await video.play();
   if(suspended||userPaused||document.hidden){video.pause();transitioning=false;return;}
   // Fade the new film over an opaque outgoing frame. The poster never
   // shows through in the middle of a dissolve.
   video.style.zIndex='2';
   if(previous>=0)videos[previous].style.zIndex='1';
   video.classList.add('active');active=index;$('film-name').textContent=clip.map;
   transitionTimer=setTimeout(()=>{
    if(previous>=0){
     const old=videos[previous];old.classList.remove('active');old.pause();old.removeAttribute('src');old.load();
    }
    transitioning=false;
   },810);
  }catch(error){transitioning=false;if(error.name==='NotAllowedError'){userPaused=true;updateButton();}else{failed.add(clip.id);if(failed.size<clips.length)void next();else button.hidden=true;}}
 }
 for(const video of videos){video.addEventListener('timeupdate',()=>{if(video===videos[active]&&video.duration-video.currentTime<.85)void next();});video.addEventListener('ended',()=>{if(video===videos[active])void next();});}
 function resume(){if(suspended||userPaused||document.hidden)return;if(active>=0&&videos[active].currentTime<videos[active].duration-.85)void videos[active].play().catch(()=>{});else void next();}
 updateButton();
 button.onclick=()=>{userPaused=!userPaused;updateButton();userPaused?pauseAll():resume();};
 document.addEventListener('visibilitychange',()=>document.hidden?pauseAll():resume(),{signal});
 reduced.addEventListener('change',()=>{userPaused=reduced.matches;updateButton();userPaused?pauseAll():resume();},{signal});
 signal.addEventListener('abort',()=>{suspended=true;clearTimeout(transitionTimer);pauseAll();for(const video of videos){video.removeAttribute('src');video.load();}},{once:true});
 return {setScreen(value){suspended=value!=='landing';suspended?pauseAll():resume();}};
}
let film=films();
// A return from Log out is still checked by client.init() below.
const returning=document.body.classList.contains('signed-out');
if(returning){
 history.replaceState(null,'',location.pathname);
 // Do not keep the screen dark while waiting for the account service. The
 // public landing can render independently. Google stays disabled until ready.
 void Promise.race([
  Promise.allSettled([document.fonts.load('40px Anton'),$('film-poster').decode()]),
  new Promise(resolve=>setTimeout(resolve,1000))
 ]).then(()=>{
  if(!signal.aborted&&screen==='loading'&&!client.authorized)show('landing');
 });
}
signal.addEventListener('abort',()=>{film=null;},{once:true});
async function enterMenu(delay){
 // A slow or missing asset can still use the guarded standalone page.
 const prepared=prepareMenu(game).catch(()=>null);
 if(delay)await new Promise(resolve=>{successTimer=setTimeout(resolve,delay);});
 if(signal.aborted)return;
 const mount=await Promise.race([prepared,new Promise(resolve=>setTimeout(()=>resolve(null),1200))]);
 if(signal.aborted)return;
 if(!client.authorized){location.replace(accountRoot().href);return;}
 if(!mount){location.replace(game);return;}
 lifecycle.abort();
 try{await mount();}catch{location.replace(game);}
}
function show(value){
 if(value!=='landing')document.body.classList.remove('signed-out');
 clearTimeout(successTimer);screen=value;document.body.dataset.screen=value;for(const id of ['landing','auth','success'])$(id).hidden=id!==value;film.setScreen(value);
 if(value==='auth')$('auth-title').focus({preventScroll:true});
 if(value==='success'){$('success-title').focus({preventScroll:true});void enterMenu(LOGIN_COMPLETE_MS);}
}
function setBusy(value){
 busy=value;
 const naming=client.needsDriverName;
 $('auth-back').disabled=value;
 const available=client.config?.providers.includes('google');
 const retry=!available&&Boolean(serviceError);
 $('entry-google').disabled=value||naming||(!available&&!retry);
 $('entry-google').querySelector('svg').style.display=retry?'none':'';
 $('entry-google').querySelector('span').textContent=retry?'Retry connection':'Continue with Google';
 $('driver-name').disabled=$('save-driver').disabled=value||!naming;
 $('auth-content').setAttribute('aria-busy',String(value));
}
function openAuth(message=serviceError){
 const naming=client.needsDriverName;
 $('auth-title').textContent=naming?'DRIVER NAME':'WELCOME';
 $('sign-in-title').hidden=$('entry-google').hidden=naming;
 $('driver-name').hidden=$('save-driver').hidden=!naming;
 $('driver-name').value='';
 $('auth-status').textContent=message;
 setBusy(false);
 show('auth');
 if(naming)$('driver-name').focus({preventScroll:true});
}
$('entry-play').onclick=()=>openAuth();
function back(){
 if(busy)return;
 if(client.needsDriverName){
  client.cancelPending();
  openAuth();
  return;
 }
 show('landing');$('entry-play').focus({preventScroll:true});
}
$('auth-back').onclick=back;
$('entry-google').onclick=async()=>{
 if(busy||client.needsDriverName)return;
 setBusy(true);$('auth-status').textContent='';
 if(!client.config?.providers.includes('google')){
  await connect();
  return;
 }
 try{await client.signInGoogle();}
 catch(error){$('auth-status').textContent=accountError(error);setBusy(false);}
};
$('driver-name').oninput=()=>{$('auth-status').textContent='';};
$('auth-content').onsubmit=async event=>{
 event.preventDefault();
 if(busy||!client.needsDriverName)return;
 const name=$('driver-name').value;
 setBusy(true);$('auth-status').textContent='';
 try{
  await client.completeDriver(name);
  show('success');
 }catch(error){
  if(!client.needsDriverName)return openAuth(accountError(error));
  $('auth-status').textContent=accountError(error);
  setBusy(false);$('driver-name').focus({preventScroll:true});
 }
};
addEventListener('keydown',event=>{if(event.key==='Escape'&&screen==='auth')back();},{signal});
addEventListener('pagehide',()=>{clearTimeout(successTimer);client.cancelPending();lifecycle.abort();},{signal});
addEventListener('pageshow',event=>{if(event.persisted)location.reload();});
addEventListener('storage',event=>{
 if(event.key!==client.storageKey&&event.key!==null)return;
 if(client.authorized||!busy&&event.newValue){lifecycle.abort();location.reload();}
},{signal});
function presentLanding(){
 if(screen==='auth'){
  // The user opened Play before initialization finished, or pressed Retry.
  $('auth-status').textContent=serviceError;
  setBusy(false);
 }else if(!returning)show('landing');
}
let connecting=false;
async function connect(){
 if(connecting||signal.aborted)return;
 connecting=true;
 serviceError='';
 try{
  await client.init();
  if(signal.aborted)return;
  if(!client.config?.providers.includes('google'))serviceError='Google sign-in is temporarily unavailable.';
  const state=entryState({signedIn:client.authorized,callback:client.completedLogin,needsDriverName:client.needsDriverName});
  if(state==='home')void enterMenu(0);
  else if(state==='auth')openAuth();
  else if(state==='landing')presentLanding();
  else show(state);
 }catch(error){
  if(!client.config||!hasCallback)serviceError=accountError(error);
  if(hasCallback)openAuth(accountError(error));
  else presentLanding();
 }finally{connecting=false;}
}
addEventListener('online',()=>{
 if(serviceError&&!client.config&&!busy)void connect();
},{signal});
await connect();
