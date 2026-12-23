import {raceFile,loadRaceModel} from './course-download.js';
import {loadDriveTexture} from './drive-texture.js';
import * as THREE from '../vendor/three/three.module.js';
import {GLTFLoader} from '../vendor/three/GLTFLoader.js';
import {mergeGeometries} from '../vendor/three/BufferGeometryUtils.js';
import {DESERT_LAYOUT} from './desert-layout.js';
import {canyonSteps,loadCanyonMaps} from './drive-canyon.js';
import {applyCanyonGeology} from './canyon-geology.js';
import {applyDesertRelief,prepareDesertRelief,restoreSceneryMesh,terrainOcclusion,terrainRanges,prepareTerrainRanges,barrierRanges} from './desert-relief.js';
import {buildInSlices,buildNow} from './drive-build.js';
import {instanceBatch,staticBatch,shadowCasterVolume} from './drive-instances.js';
import {createDesertProps} from './desert-props.js';

// Red-desert scenery for Jumper Airlines: scanned Namaqualand rocks, karoo
// shrubs and quiver trees (Poly Haven, CC0; see assets/scenery/CREDITS.md).
// Everything here is decoration. No collider, road, gate or terrain contact
// surface is created, moved or replaced.
export const SCENERY_PLACEMENTS=DESERT_LAYOUT;
const assetURL=name=>new URL(`../assets/scenery/desert/${name}`,import.meta.url).href;
const triangles=geometry=>(geometry.index?.count||geometry.attributes.position.count)/3;
const SHADOW_ROCKS=new Set(['slab','block','crag','pile','ledge','outcrop','slab_s','block_s','crag_s','pile_s','ledge_s','cactus_tall','cactus_twin','cactus_pear','cactus_barrel']);
// Only low scrub uses crossed cards. The trunk and branches of a quiver tree
// need the same silhouette and lighting at every viewing angle and distance.
// The darkest karoo scans read as black holes at game exposure; lift them to a sunlit olive.
const PLANT_LIFT={lucida:1.25,burchellii:1.5,rooibos:1.6,quiver:1.15};
const NEAR_PIXELS=96,KEEP_PIXELS=76;

function plantTint(p){
  const turn=Math.abs(Math.sin(p.x*12.9898+p.z*78.233)*43758.5453)%1;
  const hue=turn<.04?[1.5,1.28,.5]:turn<.07?[1.5,.86,.5]:turn<.1?[.82,.98,1.02]:turn<.13?[1.18,1.15,.7]:[.9,1.06,.86];
  return new THREE.Color().setRGB((.92+p.shade*.2)*hue[0],(.94+p.shade*.14)*hue[1],(.84+p.shade*.12)*.92*hue[2]);
}

