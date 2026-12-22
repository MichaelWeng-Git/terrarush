import {garageStore,carStylist,kits,slots,unlocked,unlockProgress} from './garage-kit.js';

const icon=paths=>'<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">'+paths+'</svg>';
const check=icon('<path d="m5 12 5 5L20 7"/>');
const gauge=icon('<path d="M3 18a10 10 0 1 1 18 0H3Zm9-4 4-5M6 13H5m7-6V6m7 7h-1"/>');
const titles={paint:'Primary Paint',secondary:'Secondary Paint',accent:'Accent Paint',finish:'Paint Finish',parts:'Wheel Rims'};
// One outline for the paint, the selection and the distance travelled.
const hex='M50 7.36 A14 14 0 0 1 57 9.24 L87 26.56 A14 14 0 0 1 94 38.68 V73.32 A14 14 0 0 1 87 85.44 L57 102.76 A14 14 0 0 1 43 102.76 L13 85.44 A14 14 0 0 1 6 73.32 V38.68 A14 14 0 0 1 13 26.56 L43 9.24 A14 14 0 0 1 50 7.36 Z';
const swatch=`
 <span class="garage-chip" aria-hidden="true">
  <span class="garage-sample"></span>
  <svg viewBox="0 0 100 112" fill="none" stroke-width="3">
   <path class="garage-outline" d="${hex}"/>
   <path class="garage-progress" d="${hex}" pathLength="1"/>
   <text class="garage-caption" transform="translate(37 34) rotate(-30)" text-anchor="middle" y="5.5"></text>
   <text class="garage-threshold" transform="translate(63 78) rotate(-30)" text-anchor="middle" y="5.5"></text>
  </svg>
  <span class="garage-mark">${check}</span>
 </span>`;

