import {parseLayout} from './layout-format.js';
import {LayoutMeshes,orientation} from './layout-models.js';

// Generic scene import API. It contains no maps, network calls or original meshes.
export class LayoutRuntime {
  constructor(types) {
    this.types=types;
    this.models=new LayoutMeshes(types);
    this.scenes=new Set();
    this.disposed=false;
  }

  instantiate(input) {
    if(this.disposed)throw new Error('This layout runtime has already been disposed.');
    const document=parseLayout(input,this.types);
    const object=this.models.build(document);
    if(document.groundHeight!==undefined)object.userData.groundHeight=document.groundHeight;
    this.scenes.add(object);
    const markers=[];
    document.blocks.forEach((block,index)=>{
      const match=/^tr:(?:Plane)?(Start|Checkpoint|Finish)(?:Wide)?$/.exec(block.t);
      if(!match)return;
      const marker={kind:match[1].toLowerCase(),index,
        position:[block.x*5,block.y*5,block.z*5],
        quaternion:orientation(block.r,block.axis).toArray()};
      for(const field of ['checkpointOrder','startOrder']) {
        if(Object.hasOwn(block,field))marker[field]=block[field];
      }
      markers.push(marker);
    });
    return {document,object,markers};
  }

  release(object) {
    if(!this.scenes.delete(object))return;
    object.removeFromParent();
    object.userData.driveMarkers?.dispose();
    object.userData.terrain?.dispose();
    for(const mesh of object.children)mesh.dispose();
    object.clear();
  }

  dispose() {
    if(this.disposed)return;
    for(const object of [...this.scenes])this.release(object);
    for(const geometry of this.models.cache.values())geometry.dispose();
    this.models.cache.clear();
    this.models.material.dispose();
    this.models.surfaceMaterial.dispose();
    this.disposed=true;
  }
}
