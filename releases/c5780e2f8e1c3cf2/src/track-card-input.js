// A click anywhere on the hexagon starts the race. A drag belongs exclusively
// to OrbitControls, even when the pointer eventually returns to its origin.
export function bindTrackCardInput(card,start){
 let pointer=null,dragged=false;
 const move=event=>{
  if(pointer&&event.pointerId===pointer.id&&Math.hypot(event.clientX-pointer.x,event.clientY-pointer.y)>6)dragged=true;
 };
 const down=event=>{
  if(event.button!==0)return;
  pointer={id:event.pointerId,x:event.clientX,y:event.clientY};dragged=false;
 };
 const up=event=>{move(event);pointer=null;};
 const cancel=()=>{pointer=null;dragged=true;};
 const click=event=>{
  if(event.button!==0||(event.detail!==0&&dragged)){event.preventDefault();return;}
  start();
 };
 card.addEventListener('pointerdown',down,true);
 card.addEventListener('pointermove',move,true);
 card.addEventListener('pointerup',up,true);
 card.addEventListener('pointercancel',cancel,true);
 card.addEventListener('click',click);
 return {dispose(){
  card.removeEventListener('pointerdown',down,true);card.removeEventListener('pointermove',move,true);
  card.removeEventListener('pointerup',up,true);card.removeEventListener('pointercancel',cancel,true);card.removeEventListener('click',click);
 }};
}
