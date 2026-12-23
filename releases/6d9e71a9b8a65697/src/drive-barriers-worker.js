import {buildBarrierSkin,packRailGeometry,unpackRailGeometry} from './drive-barriers.js';

self.onmessage=({data:{roads,source}})=>{
  const panel=unpackRailGeometry(source),buffers=[];
  function pack(geometry){
    const result=packRailGeometry(geometry,true);
    for(const a of Object.values(result.attributes))buffers.push(a.array.buffer);
    if(result.index)buffers.push(result.index.buffer);
    if(result.userData.panelBoxes)buffers.push(result.userData.panelBoxes.buffer);
    return result;
  }
  const skins=roads.map(road=>{
    const skin=buildBarrierSkin(unpackRailGeometry(road),panel);
    if(!skin)return null;
    return {segments:skin.segments,deck:pack(skin.deck),barriers:pack(skin.barriers)};
  });
  self.postMessage(skins,buffers);
};
