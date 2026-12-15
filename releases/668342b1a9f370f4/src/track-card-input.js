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
  start();
 };
 const handlers={pointerdown:down,pointermove:move,pointerup:up,pointercancel:cancel,lostpointercapture:cancel,click};
 for(const [type,handler] of Object.entries(handlers))card.addEventListener(type,handler);
 return {dispose(){
  for(const [type,handler] of Object.entries(handlers))card.removeEventListener(type,handler);
 }};
}
