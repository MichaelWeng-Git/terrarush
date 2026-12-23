import {AccountClient,accountRoot} from './account-client.js';
import {rememberTrack,clearRequestedTrack} from './menu-model.js';

// Imported by both the boot scripts and the in-game account panel. No second
// initialization, and no play.js or map-view.js until identity is confirmed.
export const gameAccount=new AccountClient();
let exiting=false,checkTimer,signingOut=false;
export function logOut(){
 if(exiting||signingOut)return;
 signingOut=true;
 // Clearing the session notifies the guard immediately. Remote revocation
 // uses keepalive, so it can finish independently of the transition.
 void gameAccount.signOut().finally(leaveGame);
}
function leaveGame(){
 if(exiting)return;
 exiting=true;
 clearTimeout(checkTimer);
 const destination=signingOut?new URL('../index.html#signed-out',import.meta.url):accountRoot();
 const leave=()=>{
  document.body.removeAttribute('data-authorized');
  location.replace(destination.href);
 };
 if(!signingOut||matchMedia('(prefers-reduced-motion: reduce)').matches)return leave();
 // Fade the still-open dialog and its backdrop together. This is purely
 // visual and never delays removing the session or unlocking another user.
 document.body.inert=true;
 document.body.classList.add('signing-out');
 setTimeout(leave,140);
}
export async function authorizeGame(){
 const client=gameAccount;
 const fromTrack=location.pathname.endsWith('/play.html');
 if(fromTrack)rememberTrack(location.href,client.temporary);
 // The entry page has just verified the player when swapping into the menu.
 // Direct links and reloads always start with an unverified client.
 try{if(!client.authorized)await client.init({allowCallback:false});}
 catch{leaveGame();return false;}
 if(!client.authorized){leaveGame();return false;}
 if(fromTrack)clearRequestedTrack(client.temporary);
 const player=client.verifiedId;
 function schedule(){
  clearTimeout(checkTimer);
  checkTimer=setTimeout(revalidate,Math.min(300000,Math.max(5000,client.session.expires_at*1000-Date.now()-45000)));
 }
 let checking=false;
 async function revalidate(){
  if(checking||exiting)return;
  checking=true;
  try{
   await client.syncFromStorage();
   if(!client.authorized||client.verifiedId!==player)return leaveGame();
   schedule();
  }catch{leaveGame();}
  finally{checking=false;}
 }
 addEventListener('pagehide',()=>{clearTimeout(checkTimer);document.body.removeAttribute('data-authorized');});
 addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
 addEventListener('storage',event=>{
  if(event.key!==null&&event.key!==client.storageKey)return;
  if(!event.newValue)return leaveGame();
  // Re-enter through the gate if another tab changes the signed-in driver.
  try{if(JSON.parse(event.newValue)?.user?.id!==player)return leaveGame();}catch{return leaveGame();}
  void revalidate();
 });
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void revalidate();});
 client.onChange=()=>{if(!client.session||client.session.user?.id!==player)leaveGame();};
 schedule();
 document.body.dataset.authorized='true';
 return true;
}
