// Small Supabase Auth / PostgREST client. No network work runs in the render loop.
// Public keys identify the project; the server validates every signed-in request.
import {PLAYABLE_TRACKS,LEADERBOARD_LIMIT} from './ranked-tracks.js';
export const ACCOUNT_RULES=PLAYABLE_TRACKS[0].rules;
export const ACCOUNT_TRACK=PLAYABLE_TRACKS[0].file;

export function accountRoot(moduleUrl=import.meta.url){
 const url=new URL(moduleUrl);
 return new URL(/\/releases\/[^/]+\/src\//.test(url.pathname)?'../../../':'../',url);
}
const nicknameHelp='Use 1–24 characters with letters or numbers. Spaces, dots, commas, hyphens, underscores, apostrophes and parentheses are allowed.';
const nameCharacters=/^[\p{L}\p{M}\p{N} _.,'’·・()（）‐‑–-]+$/u;
export function validNickname(value){
 const text=String(value??'').trim().normalize('NFC');
 return [...text].length<=24&&/[\p{L}\p{N}]/u.test(text)&&nameCharacters.test(text)?text:null;
}
// Only used to seed a missing profile. Prefer Google's identity data over
// editable account metadata and never derive a driver name from an email.
function googleDriverName(user){
 const google=user.identities?.find(identity=>identity.provider==='google')?.identity_data;
 for(const source of [google,user.user_metadata]){
  for(const value of [source?.name,source?.full_name]){
   if(typeof value!=='string')continue;
   const text=value.normalize('NFC').trim().replace(/\s+/gu,' ');
   // Check the full value before truncation so a long email can't leak its prefix.
   if(!nameCharacters.test(text))continue;
   const name=validNickname([...text].slice(0,24).join(''));
   if(name)return name;
  }
 }
 return 'New driver';
}
export function validateAccountConfig(value){
 if(!value||value.enabled!==true)return null;
 let url;try{url=new URL(value.supabaseUrl);}catch{throw new Error('Online accounts are not configured correctly.');}
 if(url.protocol!=='https:'||!url.hostname.endsWith('.supabase.co')||url.username||url.password||url.search||url.hash)throw new Error('Online accounts are not configured correctly.');
 const key=String(value.publishableKey||'');
 if(!key||key.startsWith('sb_secret_'))throw new Error('Online accounts are not configured correctly.');
 if(key.startsWith('eyJ')){
  let role;try{role=JSON.parse(atob(key.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).role;}catch{}
  if(role!=='anon')throw new Error('Online accounts are not configured correctly.');
 }else if(!key.startsWith('sb_publishable_'))throw new Error('Online accounts are not configured correctly.');
 const providers=[...new Set((value.providers||[]).filter(p=>p==='google'||p==='email'))];
 if(!providers.length)throw new Error('Online accounts are not configured correctly.');
 return {url:url.origin,key,providers};
}
export function accountError(error){
 const text=String(error?.message||'');
 if(error?.name==='AbortError'||error instanceof TypeError)return 'The connection was interrupted. Please try again.';
 if(error?.status===429||/RATE_LIMIT/i.test(text))return 'Please wait a moment before trying again.';
 if(/DRIVER_EXISTS|DRIVER_REQUIRED/.test(text))return 'Please continue with Google again.';
 if(/NICKNAME_INVALID/.test(text))return nicknameHelp;
 if(/RULES_UNAVAILABLE/.test(text))return 'Online times are not available for this track version.';
 if(/RUN_EXPIRED/.test(text))return 'This run expired. Your local time is still saved; start a new run to join the board.';
 if(/RUN_INVALID|CHECKPOINT_INVALID|TIME_INVALID/.test(text))return 'This run could not be accepted. Your local time is still saved.';
 if(error?.status===401||/AUTH_REQUIRED/.test(text))return 'Please sign in again.';
 if(/otp_expired|invalid.*token|Token has expired/i.test(text))return 'That code is invalid or expired. Request a new code.';
 if(/email_address_not_authorized|over_email_send_rate_limit/i.test(text))return 'Email sign-in is temporarily unavailable. Try another sign-in option.';
 return text&&error?.safe?text:'Online services are temporarily unavailable. Please try again.';
}
function hasDriver(profile){return typeof profile?.nickname==='string'&&profile.nickname.trim().length>0;}
function safeError(message){const error=new Error(message);error.safe=true;return error;}
function availableStorage(name){try{return globalThis[name];}catch{return null;}}
function stored(storage,key){try{return JSON.parse(storage?.getItem(key)||'null');}catch{return null;}}
function put(storage,key,value){if(!storage)return false;try{value?storage.setItem(key,JSON.stringify(value)):storage.removeItem(key);return true;}catch{return false;}}
function base64url(bytes){return btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}

export class AccountClient{
 constructor({fetchImpl=globalThis.fetch.bind(globalThis),storage=availableStorage('localStorage'),temporary=availableStorage('sessionStorage'),location=globalThis.location,history=globalThis.history,crypto=globalThis.crypto,onChange=()=>{}}={}){
  Object.assign(this,{fetchImpl,storage,temporary,location,history,crypto,onChange});
  this.root=accountRoot();
  this.preview=['localhost','127.0.0.1'].includes(this.root.hostname);
  this.verifiedId=null;
  this.completedLogin=false;this.config=null;this.session=null;this.profile=null;this.refreshing=null;this.ready=false;
 }
 get authorized(){
  return Boolean(this.verifiedId&&this.verifiedId===this.session?.user?.id&&hasDriver(this.profile));
 }
 async init({allowCallback=true}={}){
  this.completedLogin=false;this.verifiedId=null;this.profile=null;this.session=null;
  this.config=null;this.ready=false;
  // Read-only settings may be retried. Never replay an OAuth code exchange.
  const settings=()=>this.fetchImpl(new URL('account-config.json',this.root),{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(8000)});
  let response;
  try{response=await settings();}
  catch(error){
   if(!(error instanceof TypeError||['TimeoutError','AbortError'].includes(error.name)))throw error;
  }
  if(!response||response.status>=500){
   await new Promise(resolve=>setTimeout(resolve,450));
   response=await settings();
  }
  if(response.status===404){this.ready=true;return;}
  if(!response.ok)throw safeError('Online services are temporarily unavailable. Please try again.');
  this.config=validateAccountConfig(await response.json());this.ready=true;
  if(!this.config)return;
  this.storageKey='terrarush-account:'+new URL(this.config.url).hostname;
  const current=new URL(this.location.href),code=current.searchParams.get('code'),hash=new URLSearchParams(current.hash.slice(1));
  if(allowCallback&&(code||current.searchParams.has('error')||hash.has('access_token')||hash.has('error'))){
   const attempt=stored(this.temporary,this.storageKey+':pkce');
   current.searchParams.delete('code');current.searchParams.delete('error');current.searchParams.delete('error_code');current.searchParams.delete('error_description');
   if(hash.has('access_token')||hash.has('error'))current.hash='';
   this.history.replaceState(null,'',current);
   put(this.temporary,this.storageKey+':pkce',null);
   const age=Date.now()-attempt?.created;
   if(!code||!attempt?.verifier||!Number.isFinite(age)||age<0||age>600000)throw safeError('Sign-in was cancelled or expired. Please try again.');
   const data=await this.request('/auth/v1/token?grant_type=pkce',{body:{auth_code:code,code_verifier:attempt.verifier}});
   if(!data?.access_token||!data.refresh_token)throw safeError('Please sign in again.');
   // Only a fresh Google callback can create a driver. Saved sessions stay read-only.
   try{
    const {user,profile}=await this.verify(data.access_token,{register:true});
    this.finishLogin({...data,user},profile);
   }catch(error){
    await this.request('/auth/v1/logout?scope=local',{token:data.access_token}).catch(()=>{});
    throw error;
   }
  }else await this.syncFromStorage();
 }
 async verify(token,{register=false}={}){
  const user=await this.request('/auth/v1/user',{method:'GET',token});
  if(!user?.id||user.is_anonymous||user.app_metadata?.provider!=='google')throw safeError('Please sign in with Google.');
  const lookup=()=>this.request('/rest/v1/rpc/tr_driver_profile',{body:{},token});
  let profile=await lookup();
  if(register&&profile===null){
   const create=name=>this.request('/rest/v1/rpc/tr_register_driver',{body:{p_nickname:name},token});
   const name=googleDriverName(user);
   try{
    // PostgreSQL and the browser can use different Unicode character tables.
    profile=await create(name).catch(error=>{
     if(name!=='New driver'&&error.message==='NICKNAME_INVALID')return create('New driver');
     throw error;
    });
   }catch(error){
    // Another tab may have registered this account in the meantime.
    if(!/DRIVER_EXISTS/.test(error.message))throw error;
    profile=await lookup();
   }
  }
  return {user,profile};
 }
 finishLogin(data,profile){
  if(!hasDriver(profile))throw new Error('DRIVER_REQUIRED');
  this.profile=profile;this.verifiedId=data.user.id;
  this.saveSession(data);
  if(stored(this.storage,this.storageKey)?.access_token!==data.access_token){
   this.saveSession(null);throw safeError('Allow browser storage to sign in.');
  }
  this.completedLogin=true;
 }
 async request(path,{method='POST',body,token}={}){
  if(!this.config)throw safeError('Online accounts are not available yet. Please try again.');
  const headers={apikey:this.config.key,'Content-Type':'application/json'};
  if(token)headers.Authorization='Bearer '+token;
  const url=this.preview&&path.startsWith('/rest/v1/rpc/')?new URL('preview-db/'+path.split('/').pop(),this.root).href:this.config.url+path;
  const keepalive=path.startsWith('/auth/v1/logout')||path.endsWith('/tr_submit_run')||path.endsWith('/tr_personal_best')||path.endsWith('/tr_record_distance');
  const response=await this.fetchImpl(url,{method,headers,credentials:'omit',keepalive,body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  const data=await response.json().catch(()=>null);
  if(!response.ok){const error=new Error(data?.message||data?.msg||data?.error_description||data?.error_code||'Request failed');error.status=response.status;throw error;}
  return data;
 }
 saveSession(data){
  if(data?.access_token&&data?.refresh_token)this.session={access_token:data.access_token,refresh_token:data.refresh_token,expires_at:data.expires_at||Date.now()/1000+Number(data.expires_in||3600),user:data.user};
  else this.session=null;
  put(this.storage,this.storageKey,this.session);if(!this.session){this.profile=null;this.verifiedId=null;}this.onChange();
 }
 async accessToken(){
  if(!this.session)throw safeError('Please sign in to save an online time.');
  if(this.session.expires_at>Date.now()/1000+60)return this.session.access_token;
  if(!this.refreshing)this.refreshing=(async()=>{
   // A browser-wide lock avoids rotating the same refresh token in two tabs.
   const refresh=async()=>{
    const persisted=stored(this.storage,this.storageKey);
    if(!persisted)throw Object.assign(new Error('AUTH_REQUIRED'),{status:401});
    if(persisted.user?.id!==this.session?.user?.id)throw new Error('AUTH_REQUIRED');
    if(persisted.expires_at>Date.now()/1000+60){this.session=persisted;return;}
    const data=await this.request('/auth/v1/token?grant_type=refresh_token',{body:{refresh_token:persisted?.refresh_token||this.session.refresh_token}});
    if(stored(this.storage,this.storageKey)?.refresh_token!==persisted.refresh_token)throw new Error('AUTH_REQUIRED');
    this.saveSession(data);
   };
   if(globalThis.navigator?.locks)await navigator.locks.request(this.storageKey,refresh);else await refresh();
  })().catch(error=>{if(error.status===400||error.status===401)this.saveSession(null);throw error;}).finally(()=>{this.refreshing=null;});
  await this.refreshing;return this.session.access_token;
 }
 async signInGoogle(){
  if(!this.config?.providers.includes('google'))throw safeError('Google sign-in is not available yet.');
  const verifier=base64url(this.crypto.getRandomValues(new Uint8Array(32)));
  if(!put(this.storage,this.storageKey+':probe',true)||!put(this.storage,this.storageKey+':probe',null)||!put(this.temporary,this.storageKey+':pkce',{verifier,created:Date.now()}))throw safeError('Allow browser storage to sign in.');
  const challenge=base64url(new Uint8Array(await this.crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))));
  const url=new URL(this.config.url+'/auth/v1/authorize');
  url.search=new URLSearchParams({provider:'google',redirect_to:this.root.href,code_challenge:challenge,code_challenge_method:'s256'}).toString();
  this.location.assign(url.href);
 }
 async signOut(){
  this.completedLogin=false;
  const token=this.session?.access_token;
  // Remove local credentials even if this device has lost its connection.
  this.saveSession(null);
  if(token)await this.request('/auth/v1/logout?scope=local',{token}).catch(()=>{});
 }
 async syncFromStorage(){
  if(!this.config)return;
  this.verifiedId=null;this.profile=null;
  const saved=stored(this.storage,this.storageKey);
  if(!saved?.access_token||!saved.refresh_token){this.session=null;this.onChange();return;}
  this.session=saved;
  try{
   const token=await this.accessToken();
   const {user,profile}=await this.verify(token);
   if(this.session?.access_token!==token||stored(this.storage,this.storageKey)?.access_token!==token)return;
   if(!hasDriver(profile))throw new Error('DRIVER_REQUIRED');
   this.session.user=user;this.profile=profile;this.verifiedId=user.id;this.onChange();
  }catch(error){
   if([400,401,403].includes(error.status)||error.message==='DRIVER_REQUIRED')this.saveSession(null);
   else throw error;
  }
 }
 async rpc(name,body={},required=true){
  const token=required||this.session?await this.accessToken():undefined;
  return this.request('/rest/v1/rpc/'+name,{body,token});
 }
 async setNickname(value){const name=validNickname(value);if(!name)throw safeError(nicknameHelp);this.profile=await this.rpc('tr_set_nickname',{p_nickname:name});this.onChange();return this.profile;}
 board(rules=ACCOUNT_RULES,limit=LEADERBOARD_LIMIT){return this.rpc('tr_leaderboard',{p_rules:rules,p_limit:Math.min(limit,LEADERBOARD_LIMIT)});}
 distanceBoard(){return this.rpc('tr_distance_leaderboard');}
 recordDistance(runId,elapsedMs,distanceMm){return this.rpc('tr_record_distance',{p_run:runId,p_elapsed_ms:elapsedMs,p_distance_mm:distanceMm});}
 personalBest(timeMs=null,rules=ACCOUNT_RULES){return this.rpc('tr_personal_best',{p_rules:rules,p_time_ms:timeMs});}
 beginRun(rules=ACCOUNT_RULES){return this.rpc('tr_begin_run',{p_rules:rules});}
 checkpoint(runId,index,timeMs){return this.rpc('tr_checkpoint',{p_run:runId,p_index:index,p_time_ms:timeMs});}
 submit(runId,timeMs,resets){return this.rpc('tr_submit_run',{p_run:runId,p_time_ms:timeMs,p_resets:resets});}
}
