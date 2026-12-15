import * as THREE from '../vendor/three/three.module.js';
import {GLTFLoader} from '../vendor/three/GLTFLoader.js';
import {mergeGeometries} from '../vendor/three/BufferGeometryUtils.js';
import {createUnderstory,prepareUnderstoryAsset} from './drive-understory.js';
import {woodlandStrength} from './woodland-region.js';
import {installSceneryFade} from './scenery-transition.js';
import {FOREST_LAYOUT} from './drive-scenery-layout.js';
import {createCanyonVisuals,loadCanyonMaps} from './drive-canyon.js';
import {applyCanyonGeology} from './canyon-geology.js';
import {createRockDetail} from './drive-rock-detail.js';
import {createStartForestFloor} from './start-forest-floor.js';

export const SCENERY_PLACEMENTS=FOREST_LAYOUT;
const treeSlugs=['tree_small_02','pine_tree_01'],slugs=[...treeSlugs,'boulder_01','rock_07'];
const assetURL=name=>new URL(`../assets/scenery/${name}`,import.meta.url).href;
const triangles=geometry=>(geometry.index?.count||geometry.attributes.position.count)/3;
// Cutout transparency is not a material identity: bark and dead branches must
// never inherit the leaf palette, including on simplified models.
export const isLeafMaterial=material=>/(twig|leaves)/i.test(material.name||'');
export function sceneryTint(material,level,tone=0){
  return level!=='far'&&isLeafMaterial(material)
    ?new THREE.Color(.55+tone*.045,.76+tone*.035,.38+tone*.025)
    :new THREE.Color(1,1,1);
}

export function prepareAsset(gltf,renderer){
  gltf.scene.updateMatrixWorld(true);
  const parts=[],bounds=new THREE.Box3();
  gltf.scene.traverse(object=>{
    if(!object.isMesh)return;
    const geometry=object.geometry.clone().applyMatrix4(object.matrixWorld);
    geometry.computeBoundingBox();bounds.union(geometry.boundingBox);
    const material=object.material;
    for(const texture of new Set([material.map,material.normalMap,material.roughnessMap,material.metalnessMap,material.aoMap]))if(texture){
      texture.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());texture.needsUpdate=true;
    }
    if(material.alphaTest>0){
      material.transparent=false;material.depthWrite=true;material.forceSinglePass=true;
    }
    if(isLeafMaterial(material)){
      // The source twig roughness produced silver highlights under the game
      // HDR, while the far tree had diffuse light baked in. Match that response.
      material.roughnessMap=null;material.roughness=1;material.normalScale?.setScalar(.3);
      material.onBeforeCompile=shader=>{shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_end>','#include <lights_fragment_end>\nreflectedLight.directSpecular*=.08; reflectedLight.indirectSpecular*=.08; reflectedLight.indirectDiffuse+=diffuseColor.rgb*.32;');};
      material.customProgramCacheKey=()=> 'diffuse-forest-leaves-v2';
    }
    material.envMapIntensity=isLeafMaterial(material)?.8:.7;
    parts.push({geometry,material});object.geometry.dispose();
  });
  if(!parts.length||bounds.isEmpty())throw new Error('The scenery model contains no mesh.');
  return{parts,bounds,height:bounds.max.y-bounds.min.y};
}

export function createFarTree(texture,meta){
  // Three true-model renders cover side, front and top-down map views. These
  // cards are used only when the tree occupies a few dozen screen pixels.
  const geometries=[];
  for(let view=0;view<3;view++){
    const frame=view===2?meta.topFrame:meta.frontFrame;
    const geometry=new THREE.PlaneGeometry(frame,frame);
    if(view===1)geometry.rotateY(Math.PI*.5);
    if(view===2)geometry.rotateX(-Math.PI*.5);
    geometry.translate(0,view===2?meta.height*.7:meta.height*.5,0);
    const uv=geometry.attributes.uv;
    for(let i=0;i<uv.count;i++)uv.setX(i,(uv.getX(i)+view)/3);
    geometries.push(geometry);
  }
  const geometry=mergeGeometries(geometries);geometries.forEach(g=>g.dispose());
  const material=new THREE.MeshBasicMaterial({map:texture,alphaTest:.3,side:THREE.DoubleSide,depthWrite:true,toneMapped:false});
  // Bark and foliage are separately shaded in the baked model renders.
  material.forceSinglePass=true;
  return{parts:[{geometry,material}]};
}

