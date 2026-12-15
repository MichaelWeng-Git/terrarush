import * as THREE from '../vendor/three/three.module.js';
import {mergeGeometries} from '../vendor/three/BufferGeometryUtils.js';

// Wide portal openings keep the full lower road and its barriers clear.
// The legs continue beneath the local slope; no exposed square plinths.
export function createBridgeSupports(terrain){
  const parts=[],columns=[];
  const box=(x,y,z,w,h,d)=>{const g=new THREE.BoxGeometry(w,h,d).toNonIndexed();g.translate(x,y,z);parts.push(g);};
  for(const [z,top] of [[-116,149.3],[-84,144.3]]){
    // Keep the upper portal legs outside the widened landing lane.
    const half=top>145?11:9, left=180-half, right=180+half;
    const bases=[left,right].map(x=>Math.min(...[-1,0,1].flatMap(dx=>[-1,0,1].map(dz=>terrain.surface(x+dx,z+dz).point.y)))-.7);
    for(const [i,x] of [left,right].entries())columns.push({x,z,base:bases[i],top});
    const shape=new THREE.Shape();
    shape.moveTo(left-.9,bases[0]);shape.lineTo(left-.9,top-.12);
    shape.quadraticCurveTo(left-.9,top,left-.78,top);
    shape.lineTo(right+.78,top);shape.quadraticCurveTo(right+.9,top,right+.9,top-.12);
    shape.lineTo(right+.9,bases[1]);shape.lineTo(right-.9,bases[1]);
    shape.lineTo(right-.9,top-4);
    shape.bezierCurveTo(right-.9,top-1.2,right-1.2,top-.65,right-2.5,top-.65);
    shape.quadraticCurveTo(180,top-.5,left+2.5,top-.65);
    shape.bezierCurveTo(left+1.2,top-.65,left+.9,top-1.2,left+.9,top-4);
    shape.lineTo(left+.9,bases[0]);shape.closePath();
    const pier=new THREE.ExtrudeGeometry(shape,{depth:1.6,steps:1,curveSegments:24,bevelEnabled:true,bevelSize:.04,bevelThickness:.04,bevelSegments:3});
    pier.translate(0,0,z-.8);parts.push(pier);
  }
  // The lower span is supported only from below its original 144.3 m underside.
  for(const x of [176.5,183.5])box(x,143.7,-100,.8,1.2,33.6);
  box(180,143.8,-116,22.8,1,1.6);
  const geometry=mergeGeometries(parts);for(const p of parts)p.dispose();
  geometry.setAttribute('rail',new THREE.Float32BufferAttribute(new Array(geometry.attributes.position.count).fill(0),1));
  geometry.computeBoundingBox();geometry.computeBoundingSphere();
  const material=new THREE.MeshStandardMaterial({color:0x9a9e9b,metalness:0,roughness:1});
  const mesh=new THREE.InstancedMesh(geometry,material,1);mesh.setMatrixAt(0,new THREE.Matrix4());
  mesh.name='Wide bridge portal piers';mesh.userData.indices=[];mesh.userData.columns=columns;
  mesh.castShadow=mesh.receiveShadow=true;mesh.computeBoundingBox();mesh.computeBoundingSphere();
  return mesh;
}

// A shallow, smoothly undulating soffit replaces the blue exposed underside.
// It stays within 0.3 m below the old slab: the space beneath remains a bridge,
// rather than filling the lower lane with an earthen wall.
export function createBridgeSoffit(root,document,material){
  const parts=[],matrix=new THREE.Matrix4(),gray=new THREE.Color(0x9a9e9b);
  for(const batch of root.children){
    if(!batch.isInstancedMesh||!batch.geometry.attributes.roadDetail)continue;
    const indices=batch.userData.indices;
    if(!indices?.some(i=>document.blocks[i].t==='tr:TurnShort'&&document.blocks[i].y===30))continue;
    const source=batch.geometry,detail=source.attributes.roadDetail,position=source.attributes.position;
    // Keep asphalt and barriers untouched; neutralize only exposed slab faces.
    const clone=source.clone(),colors=clone.attributes.color;
    for(let i=0;i<position.count;i++)if(detail.getX(i)<.5&&source.attributes.rail.getX(i)!==1)colors.setXYZ(i,gray.r,gray.g,gray.b);
    clone.userData={...source.userData,collisionGeometry:source.userData.collisionGeometry||source};batch.geometry=clone;
    for(let instance=0;instance<batch.count;instance++){
      batch.getMatrixAt(instance,matrix);
      const coordinates=[],uv=[];
      for(let i=0;i<position.count;i+=3){
        if(detail.getX(i)<.5)continue;
        // Use each original top face's own vertices. This keeps the same rounded
        // outline, with no skin bridging an open jump mouth or another roadway.
        for(const j of [0,2,1]){
          const p=new THREE.Vector3().fromBufferAttribute(position,i+j);
          const r=Math.hypot(p.x-30,p.z-10),across=(r-30)/5,angle=Math.atan2(10-p.z,30-p.x);
          const dip=.23*Math.max(0,1-across*across)*(.8+.2*Math.sin(angle*7));
          p.y-=.72+dip;p.applyMatrix4(matrix);coordinates.push(...p);uv.push(0,0);
        }
      }
      const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(coordinates,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.computeVertexNormals();parts.push(g);
    }
    root.userData.terrain.geometries.push(clone);
  }
  if(!parts.length)return null;
  const geometry=mergeGeometries(parts);for(const part of parts)part.dispose();geometry.computeBoundingBox();geometry.computeBoundingSphere();
  const mesh=new THREE.InstancedMesh(geometry,material,1);mesh.setMatrixAt(0,new THREE.Matrix4());mesh.userData.indices=[];
  mesh.name='Smooth neutral bridge soffit';mesh.castShadow=mesh.receiveShadow=true;mesh.computeBoundingBox();mesh.computeBoundingSphere();return mesh;
}
