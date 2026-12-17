import {buildDesertRelief,buildReliefPatch} from './desert-relief.js';
import {mountainGeometry} from './drive-canyon.js';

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
 relief.patches=patches.map(box=>pack(buildReliefPatch(relief,box)));
 relief.mountains=pack(mountainGeometry());
 self.postMessage(relief,buffers);
};
