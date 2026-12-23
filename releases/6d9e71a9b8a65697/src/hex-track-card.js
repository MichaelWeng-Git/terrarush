import {hex,paints} from './paint-swatches.js';

// The swatch path has an inset in the Garage for selection and unlock rings.
// Fit the painted portion to a card without stretching the corner arcs.
const bounds={x:6,y:7.36,width:88,height:97.28};
const colours=['ivory','midnight','claret','racing-green'].map(id=>paints.find(p=>p.id===id).color);
const scale=600/bounds.width,height=scale*bounds.height;
const edgeMid=(17.9-bounds.y)*scale;

// Keep both labels centered along their edge, with a fixed inward margin.
// Use ink bounds so font ascent/descent cannot shift the visible text upward.
export function createHexTrackCard(card){
 const measure=document.createElement('canvas').getContext('2d');
 const edgeLength=600/Math.sqrt(3),padding=36;
 const title=card.querySelector('h2'),record=card.querySelector('strong');
 const labels=[
  {source:title,text:card.querySelector('[data-hex-label="title"]'),mid:[150,edgeMid],normal:[.5,Math.sqrt(3)/2],size:48},
  {source:record,text:card.querySelector('[data-hex-label="record"]'),mid:[450,height-edgeMid],normal:[-.5,-Math.sqrt(3)/2],size:56}
 ];
 let ready=false,disposed=false;
 function layout(){
  if(!ready||disposed)return;
  for(const {source,text,mid,normal,size} of labels){
   const value=source.textContent.toUpperCase();
   if(!value||value==='LOADING…'){text.textContent='';continue;}
   const family=getComputedStyle(text).fontFamily;
   let fontSize=size;
   const read=()=>{measure.font=`400 ${fontSize}px ${family}`;return measure.measureText(value);};
   let metrics=read(),width=metrics.actualBoundingBoxLeft+metrics.actualBoundingBoxRight;
   if(width>edgeLength-36){fontSize*=(edgeLength-36)/width;metrics=read();width=metrics.actualBoundingBoxLeft+metrics.actualBoundingBoxRight;}
   const inkHeight=metrics.actualBoundingBoxAscent+metrics.actualBoundingBoxDescent;
   const inset=padding+inkHeight/2,anchor=[mid[0]+normal[0]*inset,mid[1]+normal[1]*inset];
   text.style.fontSize=fontSize+'px';
   text.parentElement.setAttribute('transform',`translate(${anchor[0]} ${anchor[1]}) rotate(-30)`);
   text.setAttribute('transform',`translate(${metrics.actualBoundingBoxLeft-width/2} ${metrics.actualBoundingBoxAscent-inkHeight/2})`);
   text.parentElement.dataset.edgeGap=String((edgeLength-width)/2);
   text.parentElement.dataset.inset=String(padding);
   text.textContent=value;
  }
 }
 const observer=new MutationObserver(layout);
 for(const {source} of labels)observer.observe(source,{subtree:true,childList:true,characterData:true});
 // Never paint at the SVG origin or use measurements from a temporary font.
 // A failed download still gets a complete layout with the fallback face.
 const show=()=>{ready=true;layout();};
 document.fonts.load('48px Anton').then(show,show);
 return {layout,dispose:()=>{disposed=true;observer.disconnect();}};
}

// Clone only the static template, before attaching input or a rendering context.
export function mountTrackCards(grid,tracks){
 const first=grid.querySelector('.track-card');
 const clip=grid.ownerDocument.querySelector('#track-hex path');
 clip.setAttribute('d',hex);
 clip.setAttribute('transform',`scale(${1/bounds.width} ${1/bounds.height}) translate(${-bounds.x} ${-bounds.y})`);
 grid.style.setProperty('--card-aspect',bounds.width/bounds.height);
 return tracks.map(({file,name},index)=>{
  const card=index?first.cloneNode(true):first;
  if(index){
   for(const node of card.querySelectorAll('[id]'))node.removeAttribute('id');
   const title=card.querySelector('h2');
   title.id='track-title-'+index;
   card.setAttribute('aria-labelledby',title.id);
   const canvas=card.querySelector('canvas');
   canvas.tabIndex=-1;
   grid.append(card);
  }
  card.dataset.track=file;
  card.style.setProperty('--card-colour',colours[index%colours.length]);
  card.querySelector('.track-card-labels').setAttribute('viewBox',`0 0 600 ${height}`);
  card.querySelector('h2').textContent=name;
  card.querySelector('button').setAttribute('aria-label','Drive '+name);
  createHexTrackCard(card);
  return card;
 });
}
