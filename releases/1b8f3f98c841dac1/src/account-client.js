// Small Supabase Auth / PostgREST client. No network work runs in the render loop.
// Public keys identify the project; the server validates every signed-in request.
export const ACCOUNT_RULES='jumper-airlines:grip-v9:1079c175';
export const ACCOUNT_TRACK='jumper-airlines.json';

export function accountRoot(moduleUrl=import.meta.url){
 const url=new URL(moduleUrl);
 return new URL(/\/releases\/[^/]+\/src\//.test(url.pathname)?'../../../':'../',url);
}
export function validNickname(value){
 const text=String(value??'').trim().normalize('NFC');
 return [...text].length>=2&&[...text].length<=24&&/^[\p{L}\p{N} _.-]+$/u.test(text)?text:null;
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
 if(/NICKNAME_INVALID/.test(text))return 'Use 2–24 letters, numbers, spaces, dots, underscores or hyphens.';
 if(/RULES_UNAVAILABLE/.test(text))return 'Online times are not available for this track version.';
 if(/RUN_EXPIRED/.test(text))return 'This run expired. Your local time is still saved; start a new run to join the board.';
 if(/RUN_INVALID|CHECKPOINT_INVALID|TIME_INVALID/.test(text))return 'This run could not be accepted. Your local time is still saved.';
 if(error?.status===401||/AUTH_REQUIRED/.test(text))return 'Please sign in again.';
 if(/otp_expired|invalid.*token|Token has expired/i.test(text))return 'That code is invalid or expired. Request a new code.';
 if(/email_address_not_authorized|over_email_send_rate_limit/i.test(text))return 'Email sign-in is temporarily unavailable. Try another sign-in option.';
 return text&&error?.safe?text:'Online services are temporarily unavailable. You can still race as a guest.';
}
function safeError(message){const error=new Error(message);error.safe=true;return error;}
function availableStorage(name){try{return globalThis[name];}catch{return null;}}
function stored(storage,key){try{return JSON.parse(storage?.getItem(key)||'null');}catch{return null;}}
function put(storage,key,value){if(!storage)return false;try{value?storage.setItem(key,JSON.stringify(value)):storage.removeItem(key);return true;}catch{return false;}}
function base64url(bytes){return btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}

export class AccountClient{
 constructor({fetchImpl=globalThis.fetch.bind(globalThis),storage=availableStorage('localStorage'),temporary=availableStorage('sessionStorage'),location=globalThis.location,history=globalThis.history,crypto=globalThis.crypto,onChange=()=>{}}={}){
  Object.assign(this,{fetchImpl,storage,temporary,location,history,crypto,onChange});
  this.root=accountRoot();this.config=null;this.session=null;this.profile=null;this.refreshing=null;this.ready=false;
 }
 async init(){
  const response=await this.fetchImpl(new URL('account-config.json',this.root),{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(8000)});
  if(response.status===404){this.ready=true;return;}
  if(!response.ok)throw safeError('Online services are temporarily unavailable. You can still race as a guest.');
  this.config=validateAccountConfig(await response.json());this.ready=true;
  if(!this.config)return;
  this.storageKey='terrarush-account:'+new URL(this.config.url).hostname;
  this.session=stored(this.storage,this.storageKey);
  const current=new URL(this.location.href),code=current.searchParams.get('code'),hash=new URLSearchParams(current.hash.slice(1));
  if(code||current.searchParams.has('error')||hash.has('access_token')||hash.has('error')){
   const attempt=stored(this.temporary,this.storageKey+':pkce');
   current.searchParams.delete('code');current.searchParams.delete('error');current.searchParams.delete('error_code');current.searchParams.delete('error_description');
   if(hash.has('access_token')||hash.has('error'))current.hash='';
   this.history.replaceState(null,'',current);
   put(this.temporary,this.storageKey+':pkce',null);
   if(!code||!attempt?.verifier||Date.now()-attempt.created>600000)throw safeError('Sign-in was cancelled or expired. Please try again.');
   const data=await this.request('/auth/v1/token?grant_type=pkce',{body:{auth_code:code,code_verifier:attempt.verifier}});
   this.saveSession(data);
  }
  if(this.session){
   try{await this.accessToken();const user=await this.request('/auth/v1/user',{method:'GET',token:this.session.access_token});this.session.user=user;await this.loadProfile();}
   catch(error){if(error.status===400||error.status===401){this.saveSession(null);}else throw error;}
  }
  this.onChange();
 }
 async request(path,{method='POST',body,token}={}){
  if(!this.config)throw safeError('Online accounts are not available yet. You can keep racing as a guest.');
  const headers={apikey:this.config.key,'Content-Type':'application/json'};
  if(token)headers.Authorization='Bearer '+token;
  const response=await this.fetchImpl(this.config.url+path,{method,headers,credentials:'omit',body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  const data=await response.json().catch(()=>null);
  if(!response.ok){const error=new Error(data?.message||data?.msg||data?.error_description||data?.error_code||'Request failed');error.status=response.status;throw error;}
  return data;
 }
 saveSession(data){
  if(data?.access_token&&data?.refresh_token)this.session={access_token:data.access_token,refresh_token:data.refresh_token,expires_at:data.expires_at||Date.now()/1000+Number(data.expires_in||3600),user:data.user};
  else this.session=null;
  put(this.storage,this.storageKey,this.session);if(!this.session)this.profile=null;this.onChange();
 }
 async accessToken(){
  if(!this.session)throw safeError('Please sign in to save an online time.');
  if(this.session.expires_at>Date.now()/1000+60)return this.session.access_token;
  if(!this.refreshing)this.refreshing=(async()=>{
   // A browser-wide lock avoids rotating the same refresh token in two tabs.
   const refresh=async()=>{
    const persisted=stored(this.storage,this.storageKey);
    if(persisted?.expires_at>Date.now()/1000+60){this.session=persisted;return;}
    const data=await this.request('/auth/v1/token?grant_type=refresh_token',{body:{refresh_token:persisted?.refresh_token||this.session.refresh_token}});this.saveSession(data);
   };
   if(globalThis.navigator?.locks)await navigator.locks.request(this.storageKey,refresh);else await refresh();
  })().catch(error=>{if(error.status===400||error.status===401)this.saveSession(null);throw error;}).finally(()=>{this.refreshing=null;});
  await this.refreshing;return this.session.access_token;
 }
 async signInGoogle(){
  if(!this.config?.providers.includes('google'))throw safeError('Google sign-in is not available yet.');
  const verifier=base64url(this.crypto.getRandomValues(new Uint8Array(32)));
  if(!put(this.temporary,this.storageKey+':pkce',{verifier,created:Date.now()}))throw safeError('Allow browser storage to sign in. You can still play as a guest.');
  const challenge=base64url(new Uint8Array(await this.crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))));
  const url=new URL(this.config.url+'/auth/v1/authorize');
  url.search=new URLSearchParams({provider:'google',redirect_to:this.root.href,code_challenge:challenge,code_challenge_method:'s256'}).toString();
  this.location.assign(url.href);
 }
 async sendEmailCode(email){
  if(!this.config?.providers.includes('email'))throw safeError('Email sign-in is not available yet.');
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)throw safeError('Enter a valid email address.');
  await this.request('/auth/v1/otp',{body:{email,create_user:true}});
 }
 async verifyEmailCode(email,token){
  if(!/^\d{6}$/.test(token))throw safeError('Enter the 6-digit code from your email.');
  this.saveSession(await this.request('/auth/v1/verify',{body:{email,token,type:'email'}}));await this.loadProfile();this.onChange();
 }
 async signOut(){
  const token=this.session?.access_token;
  // Remove local credentials even if this device has lost its connection.
  this.saveSession(null);
  if(token)await this.request('/auth/v1/logout?scope=local',{token}).catch(()=>{});
 }
 async syncFromStorage(){
  if(!this.config)return;
  this.session=stored(this.storage,this.storageKey);
  if(!this.session){this.profile=null;this.onChange();return;}
  try{
   const token=await this.accessToken(),user=await this.request('/auth/v1/user',{method:'GET',token});
   if(this.session?.access_token!==token)return;
   this.session.user=user;await this.loadProfile();this.onChange();
  }
  catch(error){if(error.status===400||error.status===401)this.saveSession(null);else throw error;}
 }
 async rpc(name,body={},required=true){
  const token=required||this.session?await this.accessToken():undefined;
  return this.request('/rest/v1/rpc/'+name,{body,token});
 }
 async loadProfile(){this.profile=await this.rpc('tr_my_profile');return this.profile;}
 async setNickname(value){const name=validNickname(value);if(!name)throw safeError('Use 2–24 letters, numbers, spaces, dots, underscores or hyphens.');this.profile=await this.rpc('tr_set_nickname',{p_nickname:name});this.onChange();return this.profile;}
 board(rules=ACCOUNT_RULES){return this.rpc('tr_leaderboard',{p_rules:rules,p_limit:50},false);}
 beginRun(rules=ACCOUNT_RULES){return this.rpc('tr_begin_run',{p_rules:rules});}
 checkpoint(runId,index,timeMs){return this.rpc('tr_checkpoint',{p_run:runId,p_index:index,p_time_ms:timeMs});}
 submit(runId,timeMs,resets){return this.rpc('tr_submit_run',{p_run:runId,p_time_ms:timeMs,p_resets:resets});}
}