export function buildSceneryGroup(assets,terrain,placements=SCENERY_PLACEMENTS,canyonMaps=null){
  if(!terrain?.surface)throw new Error('Scenery requires the finished terrain.');
  applyCanyonGeology(terrain,canyonMaps?.visualHeights);
  const artSurface=terrain.visualSurface||terrain.surface.bind(terrain);
  const group=new THREE.Group();group.name='Jumper Airlines forest and canyon';
  group.userData.collision=false;group.userData.driveScenery=true;
  const rotation=new THREE.Quaternion(),tilt=new THREE.Quaternion(),identity=new THREE.Quaternion();
  const scale=new THREE.Vector3(),position=new THREE.Vector3(),sample=new THREE.Vector3(),up=new THREE.Vector3(0,1,0),matrix=new THREE.Matrix4();
  const records=[],treeRecords=[],batches=new Map();
  const understory=createUnderstory(artSurface,assets.understory);group.add(understory);
  const rockDetail=createRockDetail(assets,canyonMaps,artSurface);group.add(rockDetail);
  const canyon=createCanyonVisuals(terrain,canyonMaps||{},assets.pine_tree_01.far);group.add(canyon);
  const forestFloor=createStartForestFloor(assets,artSurface);group.add(forestFloor);
  const stats={objects:placements.length,trees:0,rocks:0,drawCalls:0,triangles:0,near:0,middle:0,far:0};
  for(const p of placements){
    const asset=assets[p.asset],ground=artSurface(p.x,p.z);
    if(!asset||!ground)throw new Error(`Missing model/ground for scenery ${p.id}.`);
    const factor=p.height?p.height/asset.height:p.scale||1;
    scale.setScalar(factor);
    if(p.height&&woodlandStrength(p.x,p.z)>.3){scale.x*=1.12;scale.z*=1.12;}
    if(p.shape)scale.fromArray(p.shape);
    position.set(p.x,ground.point.y-p.bury-asset.bounds.min.y*scale.y,p.z);
    rotation.setFromAxisAngle(up,p.yaw);
    if(!p.height){
      tilt.setFromUnitVectors(up,ground.normal);
      if(p.shape)tilt.slerp(identity,.75); // rock walls stay upright; talus follows the hillside
      rotation.premultiply(tilt);
    }
    matrix.compose(position,rotation,scale);
    if(!p.height){
      let lift=0;const lowerRim=asset.bounds.min.y+asset.height*.04;
      for(const part of asset.parts){
        const points=part.geometry.attributes.position;
        for(let i=0;i<points.count;i++){
          if(points.getY(i)>lowerRim)continue;
          sample.fromBufferAttribute(points,i).applyMatrix4(matrix);
          const under=artSurface(sample.x,sample.z);
          if(under)lift=Math.max(lift,sample.y-under.point.y+.025);
        }
      }
      position.y-=lift;matrix.compose(position,rotation,scale);
    }
    const radius=Math.max((asset.bounds.max.x-asset.bounds.min.x)*scale.x,(asset.bounds.max.z-asset.bounds.min.z)*scale.z)*.5;
    const record={...p,y:position.y,groundHeight:ground.point.y,scale:factor,radius,matrix:matrix.clone(),
      center:new THREE.Vector3(p.x,position.y+(p.height||asset.height*scale.y)*.5,p.z)};
    records.push(record);if(p.height){treeRecords.push(record);stats.trees++;}else stats.rocks++;
  }
  for(const slug of slugs){
    const selected=records.filter(p=>p.asset===slug),asset=assets[slug],isTree=treeSlugs.includes(slug);
    for(const level of isTree?['near','middle','far']:['rock']){
      const source=level==='middle'?asset.middle:level==='far'?asset.far:asset;
      if(!source)throw new Error(`Missing ${slug} ${level} LOD.`);
      const meshes=source.parts.map(part=>{
        const mesh=new THREE.InstancedMesh(part.geometry,part.material,selected.length);
        mesh.name=`${slug}:${level}`;mesh.userData.collision=false;mesh.castShadow=slug==='boulder_01'||level==='near';mesh.receiveShadow=level!=='far';
        if(isTree){mesh.userData.lodRange=installSceneryFade(mesh,selected.length);mesh.setColorAt(0,new THREE.Color(1,1,1));}
        mesh.frustumCulled=false;mesh.count=0;group.add(mesh);return mesh;
      });
      const batch={meshes,records:selected,perTree:source.parts.reduce((n,p)=>n+triangles(p.geometry),0)};
      batches.set(`${slug}:${level}`,batch);
      if(!isTree){selected.forEach((p,i)=>meshes.forEach(m=>m.setMatrixAt(i,p.matrix)));meshes.forEach(m=>{m.count=selected.length;m.instanceMatrix.needsUpdate=true;});}
    }
  }
  const frustum=new THREE.Frustum(),clip=new THREE.Matrix4(),sphere=new THREE.Sphere();
  let lastKey='',disposed=false,transitioning=false;
  group.update=(camera,delta=1/60)=>{
    if(disposed)return stats;
    canyon.update(camera);
    camera?.updateMatrixWorld();
    const key=camera?camera.matrixWorld.elements.join(',')+'|'+camera.projectionMatrix.elements.join(','):'initial';
    if(key===lastKey&&!transitioning)return stats;lastKey=key;
    if(camera){camera.updateMatrixWorld();clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);frustum.setFromProjectionMatrix(clip);}
    for(const slug of treeSlugs)for(const level of ['near','middle','far'])for(const mesh of batches.get(`${slug}:${level}`).meshes)mesh.count=0;
    const candidates=[];
    for(const point of treeRecords){
      sphere.center.copy(point.center);sphere.radius=Math.max(point.height*.6,point.radius);
      if(camera&&!frustum.intersectsSphere(sphere)){point.lod={level:'far',target:'far',blend:1};continue;}
      let size=0;
      if(camera?.isOrthographicCamera)size=point.height*camera.zoom/(camera.top-camera.bottom)*900;
      else if(camera){const distance=camera.position.distanceTo(point.center);size=point.height/Math.max(distance,1)*900/(2*Math.tan(THREE.MathUtils.degToRad(camera.fov)*.5));}
      candidates.push({point,size});
    }
    candidates.sort((a,b)=>b.size-a.size);
    stats.near=stats.middle=stats.far=0;
    const rockCost=[...batches.values()].filter(b=>b.meshes[0].name.endsWith(':rock')).reduce((n,b)=>n+b.perTree*b.records.length,0);
    let budget=rockCost+candidates.reduce((n,{point})=>n+batches.get(`${point.asset}:far`).perTree,0);
    // Hysteresis prevents repeated switches when a tree hovers at a threshold.
    for(const {point,size} of candidates){
      const previous=point.lod?.target||'far';
      const nearThreshold=previous==='near'?145:185,midThreshold=previous!=='far'?48:65;
      const cost=level=>batches.get(`${point.asset}:${level}`).perTree-batches.get(`${point.asset}:far`).perTree;
      point.desired=size>nearThreshold&&stats.near<6&&budget+cost('near')<550000?'near'
        :size>midThreshold&&stats.middle<18&&budget+cost('middle')<550000?'middle':'far';
      budget+=cost(point.desired);stats[point.desired]++;
      if(!point.lod||(camera?.isOrthographicCamera&&(camera.top-camera.bottom)/camera.zoom>120))point.lod={level:point.desired,target:point.desired,blend:1};
    }
    let drawCost=rockCost+candidates.reduce((sum,{point})=>sum+batches.get(`${point.asset}:${point.lod.level}`).perTree+(point.lod.level!==point.lod.target?batches.get(`${point.asset}:${point.lod.target}`).perTree:0),0);
    transitioning=false;
    const append=(point,level,low,high)=>{
      const batch=batches.get(`${point.asset}:${level}`);
      for(const mesh of batch.meshes){
        mesh.setMatrixAt(mesh.count,point.matrix);mesh.userData.lodRange.setXY(mesh.count,low,high);
        // All forest regions share a leaf palette. Previously the same model
        // outside the original woodland mask kept a gray untinted crown.
        const tint=sceneryTint(mesh.material,level);
        mesh.setColorAt(mesh.count++,tint);
      }
    };
    for(const {point} of candidates){
      const state=point.lod;
      if(state.level===state.target&&point.desired!==state.target){
        const requested=point.desired;
        const next=drawCost+batches.get(`${point.asset}:${requested}`).perTree>650000&&state.level!=='far'?'far':requested;
        const extra=batches.get(`${point.asset}:${next}`).perTree;
        if(drawCost+extra<=650000){state.target=next;state.blend=0;drawCost+=extra;}
        else transitioning=true;
      }
      if(state.level!==state.target){
        state.blend=Math.min(1,state.blend+Math.min(delta,.05)/.45);
        if(state.blend===1){drawCost-=batches.get(`${point.asset}:${state.level}`).perTree;state.level=state.target;}
        else{append(point,state.level,0,1-state.blend);transitioning=true;}
      }
      append(point,state.target,state.level===state.target?0:1-state.blend,1);
    }
    stats.triangles=stats.drawCalls=0;
    for(const batch of batches.values())for(const mesh of batch.meshes){
      mesh.visible=mesh.count>0;mesh.instanceMatrix.needsUpdate=true;if(mesh.userData.lodRange)mesh.userData.lodRange.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
      if(mesh.count){stats.drawCalls++;stats.triangles+=triangles(mesh.geometry)*mesh.count;}
    }
    stats.understory=understory.update(camera);
    stats.rockDetail=rockDetail.update(camera);
    return stats;
  };
  group.userData.placements=records;group.userData.stats=stats;
  group.dispose=()=>{
    if(disposed)return;disposed=true;
    if(group.parent?.userData.driveScenery===group)delete group.parent.userData.driveScenery;
    group.removeFromParent();for(const mesh of [...group.children]){if(mesh.userData.lodRange){mesh.geometry.dispose();mesh.material.dispose();mesh.customDepthMaterial.dispose();}mesh.dispose();}group.clear();group.dispatchEvent({type:'dispose'});
  };
  group.update(null);
  return group;
}

