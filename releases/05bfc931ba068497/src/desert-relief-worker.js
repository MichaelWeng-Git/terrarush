import {buildDesertRelief,buildReliefPatch,tileHeights} from './desert-relief.js';
import {buildCliffBedding,mountainGeometry} from './drive-canyon.js';

self.onmessage=({data:{grid,base,mask,patches}})=>{
 const relief=buildDesertRelief(grid,base,mask);
 const buffers=[relief.heights.buffer];
 function pack(geometry){
  const attributes={};
  for(const [name,{array,itemSize}] of Object.entries(geometry.attributes)){
   attributes[name]={array,itemSize};buffers.push(array.buffer);
  }
  if(!geometry.boundingBox)geometry.computeBoundingBox();
  if(!geometry.boundingSphere)geometry.computeBoundingSphere();
  const indices=geometry.index.array;buffers.push(indices.buffer);
  return {attributes,indices,box:geometry.boundingBox,sphere:geometry.boundingSphere};
 }
 relief.patches=patches.map(box=>{
   const geometry=buildReliefPatch(relief,box),data=pack(geometry);
   const width=Math.round((box.max.x-box.min.x)/relief.step);
   if(width>16){
     data.tileHeights=tileHeights(geometry.attributes.position,width,geometry.index.count/(6*width));
     buffers.push(data.tileHeights.buffer);
   }
   return data;
 });
 relief.mountains=pack(mountainGeometry());
 relief.bedding=pack(buildCliffBedding());
 self.postMessage(relief,buffers);
};
