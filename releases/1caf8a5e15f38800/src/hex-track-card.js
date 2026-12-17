// Keep both labels centered along their edge, with a fixed inward margin.
// Use ink bounds so font ascent/descent cannot shift the visible text upward.
export function createHexTrackCard(card){
 const measure=document.createElement('canvas').getContext('2d');
 const height=600*2/Math.sqrt(3),edgeLength=600/Math.sqrt(3),padding=18;
 const title=card.querySelector('#track-title'),record=card.querySelector('#best-menu-time');
 const labels=[
  {source:title,text:card.querySelector('[data-hex-label="title"]'),mid:[150,height/8],normal:[.5,Math.sqrt(3)/2],size:48},
  {source:record,text:card.querySelector('[data-hex-label="record"]'),mid:[450,height*7/8],normal:[-.5,-Math.sqrt(3)/2],size:56}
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

// Offset alternate rows by half a tile; don't create empty or archived tiles.
export function arrangeHexTrackCards(grid){
 function arrange(){
  const style=getComputedStyle(grid),gap=16;
  const width=Math.min(parseFloat(style.getPropertyValue('--tile-width'))||260,grid.clientWidth);
  if(!width)return;
  const columns=Math.max(1,Math.floor((grid.clientWidth+gap)/(width+gap)));
  const height=width*2/Math.sqrt(3),step=columns>1?height*.75+gap*Math.sqrt(3)/2:height+gap;
  let row=0,column=0,bottom=0;
  for(const card of grid.querySelectorAll('.track-card')){
   const offset=columns>1&&row%2===1;
   Object.assign(card.style,{width:width+'px',left:((offset?(width+gap)/2:0)+column*(width+gap))+'px',top:row*step+'px'});
   bottom=row*step+height;
   if(++column>=columns-(offset?1:0)){row++;column=0;}
  }
  grid.style.height=bottom+'px';
 }
 const observer=new ResizeObserver(arrange);observer.observe(grid);arrange();
 return {dispose:()=>observer.disconnect()};
}
