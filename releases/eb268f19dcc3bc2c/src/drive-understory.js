import * as THREE from '../vendor/three/three.module.js';
import {WOODLAND_PLANTS} from './woodland-layout.js';
import {startBiomeWeight} from './start-biome-zone.js';

// Solid, shared leaf meshes: no alpha overdraw, wind simulation or colliders.
function plantGeometry(shrub){
  const positions=[],colors=[],color=new THREE.Color();
  let seed=shrub?412:913;
  const rand=()=>{seed=(1664525*seed+1013904223)>>>0;return seed/4294967296;};
  const triangle=(a,b,c,tone)=>{positions.push(...a,...b,...c);color.setHex(tone);for(let i=0;i<3;i++)colors.push(color.r,color.g,color.b);};
  if(!shrub){
    for(let blade=0;blade<18;blade++){
      const angle=rand()*Math.PI*2,r=Math.sqrt(rand())*.28,height=.18+rand()*.34,width=.012+rand()*.022;
      const x=Math.cos(angle)*r,z=Math.sin(angle)*r,dx=Math.cos(angle),dz=Math.sin(angle),bend=.17+rand()*.28;
      const a=[x-dz*width,0,z+dx*width],b=[x+dz*width,0,z-dx*width];
      const c=[x+dx*bend*.27-dz*width*.6,height*.7,z+dz*bend*.27+dx*width*.6];
      const d=[x+dx*bend*.27+dz*width*.6,height*.7,z+dz*bend*.27-dx*width*.6],tip=[x+dx*bend,height*.82,z+dz*bend];
      const tone=blade%5===0?0x8c8150:blade%3===0?0x65743a:0x4d672e;
      triangle(a,b,c,tone);triangle(b,d,c,tone);triangle(c,d,tip,tone);
    }
  }else{
    for(let branch=0;branch<9;branch++){
      const angle=rand()*Math.PI*2,height=.45+rand()*.5,reach=.2+rand()*.5,dx=Math.cos(angle),dz=Math.sin(angle);
      triangle([-.012,0,0],[.012,0,0],[dx*reach,height,dz*reach],0x67523b);
      for(let leaf=0;leaf<16;leaf++){
        const t=.25+leaf/21,side=leaf%2?1:-1,x=dx*reach*t,z=dz*reach*t,y=height*t;
        const lx=-dz*side*.14+dx*.06,lz=dx*side*.14+dz*.06;
        const root=[x,y,z],tip=[x+lx*1.4,y+.06,z+lz*1.4],left=[x+lx*.6-dx*.07,y+.025,z+lz*.6-dz*.07],right=[x+lx*.6+dx*.07,y+.025,z+lz*.6+dz*.07];
        const tone=branch%3===0?0x61733a:0x425f32;triangle(root,left,tip,tone);triangle(root,tip,right,tone);
      }
    }
  }
  const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));geometry.computeVertexNormals();
  // Leaves gather diffuse sky light rather than showing black reverse faces.
  const n=geometry.attributes.normal;for(let i=0;i<n.count;i++){const normal=new THREE.Vector3(n.getX(i)*.45,Math.abs(n.getY(i))+.55,n.getZ(i)*.45).normalize();n.setXYZ(i,normal.x,normal.y,normal.z);}
  return geometry;
}
// Scanned curved leaves retain their silhouettes without turning the meadow
// into thousands of transparent rectangular sprites. Only diffuse + cutout is
// retained; the grass has no simulation, normal texture or shadow pass.
export function prepareUnderstoryAsset(gltf,renderer){
  gltf.scene.updateMatrixWorld(true);const asset={parts:[]};
  gltf.scene.traverse(object=>{
    if(!object.isMesh)return;
    const geometry=object.geometry.clone().applyMatrix4(object.matrixWorld),material=object.material;
    if(object.name==='meadow_far')geometry.scale(2.4,1.25,2.4);
    material.transparent=false;material.alphaTest=.35;material.depthWrite=true;material.forceSinglePass=true;
    material.roughness=1;material.metalness=0;material.envMapIntensity=.65;
    if(material.map){material.map.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());material.map.needsUpdate=true;}
    material.onBeforeCompile=shader=>{shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_end>','#include <lights_fragment_end>\nreflectedLight.directSpecular*=.08; reflectedLight.indirectSpecular*=.08; reflectedLight.indirectDiffuse+=diffuseColor.rgb*.32;');};
    material.customProgramCacheKey=()=> 'scanned-understory-matte-v1';
    geometry.computeBoundingBox();const part={geometry,material};asset.parts.push(part);asset[object.name]=part;object.geometry.dispose();
  });
  for(const name of ['meadow_near','meadow_far','fern'])if(!asset[name])throw new Error('Missing ground cover model: '+name);
  return asset;
}
export function createUnderstory(artSurface=null,asset=null){
  const group=new THREE.Group();group.name='Vegetation — meadow and forest understory';group.userData.collision=false;
  const material=new THREE.MeshStandardMaterial({vertexColors:true,roughness:1,metalness:0,side:THREE.DoubleSide,envMapIntensity:.65});material.forceSinglePass=true;
  // The leaves already have sky-facing canopy normals. Keep that light on
  // their reverse faces too, rather than turning half each grass tuft black.
  material.onBeforeCompile=shader=>{shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_begin>','#include <normal_fragment_begin>\nnormal *= faceDirection;');};
  material.customProgramCacheKey=()=> 'woodland-two-sided-canopy-v1';
  const definitions=asset?[
    {kind:'grass',limit:2400,distance:66,fadeStart:54,select:p=>!p.sample},
    {kind:'shrub',limit:150,distance:95,fadeStart:83,select:p=>!p.sample},
    {kind:'grass',limit:2000,distance:100,select:p=>p.sample,source:'meadow_far'},
    {kind:'grass',limit:160,distance:38,fadeStart:23,select:p=>p.sample,source:'meadow_near'},
    {kind:'shrub',limit:60,distance:85,select:p=>p.sample,source:'fern'},
  ]:[{kind:'grass',limit:2800,distance:110},{kind:'shrub',limit:150,distance:115}];
  const batches=definitions.map(def=>{
    const {kind,limit,source}=def;
    const records=WOODLAND_PLANTS.filter(p=>p.kind===kind&&(!def.select||def.select(p))).map(p=>{
      const surface=artSurface?.(p.x,p.z);return surface?{...p,y:surface.point.y,slope:surface.normal.y}:p;
    }).filter(p=>(p.slope??1)>.74);
    const mesh=new THREE.InstancedMesh(source?asset[source].geometry:plantGeometry(kind==='shrub'),source?asset[source].material:material,Math.min(records.length,limit));
    const cells=new Map();for(const p of records){const key=Math.floor(p.x/24)+','+Math.floor(p.z/24);if(!cells.has(key))cells.set(key,[]);cells.get(key).push(p);}
    for(const bucket of cells.values()){bucket.bounds=new THREE.Box3();for(const p of bucket)bucket.bounds.expandByPoint(new THREE.Vector3(p.x,p.y,p.z));bucket.bounds.expandByScalar(1.5);}
    mesh.name='Woodland '+(source||kind);mesh.userData.collision=false;mesh.receiveShadow=true;mesh.frustumCulled=false;mesh.count=0;group.add(mesh);return{...def,mesh,records,cells};
  });
  const matrix=new THREE.Matrix4(),q=new THREE.Quaternion(),position=new THREE.Vector3(),scale=new THREE.Vector3(),up=new THREE.Vector3(0,1,0),color=new THREE.Color();
  const frustum=new THREE.Frustum(),clip=new THREE.Matrix4(),sphere=new THREE.Sphere();
  group.update=camera=>{
    if(camera){camera.updateMatrixWorld();frustum.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));}
    const stats={grass:0,shrubs:0,triangles:0,drawCalls:0,examined:0};
    for(const batch of batches){
      const {mesh,cells,distance,limit,source,kind}=batch;mesh.count=0;
      // The overview omits subpixel blades entirely; the floor atlas supplies them.
      if(!camera||camera.isOrthographicCamera&&(camera.top-camera.bottom)/camera.zoom>220){mesh.visible=false;continue;}
      const visible=[],candidates=[];
      // Expanding the forest cannot make each frame visit the entire map's
      // ground cover. Only nearby spatial cells feed the existing hard limits.
      if(camera.isOrthographicCamera){for(const bucket of cells.values())if(frustum.intersectsBox(bucket.bounds))candidates.push(...bucket);}
      else for(let x=Math.floor((camera.position.x-distance)/24);x<=Math.floor((camera.position.x+distance)/24);x++)
        for(let z=Math.floor((camera.position.z-distance)/24);z<=Math.floor((camera.position.z+distance)/24);z++){
          const bucket=cells.get(x+','+z);if(bucket&&frustum.intersectsBox(bucket.bounds))for(const p of bucket)candidates.push(p);
        }
      stats.examined+=candidates.length;
      for(const p of candidates){position.set(p.x,p.y,p.z);const d=camera.isOrthographicCamera?0:camera.position.distanceTo(position);if(d>distance)continue;sphere.center.copy(position);sphere.radius=1.5;if(!frustum.intersectsSphere(sphere))continue;visible.push({p,d});}
      visible.sort((a,b)=>a.d-b.d);
      // Give the sample its scanned cover without reducing the established
      // grass elsewhere. Both sets still share one bounded visible budget.
      let available=limit;
      if(asset&&!source&&kind==='grass')available=Math.round(THREE.MathUtils.lerp(2400,600,startBiomeWeight(camera.position.x,camera.position.z)));
      if(kind==='grass')available=Math.min(available,(source==='meadow_near'?2800:2640)-stats.grass);
      else available=Math.min(available,150-stats.shrubs);
      for(const {p,d} of visible.slice(0,Math.max(0,available))){
        const fade=camera.isOrthographicCamera?1-THREE.MathUtils.smoothstep((camera.top-camera.bottom)/camera.zoom,source==='meadow_near'?25:160,source==='meadow_near'?60:220):1-THREE.MathUtils.smoothstep(d,batch.fadeStart??distance-28,distance);position.set(p.x,p.y-(source ? .015 : .055),p.z);q.setFromAxisAngle(up,p.yaw);
        const width=p.scale*(p.widthScale??1),height=p.scale*(p.heightScale??1);
        scale.set(width,height*fade,width);matrix.compose(position,q,scale);mesh.setMatrixAt(mesh.count,matrix);
        if(source)color.setRGB(.83+p.tint*.13,.88+p.tint*.1,.72+p.tint*.13);
        else color.setRGB(.83+p.tint*.22,.9+p.tint*.1,.72+p.tint*.2);
        mesh.setColorAt(mesh.count++,color);
      }
      mesh.visible=mesh.count>0;mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
      stats[kind==='grass'?'grass':'shrubs']+=mesh.count;stats.triangles+=mesh.count*(mesh.geometry.index?.count||mesh.geometry.attributes.position.count)/3;if(mesh.count)stats.drawCalls++;
    }
    group.userData.stats=stats;return stats;
  };
  group.dispose=()=>{for(const {mesh,source} of batches){if(!source)mesh.geometry.dispose();mesh.dispose();}material.dispose();group.clear();group.removeFromParent();group.dispatchEvent({type:'dispose'});};
  return group;
}
