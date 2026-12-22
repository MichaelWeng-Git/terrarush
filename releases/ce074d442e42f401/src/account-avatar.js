// Only use a Google profile photo from the verified player's account. An
// arbitrary URL in editable metadata must not become a tracking pixel.
export function googlePhoto(user){
 if(user?.app_metadata?.provider!=='google'||user.is_anonymous)return null;
 const identity=user.identities?.find(item=>item.provider==='google')?.identity_data;
 for(const profile of [identity,user.user_metadata]){
  for(const value of [profile?.picture,profile?.avatar_url]){
   if(typeof value!=='string')continue;
   try{
    const url=new URL(value);
    if(url.protocol==='https:'&&/^lh\d+\.googleusercontent\.com$/.test(url.hostname)&&!url.username&&!url.password&&!url.port)return url.href;
   }catch{}
  }
 }
 return null;
}

export function renderAvatar(target,user,nickname){
 const src=googlePhoto(user);
 // Keep the initial visible while the photo loads or if it is unavailable.
 let initial=target.querySelector('.avatar-initial');
 if(!initial){
  initial=document.createElement('span');initial.className='avatar-initial';
  initial.setAttribute('aria-hidden','true');target.append(initial);
 }
 initial.textContent=Array.from(nickname?.trim()||'T')[0].toUpperCase();
 if(target.dataset.photo===(src||''))return;
 target.querySelector('img')?.remove();
 target.dataset.photo=src||'';
 if(!src)return;
 const image=new Image();
 image.alt='';image.referrerPolicy='no-referrer';image.hidden=true;
 image.onload=()=>{image.hidden=false;};
 image.onerror=()=>image.remove();
 target.append(image);image.src=src;
}