export function prepareDesertModels(gltf,renderer,{plants=false}={}){
  gltf.scene.updateMatrixWorld(true);
  const models={};
  gltf.scene.traverse(object=>{
    if(!object.isMesh)return;
    const name=object.name||object.parent?.name;
    const geometry=object.geometry.clone().applyMatrix4(object.matrixWorld);
    if(name==='branch')geometry.rotateX(Math.PI*.5); // dead wood lies on the ground
    geometry.computeBoundingBox();
    const box=geometry.boundingBox,center=box.getCenter(new THREE.Vector3());
    geometry.translate(-center.x,-box.min.y,-center.z);
    geometry.computeBoundingBox();geometry.computeBoundingSphere();
    const material=object.material;
    material.roughness=1;material.metalness=0;material.envMapIntensity=.7;
    for(const texture of new Set([material.map,material.normalMap]))if(texture){
      texture.anisotropy=Math.min(4,renderer?.capabilities.getMaxAnisotropy()??1);texture.needsUpdate=true;
    }
    if(plants){
      material.side=THREE.DoubleSide;material.envMapIntensity=.55;
      // Small matte leaves: no glassy highlights under the HDR sky.
      material.onBeforeCompile=shader=>{shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>','#include <map_fragment>\n// The scan atlas has no alpha: leaf and twig cards sit on pure black.\nif(max(diffuseColor.r,max(diffuseColor.g,diffuseColor.b))<.012)discard;').replace('#include <lights_fragment_end>','#include <lights_fragment_end>\nreflectedLight.directSpecular*=.1;reflectedLight.indirectSpecular*=.1;reflectedLight.indirectDiffuse+=diffuseColor.rgb*.22;');};
      material.customProgramCacheKey=()=>'desert-keyed-leaves-v2';
    }else{
      material.normalScale?.setScalar(1.1);
      if(name!=='branch'){
        // The scans are grey Namaqualand granite; this canyon is iron-stained
        // sandstone. Keep the scanned light and dark, replace the hue.
        material.onBeforeCompile=shader=>{shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>','#include <map_fragment>\nfloat rockLuma=dot(diffuseColor.rgb,vec3(.3,.55,.15));diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.95,1.22,.80)*rockLuma,.72)*1.3+vec3(.035,.016,.008);');};
        material.customProgramCacheKey=()=>'desert-sandstone-rock-v1';
      }
    }
    const size=geometry.boundingBox.getSize(new THREE.Vector3());
    models[name]={geometry,material,size,height:size.y,width:Math.max(size.x,size.z)};
    object.geometry.dispose();
  });
  if(!Object.keys(models).length)throw new Error('The scenery model contains no mesh.');
  return models;
}

export function createPlantCard(meta,rows){
  // Front, side and top renders of the source plant. The top view keeps
  // shrubs readable in the rotatable map, where side cards are edge-on.
  const parts=[];
  for(let view=0;view<3;view++){
    const frame=view===2?meta.topFrame:meta.frame;
    const geometry=new THREE.PlaneGeometry(frame,frame);
    if(view===1)geometry.rotateY(-Math.PI*.5);
    if(view===2)geometry.rotateX(-Math.PI*.5);
    geometry.translate(0,view===2?meta.height*.62:meta.height*.5,0);
    const uv=geometry.attributes.uv;
    for(let i=0;i<uv.count;i++)uv.setXY(i,(uv.getX(i)+view)/3,(uv.getY(i)+meta.row)/rows);
    parts.push(geometry);
  }
  const geometry=mergeGeometries(parts);parts.forEach(g=>g.dispose());
  // Cards are lit like the ground they stand on, not by their own facing.
  const normal=geometry.attributes.normal;for(let i=0;i<normal.count;i++)normal.setXYZ(i,0,1,0);
  geometry.computeBoundingSphere();return geometry;
}

function contactMaterial(){
  // Radial falloff in a tiny data texture: no canvas, so offline tools can build the group too.
  const size=64,data=new Uint8Array(size*size*4);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const d=Math.hypot((x+.5)/size-.5,(y+.5)/size-.5)*2,a=Math.max(0,1-d);
    data.set([255,255,255,Math.round(255*a*a*(3-2*a))],(y*size+x)*4);
  }
  const map=new THREE.DataTexture(data,size,size);map.magFilter=map.minFilter=THREE.LinearFilter;map.needsUpdate=true;
  const material=new THREE.MeshBasicMaterial({map,color:0x1a0c06,transparent:true,opacity:.36,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2,toneMapped:false});
  // Instance colour carries strength, not hue: fade the alpha with it.
  material.onBeforeCompile=shader=>{shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>','#if defined(USE_INSTANCING_COLOR)\ndiffuseColor.a*=vColor.r;\n#endif');};
  material.customProgramCacheKey=()=>'desert-contact-shadow-v1';
  return material;
}

export function buildSceneryGroup(...args){return buildNow(scenerySteps(...args));}
export function prepareSceneryGroup(...args){return buildInSlices(scenerySteps(...args));}

function* scenerySteps(assets,terrain,placements=SCENERY_PLACEMENTS,canyonMaps=null,relief=null){
  if(!terrain?.surface)throw new Error('Scenery requires the finished terrain.');
  // Prepared relief replaces the entire visual grid, including its normals.
  if(relief?.patches)terrain.visualHeights=canyonMaps.visualHeights;
  else applyCanyonGeology(terrain,canyonMaps?.visualHeights);
  applyDesertRelief(terrain,assets.reliefMask,relief);
  const artSurface=terrain.visualSurface||terrain.surface.bind(terrain);
  const group=new THREE.Group();group.name='Jumper Airlines desert and canyon';
  group.userData.collision=false;group.userData.driveScenery=true;
  const ridges=relief?.mountains?restoreSceneryMesh(relief.mountains):null;
  const bedding=relief?.bedding?restoreSceneryMesh(relief.bedding):undefined;
  if(ridges)delete relief.mountains;
  if(bedding)delete relief.bedding;
  yield;
  const canyon=yield* canyonSteps(terrain,canyonMaps||{},null,ridges,bedding);
  group.add(canyon);
  yield;
  const up=new THREE.Vector3(0,1,0),identity=new THREE.Quaternion(),tilt=new THREE.Quaternion(),rotation=new THREE.Quaternion();
  const position=new THREE.Vector3(),scale=new THREE.Vector3(),matrix=new THREE.Matrix4(),color=new THREE.Color();
  const tone=(x,z)=>{const v=Math.sin(x*12.9898+z*78.233)*43758.5453;return v-Math.floor(v);};
  const stats={objects:0,trees:0,rocks:0,drawCalls:0,triangles:0,near:0,middle:0,far:0};
  const records=[],byAsset=new Map();
  for(const p of placements){
    if(!(records.length%96))yield;
    const model=assets.rocks[p.a]||assets.plants[p.a],ground=artSurface(p.x,p.z);
    if(!model||!ground)continue;
    const isPlant=!!assets.plants[p.a],shade=tone(p.x,p.z);
    if(isPlant){
      scale.setScalar(p.s);rotation.setFromAxisAngle(up,p.r);
      position.set(p.x,ground.point.y-.06*p.s,p.z);
    }else{
      const squash=p.h??1,height=model.height*p.s*squash,radius=model.width*p.s*.5,align=p.t??1;
      scale.set(p.s,p.s*squash,p.s);
      tilt.setFromUnitVectors(up,ground.normal).slerp(identity,1-align);
      rotation.setFromAxisAngle(up,p.r).premultiply(tilt);
      // An upright rock on a slope would hang over its downhill edge; sink it.
      const lean=model.prop?0:Math.tan(Math.acos(Math.min(1,ground.normal.y)))*radius*(1-align)*.8;
      position.set(p.x,ground.point.y-(p.b??.25)*height-Math.min(lean,height*.45),p.z);
    }
    matrix.compose(position,rotation,scale);
    const height=model.height*p.s*(isPlant?1:p.h??1);
    const record={...p,asset:p.a,plant:isPlant,y:position.y,groundHeight:ground.point.y,height,radius:model.width*p.s*.5,shade,matrix:matrix.clone(),
      center:new THREE.Vector3(p.x,position.y+height*.5,p.z),near:false};
    records.push(record);if(!byAsset.has(p.a))byAsset.set(p.a,[]);byAsset.get(p.a).push(record);
    if(isPlant)stats.trees++;else stats.rocks++;
  }
  stats.objects=records.length;
  function sceneryBatch(mesh){
    // Keep the depth program warm even for batches outside the grid's sun box.
    mesh.userData.desertCaster=mesh.castShadow;
    return instanceBatch(mesh,{skipEmptyShadows:true,stableSlots:true});
  }
  const rockMeshes=[],rockBatches=[],plantBatches=[],cacti=[];
  for(const [name,list] of byAsset){
    yield;
    const rock=assets.rocks[name];
    if(rock){
      const mesh=new THREE.InstancedMesh(rock.geometry,rock.material,list.length);
      mesh.name='rock:'+name;mesh.userData.collision=false;mesh.castShadow=SHADOW_ROCKS.has(name);mesh.receiveShadow=true;
      for(const [i,p] of list.entries()){
        if(!(i%128))yield;
        mesh.setMatrixAt(i,p.matrix);
        // Sun-bleached to iron-stained; the scan's own colour stays dominant.
        if(rock.prop)mesh.setColorAt(i,color.setRGB(.92+p.shade*.16,.94+p.shade*.12,.9+p.shade*.14));
        else mesh.setColorAt(i,color.setRGB(.90+p.shade*.18,.70+p.shade*.14,.54+p.shade*.13));
      }
      mesh.instanceMatrix.needsUpdate=true;mesh.instanceColor.needsUpdate=true;mesh.computeBoundingSphere();
      // Three culls an instanced mesh as a whole. These batches span the
      // entire desert, so also test each rock against the eye and sunlight.
      const cactus=name.startsWith('cactus');
      if(!rock.geometry.boundingSphere)rock.geometry.computeBoundingSphere();
      const items=[];
      for(const [index,p] of list.entries()){
        if(!(index%128))yield;
        const bounds=rock.geometry.boundingSphere.clone().applyMatrix4(p.matrix);
        const item={index,bounds,tint:new THREE.Color(),matrix:p.matrix};
        mesh.getColorAt(index,item.tint);
        if(cactus){
          // Include every possible lean about the base without clipping tips.
          const pivot=new THREE.Vector3(p.x,p.groundHeight,p.z);
          bounds.radius+=bounds.center.distanceTo(pivot);bounds.center.copy(pivot);
          item.matrix=p.matrix.clone();
          cacti.push({p,mesh,item,angle:0,speed:0,target:0,down:0,rise:0,axis:new THREE.Vector3(1,0,0)});
        }
        items.push(item);
      }
      rockBatches.push({...sceneryBatch(mesh),items});
      group.add(mesh);rockMeshes.push(mesh);continue;
    }
    const plant=assets.plants[name];
    const near=new THREE.InstancedMesh(plant.geometry,plant.material,list.length);
    near.name='plant:'+name+':near';near.castShadow=true;near.receiveShadow=false;
    const far=name==='quiver'?null:new THREE.InstancedMesh(plant.card,assets.cardMaterial,list.length);
    if(far){
      far.name='plant:'+name+':far';far.castShadow=true;far.receiveShadow=false;far.customDepthMaterial=assets.cardDepth;
    }
    for(const mesh of far?[near,far]:[near]){
      mesh.userData.collision=false;mesh.frustumCulled=false;mesh.count=0;
      mesh.setColorAt(0,color.setRGB(1,1,1));group.add(mesh);
    }
    const lift=PLANT_LIFT[name.split('_')[0]]||1;
    // Include the corners of the top and side cards, even when the model
    // would be just outside the frustum.
    const bounds=plant.geometry.boundingSphere.clone();
    if(far)bounds.union(plant.card.boundingSphere);
    for(const [i,p] of list.entries()){
      if(!(i%128))yield;
      p.bounds=bounds.clone().applyMatrix4(p.matrix);
      p.farTint=plantTint(p);p.nearTint=p.farTint.clone().multiplyScalar(lift);
    }
    plantBatches.push({list,near:sceneryBatch(near),far:far&&sceneryBatch(far)});
  }
  // Soft contact shadows. The sun shadow map covers the whole map at about half
  // a metre per texel, too coarse to seat a shrub or a slab on the ground.
  const grounded=records.filter(p=>p.radius>.55&&p.asset!=='branch');
  const contact=new THREE.InstancedMesh(new THREE.PlaneGeometry(1,1).rotateX(-Math.PI*.5),contactMaterial(),grounded.length);
  contact.name='contact shadows';contact.userData.collision=false;contact.renderOrder=1;contact.count=0;
  for(const [i,p] of grounded.entries()){
    if(!(i%96))yield;
    // Stretch away from the sun (see SKY_SUN_DIRECTION in drive-environment.js).
    const reach=Math.min(p.height*.55,p.radius*1.6),x=p.x-.827*reach*.5,z=p.z-.563*reach*.5,ground=artSurface(x,z);
    if(!ground||Math.abs(ground.point.y-p.groundHeight)>p.radius*.8+.6)continue;
    tilt.setFromUnitVectors(up,ground.normal);
    rotation.setFromAxisAngle(up,Math.atan2(.563,-.827)).premultiply(tilt);
    position.copy(ground.point).addScaledVector(ground.normal,.07);
    scale.set(p.radius*2.5+reach,1,p.radius*(p.plant?2.3:2.6));
    contact.setMatrixAt(contact.count,matrix.compose(position,rotation,scale));
    contact.setColorAt(contact.count++,color.setScalar(p.plant?.75:1));
  }
  contact.instanceMatrix.needsUpdate=true;if(contact.instanceColor)contact.instanceColor.needsUpdate=true;contact.computeBoundingSphere();
  group.add(contact);
  const casters=shadowCasterVolume();
  const frustum=new THREE.Frustum(),clip=new THREE.Matrix4(),lastView=new THREE.Matrix4(),lastShadow=new THREE.Matrix4();
  // Opaque double-sided panels always use the same depth variant. Do not let
  // changes in the preceding plant/terrain draws change the shared depth
  // material's instancing or texture flags as the shadow frustum moves.
  const railDepth=new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking});
  let initialized=false,hadView=false,hadShadow=false,disposed=false,rails=null,patches=null;
  const roadBatches=[];
  function restoreRails(){
    if(rails)for(const cut of rails){
      if(cut.mesh.customDepthMaterial===railDepth)delete cut.mesh.customDepthMaterial;
      cut.restore();
    }
    rails=null;
  }
  function* railSteps(root){
    const cuts=[];
    root.updateWorldMatrix(true,false);
    for(const mesh of root.children)if(mesh.userData.concreteBarrier){
      mesh.updateWorldMatrix(false,false);
      const cut=barrierRanges(mesh)??staticBatch(mesh,{skipEmptyShadows:true});
      cut.mesh=mesh;
      if(mesh.customDepthMaterial===undefined)mesh.customDepthMaterial=railDepth;
      cuts.push(cut);
      yield;
    }
    return cuts;
  }
  const cliffs=canyon.children.filter(m=>m.isInstancedMesh).map(staticBatch);
  // ---- cacti react to the car. Visual only: the car's physics never sees them. ----
  // The car is found by the tail-light node of its model; the map page has no car.
  let car=null,carSearch=0;const carNow=new THREE.Vector3(),carLast=new THREE.Vector3(),carMove=new THREE.Vector3();let carKnown=false;
  const pivot=new THREE.Matrix4(),lean=new THREE.Quaternion(),one=new THREE.Vector3(1,1,1),zero=new THREE.Vector3();
  const findCar=()=>{
    let scene=group;while(scene.parent)scene=scene.parent;
    for(const child of scene.children)if(child!==group.parent&&child.visible&&child.getObjectByName('Rear_safety_light'))return child;
    return null;
  };
  const pose=c=>{
    // Rotate about the base of the stem, on the ground.
    lean.setFromAxisAngle(c.axis,c.angle);
    pivot.compose(zero,lean,one);
    const e=pivot.elements,x=c.p.x,y=c.p.groundHeight,z=c.p.z;
    e[12]=x-(e[0]*x+e[4]*y+e[8]*z);e[13]=y-(e[1]*x+e[5]*y+e[9]*z);e[14]=z-(e[2]*x+e[6]*y+e[10]*z);
    c.item.matrix.multiplyMatrices(pivot,c.p.matrix);
    if(c.item.index>=0){
      c.mesh.setMatrixAt(c.item.index,c.item.matrix);
      const attr=c.mesh.instanceMatrix;
      (attr.data??attr).addUpdateRange(c.item.index*16,16);
      c.mesh.instanceMatrix.needsUpdate=true;
    }
  };
  const reactCacti=delta=>{
    if(!cacti.length||!(delta>0))return;
    if(!car?.parent&&(carSearch-=delta)<=0){car=findCar();carSearch=1;carKnown=false;}
    if(!car)return;
    carNow.copy(car.position);
    const jumped=!carKnown||carNow.distanceToSquared(carLast)>900;          // restart or respawn
    carMove.subVectors(carNow,carLast);carLast.copy(carNow);carKnown=true;
    const step=Math.min(delta,.05),speed=jumped?0:carMove.length()/delta;
    for(const c of cacti){
      if(jumped){if(c.angle||c.target){c.angle=c.speed=c.target=c.down=c.rise=0;pose(c);}continue;}
      const dx=c.p.x-carNow.x,dz=c.p.z-carNow.z,reach=Math.max(.45,c.p.radius*.7)+1.25;
      const touching=dx*dx+dz*dz<reach*reach&&Math.abs(carNow.y-c.p.groundHeight)<c.p.height+1.6,entered=touching&&!c.touching;c.touching=touching;
      // One reaction per contact; a rocking cactus that is hit again at speed still goes down.
      if(touching&&speed>1.5&&c.target<1.2&&(entered||speed>7)){
        // Fall away from the car, a little along its travel. A slow brush only rocks it.
        const ax=dx+carMove.x/Math.max(speed*delta,.001)*1.5,az=dz+carMove.z/Math.max(speed*delta,.001)*1.5,l=Math.hypot(ax,az)||1;
        c.axis.set(az/l,0,-ax/l);
        if(speed>7){c.target=1.42;c.down=14;c.speed=Math.max(c.speed,Math.min(9,2.5+speed*.22));}
        else c.speed=Math.max(c.speed,1.2+speed*.35);
      }
      if(!c.angle&&!c.speed&&!c.target)continue;
      if(c.target&&(c.down-=step)<=0){c.target=0;c.rise=3;}
      const rising=c.rise>0;if(rising)c.rise-=step;
      // A stiff spring towards upright, or gravity towards the ground once it is knocked over.
      c.speed+=(c.target?(c.target-c.angle)*26-c.speed*5:-c.angle*(rising?3:60)-c.speed*(rising?3.2:4.5))*step;
      c.angle+=c.speed*step;
      if(c.angle>1.5){c.angle=1.5;c.speed*=-.25;}
      if(!c.target&&Math.abs(c.angle)<.002&&Math.abs(c.speed)<.02){c.angle=c.speed=0;}
      pose(c);
    }
  };
  group.update=(camera,delta,sun)=>{
    reactCacti(delta);
    if(disposed)return stats;
    canyon.update(camera);
    if(camera){
      camera.updateMatrixWorld();
      clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    }
    if(sun){
      sun.updateMatrixWorld();sun.target.updateMatrixWorld();sun.shadow.updateMatrices(sun);
    }
    // Barriers and scenery load independently. Only the driving scene has
    // a moving shadow camera. The overview keeps its original full batches.
    if(rails&&(!camera||!sun))restoreRails();
    if(!rails&&camera&&sun&&group.parent?.userData.concreteBarriers){
      rails=buildNow(railSteps(group.parent));
      initialized=false;
    }
    if(initialized&&hadView===!!camera&&hadShadow===!!sun&&
      (!camera||clip.equals(lastView))&&(!sun||sun.shadow.matrix.equals(lastShadow)))return stats;
    initialized=true;hadView=!!camera;hadShadow=!!sun;
    if(camera){lastView.copy(clip);frustum.setFromProjectionMatrix(clip);}
    if(sun)lastShadow.copy(sun.shadow.matrix);
    const shadow=sun&&casters(camera?frustum:null,sun);
    let occlusion=null;
    if(camera&&shadow){
      if(!patches){
        terrain.group?.updateWorldMatrix(true,true);
        patches=terrainRanges(terrain);
      }
      occlusion=terrainOcclusion(terrain,camera);
      // A gate has several separate meshes. Skip a batch only when the full
      // box misses the eye or lies behind a ridge and cannot cast into view.
      for(const {mesh,box} of roadBatches){
        mesh.visible=(frustum.intersectsBox(box)&&!occlusion?.box(box))||
          (mesh.castShadow&&shadow.intersectsBox(box));
      }
      if(rails)for(const cut of rails)cut.update(frustum,shadow,occlusion);
      for(const patch of patches)patch.update(frustum,shadow,occlusion);
    }else if(patches){
      for(const {mesh} of roadBatches)mesh.visible=true;
      for(const patch of patches)patch.restore();
      patches=null;
    }
    for(const batch of rockBatches)batch.update(camera?frustum:null,shadow,occlusion);
    for(const batch of cliffs)batch.update(camera?frustum:null,shadow,occlusion);
    const ortho=camera?.isOrthographicCamera;
    const pixels=!camera?0:ortho?900*camera.zoom/(camera.top-camera.bottom):450/Math.tan(THREE.MathUtils.degToRad(camera.fov)*.5);
    stats.near=stats.middle=stats.far=stats.triangles=stats.drawCalls=0;
    for(const m of rockMeshes)if(m.count){stats.triangles+=triangles(m.geometry)*m.count;stats.drawCalls++;}
    for(const {list,near,far} of plantBatches){
      near.begin();far?.begin();
      for(const p of list){
        // Scrub detail depends on distance, never on how many other plants
        // happen to be in view. Keep the previous choice across the overlap.
        const threshold=p.near?KEEP_PIXELS:NEAR_PIXELS;
        const reach=p.height*pixels/threshold;
        p.near=!far||!!camera&&(ortho?reach>=1:camera.position.distanceToSquared(p.center)<=reach*reach);
        const casts=!shadow||shadow.intersectsSphere(p.bounds);
        // A distant scrub card is only six triangles. Quivers and all
        // full-detail shrubs use the complete model bounds.
        const visible=!camera||frustum.intersectsSphere(p.bounds)&&!(p.near&&occlusion?.sphere(p.bounds));
        p.tint=p.near?p.nearTint:p.farTint;
        (p.near?near:far).add(p,visible,casts);
      }
      // A camera-less overview restores the original placement order.
      near.finish(!!camera);far?.finish(!!camera);
      stats.near+=near.mesh.count;stats.far+=far?.mesh.count??0;
      for(const batch of far?[near,far]:[near]){
        const m=batch.mesh;
        if(m.count){stats.drawCalls++;stats.triangles+=triangles(m.geometry)*m.count;}
      }
    }
    return stats;
  };
  group.userData.placements=records;group.userData.stats=stats;
  group.dispose=()=>{
    if(disposed)return;disposed=true;
    for(const {mesh} of roadBatches)mesh.visible=true;
    if(patches)for(const patch of patches)patch.restore();
    if(group.parent?.userData.driveScenery===group)delete group.parent.userData.driveScenery;
    restoreRails();railDepth.dispose();
    canyon.dispose?.();
    // Geometry and materials are shared assets, released by the loader.
    for(const mesh of rockMeshes)mesh.dispose();
    for(const {near,far} of plantBatches){near.mesh.dispose();far?.mesh.dispose();}
    contact.geometry.dispose();contact.material.map.dispose();contact.material.dispose();contact.dispose();
    group.removeFromParent();group.clear();group.dispatchEvent({type:'dispose'});
  };
  group.prepareRanges=async root=>{
    terrain.group?.updateWorldMatrix(true,true);
    patches=await prepareTerrainRanges(terrain);
    if(root&&terrain.material?.userData.desert&&!roadBatches.length){
      root.updateWorldMatrix(true,false);
      for(const mesh of root.children){
        if(!mesh.isInstancedMesh||!mesh.visible||mesh.userData.concreteBarrier)continue;
        if(!mesh.userData.realisticMarker&&!mesh.userData.indices?.length)continue;
        mesh.updateWorldMatrix(false,false);
        if(!mesh.boundingBox)mesh.computeBoundingBox();
        const box=mesh.boundingBox.clone().applyMatrix4(mesh.matrixWorld).expandByScalar(.01);
        roadBatches.push({mesh,box});
      }
    }
    // A visible race may start immediately after the loading gate. Prepare
    // any already attached rails now, keeping late arrivals on the same path.
    if(!rails&&root?.userData.concreteBarriers&&terrain.material?.userData.desert){
      rails=await buildInSlices(railSteps(root));
    }
  };
  yield;
  group.update(null);
  return group;
}

