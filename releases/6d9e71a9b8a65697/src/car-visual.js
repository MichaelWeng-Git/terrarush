import * as THREE from '../vendor/three/three.module.js';
import {GLTFLoader} from '../vendor/three/GLTFLoader.js';
import {mergeGeometries} from '../vendor/three/BufferGeometryUtils.js';
import {createCarVisual as createPlaceholderCar} from './drive-car.js';
import {DRIVE_TUNING as T,CAR_SCALE} from './drive-tuning.js';

// Keep the body floor above the road at full aero compression. The same
// offset is removed from the wheel rests, so tire/contact alignment is exact.
const BODY_CLEARANCE=.12;

// Only combine rigid siblings in chassis space. Keep the original named parts
// available for geometry checks and leave all joints and the brake lamp live.
function batchBody(body){
  const batches=new Map();
  for(const part of body.children){
    if(!part.isMesh||part.children.length||part.userData.suspensionWheel||
       part.name==='Rear_safety_light'||part.isSkinnedMesh||part.morphTargetInfluences||
       Array.isArray(part.material)||part.material.transparent||!part.visible)continue;
    part.updateMatrix();
    if(part.matrix.determinant()<=0)continue;
    const g=part.geometry;
    const key=[part.material.id,!!g.index,...Object.keys(g.attributes).sort()].join(':');
    if(!batches.has(key))batches.set(key,[]);
    batches.get(key).push(part);
  }
  for(const parts of batches.values()){
    if(parts.length<2)continue;
    const pieces=parts.map(p=>p.geometry.clone().applyMatrix4(p.matrix));
    const geometry=mergeGeometries(pieces);
    for(const piece of pieces)piece.dispose();
    if(!geometry)continue;
    const mesh=new THREE.Mesh(geometry,parts[0].material);
    mesh.name='Chassis / '+mesh.material.name;
    mesh.castShadow=mesh.receiveShadow=true;
    for(const part of parts)part.visible=false;
    body.add(mesh);
  }
}