export function createGarage(mount,client){
 const store=garageStore(client);
 const button=document.createElement('button');
 button.type='button';button.className='account-nav-button';
 button.setAttribute('aria-label','Garage');button.setAttribute('aria-haspopup','dialog');
 button.innerHTML=icon('<path d="M4 10 6 5.8A2 2 0 0 1 8 4.5h8a2 2 0 0 1 2 1.3L20 10m-16 0h16l1 2.5V17H3v-4.5ZM4 17v2m16-2v2M6 13.5h2m8 0h2"/>')+'<span>Garage</span>';
 const dialog=document.createElement('dialog');dialog.id='garage';
 dialog.setAttribute('aria-labelledby','garage-title');
 dialog.innerHTML=`
  <svg class="icon-definitions" aria-hidden="true"><defs>
   <clipPath id="garage-hex" clipPathUnits="objectBoundingBox">
    <path d="${hex}" transform="scale(.01 .00892857143)"/>
   </clipPath>
  </defs></svg>
  <h2 id="garage-title" tabindex="-1" autofocus>GARAGE</h2>
  <div class="garage-panel">
   <section class="garage-stage" aria-label="Car preview">
    <div class="garage-model"></div>
    <span class="garage-distance" title="Lifetime distance">${gauge}<span class="sr-only">Lifetime distance</span><strong></strong></span>
    <span class="garage-hint">${icon('<path d="M6 16c-3-1-5-2-5-4 0-3 5-5 11-5s11 2 11 5-5 5-11 5m3-3-3 3 3 3"/>')}Drag to rotate</span>
    <span class="garage-hint garage-try" role="status"></span>
   </section>
   <section class="garage-controls" aria-label="Customize car">
    <div class="garage-tabs" role="group" aria-label="Category"></div>
    <div class="garage-fields">
     <div class="garage-paints" role="group" aria-label="Paint area">
      <button type="button" data-slot="paint"><span></span>Primary</button>
      <button type="button" data-slot="secondary"><span></span>Secondary</button>
      <button type="button" data-slot="accent"><span></span>Accent</button>
     </div>
    </div>
    <div class="garage-error" role="status"></div>
   </section>
  </div>`;
 mount.append(dialog);
 const $=selector=>dialog.querySelector(selector);
 const host=$('.garage-model'),tabs=$('.garage-tabs'),paints=$('.garage-paints'),fields=$('.garage-fields');
 const distance=$('.garage-distance strong');
 let visual,styleCar,view,generation=0,request=0;
 let paintSlot='paint',activeSlot='paint',preview=null;
 const groups=new Map();
 for(const slot of slots){
  const options=document.createElement('div');
  options.className='garage-options';options.dataset.slot=slot;
  const isPaint=slot==='paint'||slot==='secondary'||slot==='accent';
  options.classList.toggle('garage-palette',isPaint);
  options.setAttribute('role','group');
  options.setAttribute('aria-label',titles[slot]);
  let index=0;
  for(const choice of kits[slot]){
   const opt=document.createElement('button');opt.type='button';opt.dataset.style=choice.id;
   if(isPaint){
    if(index%9===0)opt.classList.add('indent');
    if(index++>=4)opt.classList.add('stagger');
    if(choice.edge){
     opt.classList.add('iridescent');
     opt.style.setProperty('--edge',choice.edge);
    }
   }
   opt.innerHTML=swatch;
   const threshold=opt.querySelector('.garage-threshold');
   threshold.textContent=choice.km+' km';
   if(choice.km>=1000){threshold.setAttribute('textLength','44');threshold.setAttribute('lengthAdjust','spacingAndGlyphs');}
   if(choice.color)opt.style.setProperty('--sample',choice.color);
   const caption=opt.querySelector('.garage-caption');
   caption.textContent=choice.name;
   // Keep long paint names inside the upper-left edge, including the selection ring.
   if(choice.name.length>8){
    caption.setAttribute('textLength','45');
    caption.setAttribute('lengthAdjust','spacingAndGlyphs');
    caption.setAttribute('transform','translate(38 36) rotate(-30)');
    caption.setAttribute('y','4.8');
   }
   opt.onclick=()=>{
    if(activeSlot!==slot||!dialog.open)return;
    preview=null;
    if(!unlocked(choice,store.mm))preview=choice;
    else if(store.equip(slot,choice.id)){
     styleCar?.(store.kit);
     $('.garage-error').textContent='';
    }else $('.garage-error').textContent='Could not save on this device.';
    render();
   };
   options.append(opt);
  }
  fields.append(options);groups.set(slot,options);
 }
 function render(){
  const {mm,kit}=store;
  // Distance updates never install something the player only previewed.
  if(preview&&unlocked(preview,mm))preview=null;
  const shown=preview?{...kit,[activeSlot]:preview}:kit;
  const options=groups.get(activeSlot);
  const selected=shown[activeSlot];
  distance.textContent=(mm/1e6).toFixed(2)+' km';
  for(const area of paints.children){
   area.setAttribute('aria-pressed',String(area.dataset.slot===paintSlot));
   area.style.setProperty('--sample',shown[area.dataset.slot].color);
  }
  for(const [i,option] of Array.from(options.children).entries()){
   const choice=kits[activeSlot][i],{fraction,remaining}=unlockProgress(choice,mm);
   option.setAttribute('aria-pressed',String(selected===choice));
   option.setAttribute('aria-label',choice.name+(remaining?', unlock at '+choice.km+' km, '+remaining+' left':kit[activeSlot]===choice?', equipped':''));
   option.classList.toggle('locked',Boolean(remaining));
   option.querySelector('.garage-progress').setAttribute('stroke-dasharray',fraction+' 1');
  }
  $('.garage-hint').hidden=!!preview;
  $('.garage-try').textContent=preview?'Preview · '+unlockProgress(preview,mm).remaining+' to unlock':'';
  view?.update(shown);
 }
 function select(category){
  preview=null;
  paints.inert=category!=='Paint';
  activeSlot=category==='Paint'?paintSlot:category.toLowerCase();
  for(const tab of tabs.children)tab.setAttribute('aria-pressed',String(tab.textContent===category));
  for(const [slot,group] of groups)group.inert=slot!==activeSlot;
  render();
 }
 for(const area of paints.children)area.onclick=()=>{paintSlot=area.dataset.slot;select('Paint');};
 for(const category of ['Paint','Finish','Parts']){
  const tab=document.createElement('button');tab.type='button';
  tab.textContent=category;tab.onclick=()=>select(category);tabs.append(tab);
 }
 async function readDistance(){
  const token=++request;
  try{
   const data=await client.distanceBoard();
   const synced=store.sync(data);
   if(dialog.open&&request===token){
    $('.garage-error').textContent=synced?'':'Lifetime distance unavailable.';
    render();
   }
   return data;
  }catch(error){
   if(dialog.open&&request===token)$('.garage-error').textContent='Offline · Showing saved distance';
   throw error;
  }
 }
 function refresh(){if(dialog.open)void readDistance().catch(()=>{});}
 function close(){
  preview=null;
  generation++;view?.dispose();view=null;dialog.close();
 }
 async function show(){
  if(dialog.open||!visual)return;
  const token=++generation;
  $('.garage-error').textContent='';host.textContent='';
  paintSlot='paint';select('Paint');dialog.showModal();refresh();
  try{
   const [{garageView},ready]=await Promise.all([import('./garage-view.js'),visual.ready]);
   if(!dialog.open||generation!==token)return;
   if(!ready)throw new Error('Car unavailable');
   view=garageView(host,visual);render();
  }catch(error){
   if(dialog.open&&generation===token)host.textContent='Car preview unavailable';
   console.warn('Garage preview',error);
  }
 }
 // A drag that starts inside the panel and ends outside isn't a dismissal.
 let pressedOutside=false;
 dialog.addEventListener('pointerdown',e=>{pressedOutside=e.target===dialog;});
 dialog.addEventListener('click',e=>{if(pressedOutside&&e.target===dialog)close();});
 dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
 return {
  button,show,close,refresh,readDistance,get open(){return dialog.open;},
  bindCar(car){
   visual=car;
   car.ready.then(ready=>{if(ready){styleCar=carStylist(car.group);styleCar(store.kit);}});
  }
 };
}