export function createDriveScenery(renderer){
  let pending=null,assets=null,canyonMaps=null;
  const groups=new Set(),loader=new GLTFLoader();
  const load=()=>pending??=(async()=>{
    const [rocks,plants,atlas,meta,maps,reliefMask]=await Promise.all([
      loadRaceModel(loader,assetURL('rocks-game.glb')).then(gltf=>prepareDesertModels(gltf,renderer)),
      loadRaceModel(loader,assetURL('plants-game.glb')).then(gltf=>prepareDesertModels(gltf,renderer,{plants:true})),
      loadDriveTexture(assetURL('plants-far.png')),
      raceFile(assetURL('desert-assets.json')).then(r=>{if(!r.ok)throw new Error('Desert scenery metadata did not load.');return r.json();}),
      loadCanyonMaps(renderer),
      raceFile(assetURL('relief-mask.bin')).then(r=>{if(!r.ok)throw new Error('Desert relief mask did not load.');return r.arrayBuffer();}).then(b=>new Uint8Array(b)),
    ]);
    atlas.colorSpace=THREE.SRGBColorSpace;atlas.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());
    for(const [name,plant] of Object.entries(plants)){
      if(name==='quiver')continue;
      if(!meta.plants[name])throw new Error(`Missing far card for ${name}.`);
      plant.card=createPlantCard(meta.plants[name],meta.atlas.rows);
    }
    const cardMaterial=new THREE.MeshLambertMaterial({map:atlas,alphaTest:.45,side:THREE.DoubleSide});
    // The renders already carry the plant's own shading; lift them to the
    // brightness of the lit shrub meshes they stand in for.
    cardMaterial.color.setRGB(1,1,.94);cardMaterial.forceSinglePass=true;
    // Both faces of a card take the ground's lighting; a flipped back-face
    // normal would turn half of every shrub black.
    cardMaterial.onBeforeCompile=shader=>{shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>','#include <normal_fragment_maps>\nnormal=normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz);');};
    cardMaterial.customProgramCacheKey=()=>'desert-plant-card-v1';
    const cardDepth=new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking,map:atlas,alphaTest:.45,side:THREE.DoubleSide});
    canyonMaps=maps;Object.assign(rocks,createDesertProps());assets={rocks,plants,atlas,cardMaterial,cardDepth,reliefMask};return assets;
  })().catch(error=>{pending=null;throw error;});
  return{
    preload:load,
    get textures(){return canyonMaps?.cliffColor?[canyonMaps.cliffColor]:[];},
    async attach(root,document){
      if(document&&document.name!=='Jumper Airlines')return null;
      if(root.userData.driveScenery)return root.userData.driveScenery;
      const loaded=await load();if(root.userData.driveScenery)return root.userData.driveScenery;
      const terrain=root.userData.terrain;
      const relief=await prepareDesertRelief(terrain,canyonMaps.visualHeights,loaded.reliefMask);
      if(root.userData.driveScenery)return root.userData.driveScenery;
      const group=await prepareSceneryGroup(loaded,terrain,SCENERY_PLACEMENTS,canyonMaps,relief);
      await group.prepareRanges(root);
      root.add(group);root.userData.driveScenery=group;groups.add(group);
      group.addEventListener('dispose',()=>groups.delete(group));return group;
    },
    update(camera,delta,sun){for(const group of groups)group.update(camera,delta,sun);},
    dispose(){
      for(const group of groups)group.dispose();groups.clear();
      if(assets){
        for(const model of [...Object.values(assets.rocks),...Object.values(assets.plants)]){
          model.geometry.dispose();model.card?.dispose();
          for(const value of Object.values(model.material))if(value?.isTexture)value.dispose();
          model.material.dispose();
        }
        assets.atlas.dispose();assets.cardMaterial.dispose();assets.cardDepth.dispose();
      }
      if(canyonMaps){
        for(const asset of [canyonMaps,canyonMaps.mountain].filter(Boolean)){
          for(const texture of new Set(Object.values(asset.material).filter(v=>v?.isTexture)))texture.dispose();
          asset.geometry.dispose();asset.material.dispose();
        }
        canyonMaps.cliffColor?.dispose();
      }
      canyonMaps=null;assets=null;pending=null;
    },
  };
}
