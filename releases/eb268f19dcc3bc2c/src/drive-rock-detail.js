import * as T from '../vendor/three/three.module.js';
import {ROCK_DETAIL} from './rock-detail-layout.js';
import {sandstoneMaterial} from './drive-canyon.js';

function stoneGeometry(asset,pebble){
 let g;
 if(pebble){g=new T.IcosahedronGeometry(.5,0);const p=g.attributes.position;for(let i=0;i<p.count;i++){const x=p.getX(i),y=p.getY(i),z=p.getZ(i);p.setXYZ(i,x*(1+.18*Math.sin(z*19+y*13)),(y+.5)*.65,z*(1+.2*Math.cos(x*14)));}g.computeVertexNormals();}
 else{g=asset.parts[0].geometry.clone();const b=asset.bounds,size=b.getSize(new T.Vector3()),center=b.getCenter(new T.Vector3()),width=Math.max(size.x,size.z);g.translate(-center.x,-b.min.y,-center.z);g.scale(1/width,1/width,1/width);}
 const p=g.attributes.position,colors=[],color=new T.Color();g.computeBoundingBox();const height=g.boundingBox.max.y;
 for(let i=0;i<p.count;i++){const shade=.68+.32*T.MathUtils.smoothstep(p.getY(i),0,height);color.setRGB(shade,shade,shade);colors.push(color.r,color.g,color.b);}
 g.setAttribute('color',new T.Float32BufferAttribute(colors,3));g.computeBoundingSphere();return g;
}
export function createRockDetail(assets,canyon=null,artSurface=null){
 const group=new T.Group();group.name='TerrainVisuals / roadside gravel and talus';group.userData.collision=false;
 const batches=[0,1,2,3,4].map(kind=>{
  const asset=assets[kind===2||kind===3?'boulder_01':'rock_07'];
  const material=kind>0&&canyon?.cliffColor?sandstoneMaterial(asset.parts[0].material,canyon.cliffColor):kind===0?new T.MeshStandardMaterial({color:0x85705a,roughness:1}):asset.parts[0].material.clone();
  material.vertexColors=kind<3;material.roughness=1;material.envMapIntensity=.8;
  const geometry=stoneGeometry(asset,kind===0);
  if(kind>=3){geometry.scale(1,1/geometry.boundingBox.max.y,1);geometry.computeBoundingSphere();}
  const limit=[2200,160,40,28,28][kind],mesh=new T.InstancedMesh(geometry,material,limit),cells=new Map();
  for(const original of ROCK_DETAIL.filter(p=>kind>=3?p.kind===3&&(p.tone<.5?3:4)===kind:p.kind===kind)){
   const p={...original};
   if(kind>=3&&artSurface){
    // Exposed fragments follow the cliff's tangent plane. Standing a rock
    // upright on a steep face creates a hanging slab silhouette instead.
    const ground=artSurface(p.x,p.z),rotation=new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),ground.normal);
    rotation.multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),p.yaw));
    const position=new T.Vector3(p.x,ground.point.y-p.size*.12,p.z),size=new T.Vector3(p.size,p.size*.48,p.size*.65),matrix=new T.Matrix4().compose(position,rotation,size),v=new T.Vector3(),vertices=geometry.attributes.position;
    let bury=0;
    for(let i=0;i<vertices.count;i++){if(vertices.getY(i)>.22)continue;v.fromBufferAttribute(vertices,i).applyMatrix4(matrix);const under=artSurface(v.x,v.z);if(under)bury=Math.max(bury,v.y-under.point.y+.15);}
    position.y-=bury;p.y=position.y;p.transform=new T.Matrix4().compose(position,rotation,size);
   }
   const key=Math.floor(p.x/24)+','+Math.floor(p.z/24);if(!cells.has(key))cells.set(key,[]);cells.get(key).push(p);
  }
  for(const list of cells.values()){list.bounds=new T.Box3();let radius=0;for(const p of list){list.bounds.expandByPoint(new T.Vector3(p.x,p.y,p.z));radius=Math.max(radius,p.size);}list.bounds.expandByScalar(radius);}
  mesh.name=['Individual gravel stones','Scanned cobbles','Embedded boulders','Start canyon exposed faces','Start canyon broken slabs'][kind];mesh.userData.collision=false;mesh.frustumCulled=false;mesh.receiveShadow=true;mesh.castShadow=kind>=2;mesh.count=0;group.add(mesh);
  return{kind,mesh,cells,limit,distance:[48,100,180,330,330][kind]};
 });
 const frustum=new T.Frustum(),clip=new T.Matrix4(),pos=new T.Vector3(),q=new T.Quaternion(),scale=new T.Vector3(),matrix=new T.Matrix4(),up=new T.Vector3(0,1,0),sphere=new T.Sphere(),tint=new T.Color();
 group.update=camera=>{
  const stats={pebbles:0,cobbles:0,boulders:0,faces:0,triangles:0,drawCalls:0,examined:0};
  if(camera){camera.updateMatrixWorld();frustum.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));}
  for(const {kind,mesh,cells,limit,distance} of batches){
   mesh.count=0;const visible=[],candidates=[],wide=camera?.isOrthographicCamera&&(camera.top-camera.bottom)/camera.zoom>160;
   if(!camera||wide&&kind<2){mesh.visible=false;continue;}
   if(camera.isOrthographicCamera){for(const list of cells.values())if(frustum.intersectsBox(list.bounds))candidates.push(...list);}
   else for(let x=Math.floor((camera.position.x-distance)/24);x<=Math.floor((camera.position.x+distance)/24);x++)for(let z=Math.floor((camera.position.z-distance)/24);z<=Math.floor((camera.position.z+distance)/24);z++){const list=cells.get(x+','+z);if(list&&frustum.intersectsBox(list.bounds))candidates.push(...list);}
   stats.examined+=candidates.length;
   for(const p of candidates){pos.set(p.x,p.y,p.z);const d=camera.isOrthographicCamera?0:camera.position.distanceTo(pos);if(d>distance)continue;sphere.center.copy(pos);sphere.radius=p.size;if(frustum.intersectsSphere(sphere))visible.push({p,d});}
   visible.sort((a,b)=>a.d-b.d);
   for(const {p,d} of visible.slice(0,limit)){
    const fade=kind>=3?1:1-T.MathUtils.smoothstep(d,distance*.78,distance);pos.set(p.x,p.y-(1-fade)*p.size,p.z);q.setFromAxisAngle(up,p.yaw);scale.set(p.size*p.stretch,p.size*(kind>=3?.48:1),p.size*(kind>=3?.65:1));matrix.compose(pos,q,scale);mesh.setMatrixAt(mesh.count,p.transform||matrix);tint.setRGB(.83+p.tone*.22,.84+p.tone*.18,.82+p.tone*.17);mesh.setColorAt(mesh.count++,tint);
   }
   mesh.visible=mesh.count>0;mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
   stats[['pebbles','cobbles','boulders','faces','faces'][kind]]+=mesh.count;stats.triangles+=mesh.count*(mesh.geometry.index?.count||mesh.geometry.attributes.position.count)/3;if(mesh.count)stats.drawCalls++;
  }
  group.userData.stats=stats;return stats;
 };
 group.userData.placements=ROCK_DETAIL;
 group.dispose=()=>{for(const {mesh} of batches){mesh.geometry.dispose();mesh.material.dispose();mesh.dispose();}group.clear();group.removeFromParent();group.dispatchEvent({type:'dispose'});};
 return group;
}