export function createDriveScenery(renderer){
  let pending=null,assets=null,canyonMaps=null;
  const groups=new Set(),loader=new GLTFLoader(),textures=new THREE.TextureLoader();
  const load=()=>pending??=(async()=>{
    const [entries,meta,maps,understory]=await Promise.all([
      Promise.all(slugs.map(async slug=>[slug,prepareAsset(await loader.loadAsync(assetURL(`${slug}-game.glb`)),renderer)])),
      fetch(assetURL('far-atlas.json')).then(r=>{if(!r.ok)throw new Error('Forest atlas metadata did not load.');return r.json();}),
      loadCanyonMaps(renderer),
      loader.loadAsync(assetURL('understory-game.glb')).then(gltf=>prepareUnderstoryAsset(gltf,renderer)),
    ]);
    const result=Object.fromEntries(entries);
    result.understory=understory;
    await Promise.all(treeSlugs.map(async slug=>{
      const [middle,texture]=await Promise.all([
        loader.loadAsync(assetURL(`${slug}-mid-game.glb`)).then(gltf=>prepareAsset(gltf,renderer)),
        textures.loadAsync(assetURL(`${slug}-far-biome.webp`)),
      ]);
      texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());
      result[slug].middle=middle;result[slug].far=createFarTree(texture,meta[slug]);
    }));
    canyonMaps=maps;assets=result;return result;
  })().catch(error=>{pending=null;throw error;});
  return{
    preload:load,
    async attach(root,document){
      if(document&&document.name!=='Jumper Airlines')return null;
      if(root.userData.driveScenery)return root.userData.driveScenery;
      const loaded=await load();if(root.userData.driveScenery)return root.userData.driveScenery;
      const group=buildSceneryGroup(loaded,root.userData.terrain,SCENERY_PLACEMENTS,canyonMaps);root.add(group);root.userData.driveScenery=group;groups.add(group);
      group.addEventListener('dispose',()=>groups.delete(group));return group;
    },
    update(camera,delta){for(const group of groups)group.update(camera,delta);},
    dispose(){
      for(const group of groups)group.dispose();groups.clear();
      if(assets){
        const allTextures=new Set(),materials=new Set(),geometries=new Set();
        for(const asset of Object.values(assets))for(const level of [asset,asset.middle,asset.far])if(level)for(const part of level.parts){
          geometries.add(part.geometry);materials.add(part.material);
          for(const value of Object.values(part.material))if(value?.isTexture)allTextures.add(value);
        }
        for(const geometry of geometries)geometry.dispose();for(const texture of allTextures)texture.dispose();for(const material of materials)material.dispose();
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