// The cleaned source car is a visual asset; the rigid body remains deterministic.
// Model coordinates: +Z forward, +Y up, tyre radius approximately 0.37 metres.
export function createCarVisual({onError=()=>{},preloaded=null}={}) {
  const group=new THREE.Group(),placeholder=createPlaceholderCar();
  group.add(placeholder.group);
  // Chassis-local exhaust point, immediately above the central rear lamp.
  // Replaced by the actual imported lens bounds when the model is ready.
  const exhaustOffset=new THREE.Vector3(0,-.38,-1.78);
  let model=null,pose=null,pivots=[],arms=[],brakeInput=0;
  const brakeMaterials=new Set();
  // The fallback also starts with unlit rear lenses. Its red material is shared
  // by the two rear lamps; the white front lamps are independent.
  placeholder.group.traverse(node=>{if(node.isMesh&&node.material.emissive?.getHex()===0x901008)brakeMaterials.add(node.material);});
  function updateBrakeLights(){
    const pressed=Number(brakeInput)>0;
    for(const material of brakeMaterials){
      // Preserve the red signal instead of letting the filmic curve push it orange.
      material.toneMapped=false;
      material.color.setRGB(pressed ? .3 : .045,pressed ? .001 : .002,pressed ? .0005 : .001);
      material.emissive.setRGB(.8,.001,.0005);
      material.emissiveIntensity=pressed ? 1.3 : 0;
    }
  }
  updateBrakeLights();
  const up=new THREE.Vector3(0,1,0),hub=new THREE.Vector3(),direction=new THREE.Vector3();
  function update(car,{brake=0}={}){
    pose=car;brakeInput=brake;updateBrakeLights();
    if(!model){placeholder.update(car);return;}
    const size=car.size??1;
    group.scale.setScalar(size);
    group.position.copy(car.pos).sub(car.centerOfMass.clone().applyQuaternion(car.quat));
    group.quaternion.copy(car.quat);
    for(let i=0;i<4;i++){
      const wheel=pivots[i];
      const travel=(car.contacts[i]?.distance??T.suspensionRest*size)/size;
      wheel.pivot.position.y=wheel.restY+Math.max(0,T.suspensionRest-travel)/CAR_SCALE;
      wheel.pivot.rotation.y=i<2?car.steerAngle:0;
      wheel.spin.rotation.x=car.wheels[i].spin;
    }
    for(const arm of arms){
      hub.copy(arm.offset).applyQuaternion(arm.wheel.quaternion).add(arm.wheel.position);
      direction.copy(hub).sub(arm.anchor);
      arm.node.position.copy(arm.anchor).add(hub).multiplyScalar(.5);
      arm.node.scale.set(1,direction.length(),1);
      arm.node.quaternion.setFromUnitVectors(up,direction.normalize());
    }
  }
  async function loadCar(){
    const loader=new GLTFLoader(),bytes=await preloaded;
    if(bytes){
      try{return await loader.parseAsync(bytes,'');}
      catch(error){console.warn('Retrying car from original model',error);}
    }
    return loader.loadAsync(new URL('../assets/cars/processed/terrarush-car.glb',import.meta.url).href);
  }
  const ready=loadCar().then(gltf=>{
    const imported=gltf.scene;
    const wheels=[];
    imported.traverse(node=>{if(/^Wheel(?:Front|Rear)(?:Left|Right)$/.test(node.name))wheels.push(node);});
    if(wheels.length!==4)throw new Error('The car asset must contain four separate wheels.');
    // Pair the visible wheels with the physics order: front L/R, rear L/R.
    wheels.sort((a,b)=>(Math.sign(b.position.z)-Math.sign(a.position.z))||a.position.x-b.position.x);
    const wheelPivots=new Map();
    for(const wheel of wheels){
      const pivot=new THREE.Group(),spin=new THREE.Group();
      pivot.position.copy(wheel.position);wheel.parent.add(pivot);
      pivot.add(spin);spin.add(wheel);wheel.position.set(0,0,0);
      pivots.push({pivot,spin,restY:pivot.position.y-BODY_CLEARANCE});
      wheelPivots.set(wheel.name,pivot);
    }
    imported.traverse(node=>{
      const {suspensionWheel,bodyAnchor,hubOffset}=node.userData;
      if(!suspensionWheel)return;
      const wheel=wheelPivots.get(suspensionWheel);
      if(!wheel||!Array.isArray(bodyAnchor)||!Array.isArray(hubOffset))throw new Error('Invalid suspension rig: '+node.name);
      arms.push({node,wheel,anchor:new THREE.Vector3(...bodyAnchor),offset:new THREE.Vector3(...hubOffset)});
    });
    brakeMaterials.clear();
    imported.traverse(node=>{if(node.isMesh){
      node.castShadow=true;node.receiveShadow=true;
      if(node.name==='Rear_safety_light')for(const material of Array.isArray(node.material)?node.material:[node.material])brakeMaterials.add(material);
    }});
    // Split the shared trim before static batching, so accent changes work
    // on the assembled chassis as well as the showroom copy.
    let accent;
    imported.traverse(node=>{
      if(!node.isMesh||node.material.name!=='Mint paint'||!/^(Rear_flap|Nose_mint_stripe|Mirror_[+-]?1)$/.test(node.name))return;
      accent??=node.material.clone();accent.name='Accent paint';node.material=accent;
    });
    batchBody(imported);
    model=imported;model.scale.setScalar(CAR_SCALE);
    model.position.y=-(.371*CAR_SCALE+T.suspensionRest-T.wheelRadius)+BODY_CLEARANCE*CAR_SCALE;
    group.remove(placeholder.group);placeholder.dispose();group.add(model);
    const lamp=model.getObjectByName('Rear_safety_light');
    if(lamp?.isMesh){
      group.updateWorldMatrix(true,true);lamp.geometry.computeBoundingBox();
      const localMatrix=group.matrixWorld.clone().invert().multiply(lamp.matrixWorld);
      const lens=lamp.geometry.boundingBox.clone().applyMatrix4(localMatrix);
      exhaustOffset.set((lens.min.x+lens.max.x)*.5,lens.max.y+.05,lens.min.z-.02);
    }
    if(pose)update(pose,{brake:brakeInput});else updateBrakeLights();
    return true;
  }).catch(error=>{onError(error);console.warn('Car asset unavailable; using the fallback car.',error);return false;});
  return {group,ready,update,exhaustOffset,dispose(){
    if(!model){placeholder.dispose();return;}
    const materials=new Set(),textures=new Set();
    model.traverse(node=>{if(node.isMesh){node.geometry.dispose();for(const mat of Array.isArray(node.material)?node.material:[node.material])materials.add(mat);}});
    for(const mat of materials){for(const value of Object.values(mat))if(value?.isTexture)textures.add(value);mat.dispose();}
    for(const texture of textures)texture.dispose();
  }};
}
