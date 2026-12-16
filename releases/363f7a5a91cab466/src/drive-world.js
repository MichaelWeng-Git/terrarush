import * as THREE from '../vendor/three/three.module.js';
import {collisionIndex} from './drive-collision-index.js';

// Broad phase indexes static instances; narrow phase uses the actual replacement
// triangles. The imported layout and all instance transforms remain untouched.
const CELL=32;
const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
const local=new THREE.Vector3(),nearest=new THREE.Vector3(),normal=new THREE.Vector3();
const triangle=new THREE.Triangle(),matrix=new THREE.Matrix4();
export class DriveWorld {
  constructor(group){
    this.cells=new Map();this.colliders=[];this.box=new THREE.Box3();
    this.groundHeight=group.userData.groundHeight;
    this.terrain=group.userData.terrain;
    this.material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide});
    this.ray=new THREE.Raycaster();group.updateMatrixWorld(true);
    for(const batch of group.children){
      if(batch.userData.collision===false)continue;
      for(let i=0;i<batch.count;i++){
        batch.getMatrixAt(i,matrix);matrix.premultiply(batch.matrixWorld);
        const geometry=batch.geometry.userData.collisionGeometry||batch.geometry;
        const mesh=new THREE.Mesh(geometry,this.material);
        mesh.matrixAutoUpdate=false;mesh.matrix.copy(matrix);mesh.matrixWorld.copy(matrix);
        // The textured deck omits rail faces; its render bounds stop at road
        // height. Broad phase must enclose the actual collider, including rails.
        if(!geometry.boundingBox)geometry.computeBoundingBox();
        const bounds=geometry.boundingBox.clone().applyMatrix4(matrix);
        // Most shapes are far from the starting grid. Build their shared
        // triangle index on the first nearby query, without changing face order.
        const item={mesh,bounds,inverse:matrix.clone().invert(),get triangles(){return collisionIndex(geometry);}};
        this.colliders.push(item);this.box.union(bounds);
        this.visit(bounds,(key)=>{if(!this.cells.has(key))this.cells.set(key,[]);this.cells.get(key).push(item);});
      }
    }
    // The visible base plane also catches cars that fall off elevated tracks.
    this.groundHeight??=Math.min(-8,this.box.min.y-18);
  }
  visit(box,fn){
    for(let x=Math.floor(box.min.x/CELL);x<=Math.floor(box.max.x/CELL);x++)
      for(let y=Math.floor(box.min.y/CELL);y<=Math.floor(box.max.y/CELL);y++)
        for(let z=Math.floor(box.min.z/CELL);z<=Math.floor(box.max.z/CELL);z++)fn(`${x},${y},${z}`);
  }
  query(box){const found=new Set();this.visit(box,key=>{for(const item of this.cells.get(key)||[])if(item.bounds.intersectsBox(box))found.add(item);});return found;}
  raycast(origin,direction,distance,purpose='all'){
    const end=origin.clone().addScaledVector(direction,distance),box=new THREE.Box3().setFromPoints([origin,end]).expandByScalar(.02);
    this.ray.set(origin,direction);this.ray.near=0;this.ray.far=distance;
    let best=purpose!=='rail'?this.terrain?.raycast(origin,direction,distance)??null:null;
    if(this.groundHeight!==undefined&&purpose!=='rail'&&direction.y< -1e-8){
      const t=(this.groundHeight-origin.y)/direction.y;
      if(t>=0&&t<=distance&&(!best||t<best.distance))best={distance:t,point:origin.clone().addScaledVector(direction,t),normal:new THREE.Vector3(0,1,0),rail:false};
    }
    for(const item of this.query(box)){
      const geometry=item.mesh.geometry,positions=geometry.attributes.position;
      const ray=this.ray.ray.clone().applyMatrix4(item.inverse),localEnd=end.clone().applyMatrix4(item.inverse);
      const bounds=new THREE.Box3().setFromPoints([ray.origin,localEnd]).expandByScalar(1e-7);
      for(const face of item.triangles.query(bounds,ray)){
        const [ia,ib,ic]=face.vertices,rail=geometry.attributes.rail?.getX(ia)===1;
        if((purpose==='rail'&&!rail)||(purpose!=='all'&&purpose!=='rail'&&rail))continue;
        a.fromBufferAttribute(positions,ia);b.fromBufferAttribute(positions,ib);c.fromBufferAttribute(positions,ic);
        if(!ray.intersectTriangle(a,b,c,false,nearest))continue;
        const point=nearest.clone().applyMatrix4(item.mesh.matrixWorld),hitDistance=origin.distanceTo(point);
        if(hitDistance>distance||best&&hitDistance>=best.distance)continue;
        triangle.set(a,b,c).getNormal(normal);
        // A tipped wheel mount can enter the asphalt from above. A double-sided
        // ray must not then treat the road underside as a compressed spring.
        // Local +Y is the driving side, even on a rotated/banked road instance.
        if(purpose==='suspension'&&geometry.attributes.roadDetail?.getX(ia)>.5){
          const top=normal.clone();if(top.y<0)top.negate();top.transformDirection(item.mesh.matrixWorld);
          if(top.dot(direction)>=-1e-8)continue;
        }
        const n=normal.clone().transformDirection(item.mesh.matrixWorld);
        if(n.dot(direction)>0)n.negate();
        best={distance:hitDistance,point,normal:n,rail};
      }
    }
    return best;
  }
  // Contact correction for a spherical chassis sample. Unit-scale rigid instances
  // let us test in local coordinates without allocating transformed triangle sets.
  sphere(center,radius,purpose='all'){
    const box=new THREE.Box3().setFromCenterAndSize(center,new THREE.Vector3(radius*2,radius*2,radius*2));
    let best=purpose!=='rail'?this.terrain?.sphere(center,radius)??null:null;
    if(this.groundHeight!==undefined&&purpose!=='rail'&&center.y-radius<this.groundHeight){
      const depth=this.groundHeight-(center.y-radius);
      if(!best||depth>best.depth)best={depth,normal:new THREE.Vector3(0,1,0),point:new THREE.Vector3(center.x,this.groundHeight,center.z),rail:false};
    }
    for(const item of this.query(box)){
      local.copy(center).applyMatrix4(item.inverse);
      const positions=item.mesh.geometry.attributes.position;
      const bounds=new THREE.Box3().setFromCenterAndSize(local,new THREE.Vector3(radius*2,radius*2,radius*2));
      for(const face of item.triangles.query(bounds)){
        const [ia,ib,ic]=face.vertices,rail=item.mesh.geometry.attributes.rail?.getX(ia)===1;
        if((purpose==='rail'&&!rail)||((purpose==='body'||purpose==='camera')&&rail))continue;
        a.fromBufferAttribute(positions,ia);b.fromBufferAttribute(positions,ib);c.fromBufferAttribute(positions,ic);
        triangle.set(a,b,c);triangle.closestPointToPoint(local,nearest);
        const distance=local.distanceTo(nearest);
        if(!Number.isFinite(distance)||distance>=radius||distance<1e-7)continue;
        const depth=radius-distance;
        if(!best||depth>best.depth){
          normal.subVectors(local,nearest).multiplyScalar(1/distance).transformDirection(item.mesh.matrixWorld);
          best={depth,normal:normal.clone(),point:nearest.clone().applyMatrix4(item.mesh.matrixWorld),rail};
        }
      }
    }
    return best;
  }
  dispose(){this.material.dispose();this.cells.clear();this.colliders.length=0;}
}
