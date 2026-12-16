import {buildDesertRelief} from './desert-relief.js';

self.onmessage=({data:{grid,base,mask}})=>{
 const relief=buildDesertRelief(grid,base,mask);
 self.postMessage(relief,[relief.heights.buffer]);
};
