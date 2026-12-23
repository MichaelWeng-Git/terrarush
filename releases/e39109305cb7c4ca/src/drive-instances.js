import * as THREE from '../vendor/three/three.module.js';

// Store [camera only | both | shadow only] once. Three r160 uploads instance
// data before either pass. Each pass binds its own view of the same buffer,
// so an offscreen caster contributes its shadow without a colour-pass draw.
function instanceView(attribute){
  if(attribute.isInterleavedBufferAttribute)return attribute;
  const data=new THREE.InstancedInterleavedBuffer(attribute.array,attribute.itemSize);
  data.setUsage(THREE.DynamicDrawUsage);
  return new THREE.InterleavedBufferAttribute(data,attribute.itemSize,0);
}
export function prepareInstanceViews(mesh){
  if(!mesh.castShadow)return;
  mesh.instanceMatrix=instanceView(mesh.instanceMatrix);
  if(mesh.instanceColor)mesh.instanceColor=instanceView(mesh.instanceColor);
}
function at(view,first){
  // A new attribute identity lets Three rebind its cached vertex array when
  // the first caster changes. Matrix data itself remains in the same buffer.
  return view&&first?new THREE.InterleavedBufferAttribute(view.data,view.itemSize,first*view.itemSize):view;
}
function upload(view,from,to){
  const buffer=view.data??view;
  const start=buffer.updateRanges.length?0:from*view.itemSize;
  buffer.clearUpdateRanges();
  buffer.addUpdateRange(start,to*view.itemSize-start);
  buffer.needsUpdate=true;
}

export function instanceBatch(mesh){
  prepareInstanceViews(mesh);
  const matrices=mesh.instanceMatrix,colors=mesh.instanceColor;
  const shared=[],shadowOnly=[];
  let count=0,eyeCount=0,casters=0,dirtyFrom=Infinity,previousStart=-1;
  let shadowMatrices=matrices,shadowColors=colors;
  mesh.onBeforeShadow=()=>{
    mesh.count=casters;mesh.instanceMatrix=shadowMatrices;mesh.instanceColor=shadowColors;
  };
  mesh.onAfterShadow=()=>{
    mesh.count=eyeCount;mesh.instanceMatrix=matrices;mesh.instanceColor=colors;
  };
  function write(item){
    if(item.index!==count||item.batch!==mesh.id){
      item.index=count;item.batch=mesh.id;dirtyFrom=Math.min(count,dirtyFrom);
      mesh.setMatrixAt(count,item.matrix);
      if(item.tint)mesh.setColorAt(count,item.tint);
    }
    count++;
  }
  function add(item,visible,casts){
    if(casts)(visible?shared:shadowOnly).push(item);
    else if(visible)write(item);
    else item.index=-1;
  }
  function finish(){
    const first=count;
    for(const item of shared)write(item);
    eyeCount=count;
    for(const item of shadowOnly)write(item);
    shared.length=shadowOnly.length=0;
    casters=count-first;
    const start=casters?first:0;
    if(previousStart!==start){
      shadowMatrices=at(matrices,start);shadowColors=at(colors,start);
      previousStart=start;
    }
    mesh.count=eyeCount;mesh.visible=count>0;
    if(dirtyFrom<count){
      upload(matrices,dirtyFrom,count);
      if(colors)upload(colors,dirtyFrom,count);
    }
    dirtyFrom=Infinity;
  }
  function update(view,shadow,occlusion){
    // Tiny pebbles are cheaper to draw than to test against distant ridges.
    const g=mesh.geometry,ridge=(g.index??g.attributes.position).count>108?occlusion:null;
    count=0;
    for(const item of this.items){
      const casts=mesh.castShadow&&(!shadow||shadow.intersectsSphere(item.bounds));
      const visible=!view||view.intersectsSphere(item.bounds)&&!ridge?.sphere(item.bounds);
      add(item,visible,casts);
    }
    finish();
  }
  return {mesh,add,finish,update,begin(){count=0;}};
}

// Only decorative meshes use this. Snapshot their original transforms so
// switching to the overview can restore all of them in exactly the same order.
export function staticBatch(mesh){
  const items=[];
  if(!mesh.geometry.boundingSphere)mesh.geometry.computeBoundingSphere();
  for(let i=0;i<mesh.count;i++){
    const matrix=new THREE.Matrix4();
    mesh.getMatrixAt(i,matrix);
    const bounds=mesh.geometry.boundingSphere.clone().applyMatrix4(matrix).applyMatrix4(mesh.matrixWorld);
    const tint=mesh.instanceColor?new THREE.Color():null;
    if(tint)mesh.getColorAt(i,tint);
    items.push({matrix,bounds,tint,index:i,batch:mesh.id});
  }
  return {...instanceBatch(mesh),items,restore(){
    items.forEach(({matrix,tint},i)=>{mesh.setMatrixAt(i,matrix);if(tint)mesh.setColorAt(i,tint);});
    mesh.count=items.length;mesh.visible=true;
    for(const attr of [mesh.instanceMatrix,mesh.instanceColor])if(attr){
      (attr.data??attr).clearUpdateRanges();attr.needsUpdate=true;
    }
    delete mesh.onBeforeShadow;delete mesh.onAfterShadow;
  }};
}
