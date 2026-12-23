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
  let start=from*view.itemSize,end=to*view.itemSize;
  // Some casters were culled before their previous update could be consumed.
  // Also preserve any individual cactus poses already staged this frame.
  for(const range of buffer.updateRanges){
    start=Math.min(start,range.start);
    end=Math.max(end,range.start+range.count);
  }
  buffer.clearUpdateRanges();
  buffer.addUpdateRange(start,end-start);
  buffer.needsUpdate=true;
}

export function instanceBatch(mesh,{skipEmptyShadows=false,stableSlots=false}={}){
  prepareInstanceViews(mesh);
  const canCast=mesh.castShadow;
  const matrices=mesh.instanceMatrix,colors=mesh.instanceColor;
  const shared=[],shadowOnly=[],eyeOnly=[];
  const retained=stableSlots?new Uint8Array(matrices.count):null;
  let count=0,eyeCount=0,casters=0,dirtyFrom=Infinity,dirtyTo=0,previousStart=-1;
  let shadowMatrices=matrices,shadowColors=colors;
  mesh.onBeforeShadow=()=>{
    mesh.count=casters;mesh.instanceMatrix=shadowMatrices;mesh.instanceColor=shadowColors;
  };
  mesh.onAfterShadow=()=>{
    mesh.count=eyeCount;mesh.instanceMatrix=matrices;mesh.instanceColor=colors;
  };
  function write(item){
    if(item.index!==count||item.batch!==mesh.id){
      item.index=count;item.batch=mesh.id;dirtyFrom=Math.min(count,dirtyFrom);dirtyTo=count+1;
      mesh.setMatrixAt(count,item.matrix);
      if(item.tint)mesh.setColorAt(count,item.tint);
    }
    count++;
  }
  function add(item,visible,casts){
    if(casts)(visible?shared:shadowOnly).push(item);
    else if(visible){if(retained)eyeOnly.push(item);else write(item);}
    else item.index=-1;
  }
  function pack(items,keepSlots){
    if(!items.length)return;
    if(!retained||!keepSlots){
      for(const item of items)write(item);
    }else{
      // In opaque scenery one shrub leaving view should not shift a whole
      // hillside. Keep slots that still fall in the right pass, then fill
      // holes. A plant moving between near/far meshes must rebind its tint.
      const first=count,end=first+items.length;
      for(const item of items){
        if(item.batch===mesh.id&&item.index>=first&&item.index<end)retained[item.index]=1;
      }
      for(const item of items){
        if(item.batch===mesh.id&&item.index>=first&&item.index<end)continue;
        while(retained[count])count++;
        write(item);
      }
      retained.fill(0,first,end);
      count=end;
    }
    items.length=0;
  }
  function finish(keepSlots=true){
    pack(eyeOnly,keepSlots);
    const first=count;
    pack(shared,keepSlots);
    eyeCount=count;
    pack(shadowOnly,keepSlots);
    casters=count-first;
    const start=casters?first:0;
    if(previousStart!==start){
      shadowMatrices=at(matrices,start);shadowColors=at(colors,start);
      previousStart=start;
    }
    mesh.count=eyeCount;mesh.visible=count>0;
    // Three selects the depth shader before onBeforeShadow can set count=0.
    if(skipEmptyShadows)mesh.castShadow=canCast&&casters>0;
    if(dirtyFrom<count){
      upload(matrices,dirtyFrom,dirtyTo);
      if(colors)upload(colors,dirtyFrom,dirtyTo);
    }
    dirtyFrom=Infinity;
  }
  function update(view,shadow,occlusion){
    // Tiny pebbles are cheaper to draw than to test against distant ridges.
    const g=mesh.geometry,ridge=(g.index??g.attributes.position).count>108?occlusion:null;
    count=0;
    for(const item of this.items){
      const casts=(skipEmptyShadows?canCast:mesh.castShadow)&&(!shadow||shadow.intersectsSphere(item.bounds));
      const visible=!view||view.intersectsSphere(item.bounds)&&!ridge?.sphere(item.bounds);
      add(item,visible,casts);
    }
    finish(!!view);
  }
  return {mesh,add,finish,update,begin(){count=0;}};
}

