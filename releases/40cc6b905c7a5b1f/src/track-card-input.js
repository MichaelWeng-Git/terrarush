// Click to drive, or hold the primary button and drag horizontally to inspect.
export function bindTrackCardInput(card,start,rotate){
 let pointer=null,dragged=false;
 const down=event=>{
  if(event.button!==0||event.isPrimary===false||pointer)return;
  pointer={id:event.pointerId,x:event.clientX,y:event.clientY,lastX:event.clientX};
  dragged=false;
  card.setPointerCapture(event.pointerId);
 };
 const cancel=event=>{
  if(!pointer||event.pointerId!==pointer.id)return;
  pointer=null;dragged=true;
 };
 const move=event=>{
  if(!pointer||event.pointerId!==pointer.id)return;
  if(!(event.buttons&1)){cancel(event);return;}
  if(!dragged&&Math.hypot(event.clientX-pointer.x,event.clientY-pointer.y)<=6)return;
  dragged=true;
  const delta=event.clientX-pointer.lastX;
  pointer.lastX=event.clientX;
  if(delta)rotate(delta);
 };
 const up=event=>{
  if(!pointer||event.pointerId!==pointer.id)return;
  if(Math.hypot(event.clientX-pointer.x,event.clientY-pointer.y)>6)dragged=true;
  pointer=null;
 };
 const click=event=>{
  if(event.button!==0||(event.detail!==0&&dragged)){event.preventDefault();return;}
  start(event.timeStamp);
 };
 const handlers={pointerdown:down,pointermove:move,pointerup:up,pointercancel:cancel,lostpointercapture:cancel,click};
 for(const [type,handler] of Object.entries(handlers))card.addEventListener(type,handler);
 return {dispose(){
  for(const [type,handler] of Object.entries(handlers))card.removeEventListener(type,handler);
 }};
}

// The card can receive a click before the driving modules have arrived.
// Attach before the first paint and keep exactly one start request.
let startRace,rotateModel,requestedAt=null;
export const drivingKeys=['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'];
const held=new Set();
export const menuInput={
 held,
 bind(card){
  // Keep a held accelerator if the first press arrives between the click and
  // the driving module. Never replay a released key or an input from a dialog.
  window.addEventListener('keydown',event=>{
   if(requestedAt!==null&&drivingKeys.includes(event.code)&&!event.altKey&&!event.metaKey&&!event.ctrlKey&&
      !event.target.closest?.('dialog,input,select,textarea'))held.add(event.code);
  });
  window.addEventListener('keyup',event=>held.delete(event.code));
  window.addEventListener('blur',()=>held.clear());
  bindTrackCardInput(card,time=>{
   if(requestedAt!==null||card.querySelector('button').disabled)return;
   requestedAt=time;
   card.classList.add('starting');
   startRace?.(time);
  },dx=>rotateModel?.(dx));
 },
 onRotate(fn){rotateModel=fn;},
 onStart(fn){startRace=fn;if(requestedAt!==null)fn(requestedAt);},
 clear(){
  requestedAt=null;held.clear();
  document.querySelector('.track-card').classList.remove('starting');
 }
};