// Only decorative meshes use this. Snapshot their original transforms so
// switching to the overview can restore all of them in exactly the same order.
export function staticBatch(mesh,options){
  const items=[],canCast=mesh.castShadow;
  if(!mesh.geometry.boundingSphere)mesh.geometry.computeBoundingSphere();
  for(let i=0;i<mesh.count;i++){
    const matrix=new THREE.Matrix4();
    mesh.getMatrixAt(i,matrix);
    const bounds=mesh.geometry.boundingSphere.clone().applyMatrix4(matrix).applyMatrix4(mesh.matrixWorld);
    const tint=mesh.instanceColor?new THREE.Color():null;
    if(tint)mesh.getColorAt(i,tint);
    items.push({matrix,bounds,tint,index:i,batch:mesh.id});
  }
  return {...instanceBatch(mesh,options),items,restore(){
    items.forEach(({matrix,tint},i)=>{mesh.setMatrixAt(i,matrix);if(tint)mesh.setColorAt(i,tint);});
    mesh.count=items.length;mesh.visible=true;
    if(options?.skipEmptyShadows)mesh.castShadow=canCast;
    for(const attr of [mesh.instanceMatrix,mesh.instanceColor])if(attr){
      (attr.data??attr).clearUpdateRanges();attr.needsUpdate=true;
    }
    delete mesh.onBeforeShadow;delete mesh.onAfterShadow;
  }};
}

// A caster can be outside the camera but still cast onto visible ground.
// Intersect the shadow box with the eye frustum swept *towards* the sun.
// Keep the eye planes facing the sun and combine opposite-facing pairs
// into planes parallel to its rays. No camera-distance or size cutoff.
export function shadowCasterVolume(){
  const direction=new THREE.Vector3(),dots=new Float64Array(6);
  const planes=Array.from({length:16},()=>new THREE.Plane());
  let count=0,light;
  const volume={
    intersectsSphere(sphere){
      if(!light.intersectsSphere(sphere))return false;
      for(let i=0;i<count;i++)if(planes[i].distanceToPoint(sphere.center)<-sphere.radius)return false;
      return true;
    },
    intersectsBox(box){
      if(!light.intersectsBox(box))return false;
      const {min,max}=box;
      for(let i=0;i<count;i++){
        const {normal:n,constant:c}=planes[i];
        if(c+n.x*(n.x>0?max.x:min.x)+n.y*(n.y>0?max.y:min.y)+n.z*(n.z>0?max.z:min.z)<0)return false;
      }
      return true;
    }
  };
  return (eye,sun)=>{
    light=sun.shadow.getFrustum();
    if(!eye||!sun.castShadow||!sun.isDirectionalLight)return light;
    direction.setFromMatrixColumn(sun.shadow.camera.matrixWorld,2).normalize();
    const {camera,mapSize,normalBias}=sun.shadow;
    // Cover PCF filter taps and normal bias at the edges of the screen.
    const guard=.25+Math.abs(normalBias)+4*Math.max((camera.right-camera.left)/mapSize.x,(camera.top-camera.bottom)/mapSize.y);
    const sides=eye.planes;
    count=0;
    for(let i=0;i<6;i++){
      dots[i]=sides[i].normal.dot(direction);
      if(dots[i]>=0){
        const plane=planes[count++].copy(sides[i]);
        plane.constant+=guard;
      }
    }
    for(let i=0;i<6;i++)if(dots[i]>0){
      for(let j=0;j<6;j++)if(dots[j]<0){
        const p=planes[count],a=sides[i],b=sides[j];
        p.normal.copy(a.normal).multiplyScalar(-dots[j]).addScaledVector(b.normal,dots[i]);
        const size=p.normal.length();
        if(size<1e-6)continue;
        p.normal.divideScalar(size);
        p.constant=(b.constant*dots[i]-a.constant*dots[j])/size+guard;
        count++;
      }
    }
    return volume;
  };
}
