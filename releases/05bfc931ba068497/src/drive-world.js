import * as THREE from '../vendor/three/three.module.js';
import {collisionIndex} from './drive-collision-index.js';

// Broad phase indexes static instances; narrow phase uses the actual replacement
// triangles. The imported layout and all instance transforms remain untouched.
const CELL=32;
const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
const local=new THREE.Vector3(),nearest=new THREE.Vector3(),normal=new THREE.Vector3();
const triangle=new THREE.Triangle(),matrix=new THREE.Matrix4();
// Scratch values never escape a query. Only returned contacts own vectors.
const segmentEnd=new THREE.Vector3(),localEnd=new THREE.Vector3(),diameter=new THREE.Vector3();
const queryBox=new THREE.Box3(),localBox=new THREE.Box3(),localRay=new THREE.Ray();
const top=new THREE.Vector3();
export class DriveWorld {
  constructor(group){
    this.cells=new Map();this.colliders=[];this.box=new THREE.Box3();
    this.candidates=[];this.faces=[];this.neighborhoods=[];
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
  // Wheels and chassis straddle the same few cell boundaries for many steps.
  // Cache the ordered union of *static* cell contents, never a probe's hits.
  // Keep the cache bounded even when looking around a large editor course.
  nearby(box){
    const x0=Math.floor(box.min.x/CELL),y0=Math.floor(box.min.y/CELL),z0=Math.floor(box.min.z/CELL);
    const x1=Math.floor(box.max.x/CELL),y1=Math.floor(box.max.y/CELL),z1=Math.floor(box.max.z/CELL);
    const entries=this.neighborhoods;
    let items;
    for(const entry of entries){
      if(entry.x0===x0&&entry.y0===y0&&entry.z0===z0&&entry.x1===x1&&entry.y1===y1&&entry.z1===z1){
        items=entry.items;break;
      }
    }
    if(!items){
      if(x0===x1&&y0===y1&&z0===z1)items=this.cells.get(`${x0},${y0},${z0}`)||[];
      else{
        const unique=new Set();
        this.visit(box,key=>{for(const item of this.cells.get(key)||[])unique.add(item);});
        items=[...unique];
      }
      if(entries.length===12)entries.shift();
      entries.push({x0,y0,z0,x1,y1,z1,items});
    }
    const found=this.candidates;found.length=0;
    for(const item of items)if(item.bounds.intersectsBox(box))found.push(item);
    return found;
  }
  raycast(origin,direction,distance,purpose='all'){
    const end=segmentEnd.copy(origin).addScaledVector(direction,distance);
    const box=queryBox.makeEmpty().expandByPoint(origin).expandByPoint(end).expandByScalar(.02);
    this.ray.set(origin,direction);this.ray.near=0;this.ray.far=distance;
    let best=purpose!=='rail'?this.terrain?.raycast(origin,direction,distance)??null:null;
    if(this.groundHeight!==undefined&&purpose!=='rail'&&direction.y< -1e-8){
      const t=(this.groundHeight-origin.y)/direction.y;
      if(t>=0&&t<=distance&&(!best||t<best.distance))best={distance:t,point:origin.clone().addScaledVector(direction,t),normal:new THREE.Vector3(0,1,0),rail:false};
    }
    for(const item of this.nearby(box)){
      const geometry=item.mesh.geometry,positions=geometry.attributes.position;
      if(purpose==='rail'&&!geometry.attributes.rail)continue;
      const ray=localRay.copy(this.ray.ray).applyMatrix4(item.inverse);
      localEnd.copy(end).applyMatrix4(item.inverse);
      const bounds=localBox.makeEmpty().expandByPoint(ray.origin).expandByPoint(localEnd).expandByScalar(1e-7);
      for(const face of item.triangles.query(bounds,ray,this.faces)){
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
          top.copy(normal);if(top.y<0)top.negate();top.transformDirection(item.mesh.matrixWorld);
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
    const box=queryBox.setFromCenterAndSize(center,diameter.setScalar(radius*2));
    let best=purpose!=='rail'?this.terrain?.sphere(center,radius)??null:null;
    if(this.groundHeight!==undefined&&purpose!=='rail'&&center.y-radius<this.groundHeight){
      const depth=this.groundHeight-(center.y-radius);
      if(!best||depth>best.depth)best={depth,normal:new THREE.Vector3(0,1,0),point:new THREE.Vector3(center.x,this.groundHeight,center.z),rail:false};
    }
    for(const item of this.nearby(box)){
      if(purpose==='rail'&&!item.mesh.geometry.attributes.rail)continue;
      local.copy(center).applyMatrix4(item.inverse);
      const positions=item.mesh.geometry.attributes.position;
      const bounds=localBox.setFromCenterAndSize(local,diameter);
      for(const face of item.triangles.query(bounds,null,this.faces)){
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
  dispose(){this.material.dispose();this.cells.clear();this.colliders.length=this.faces.length=this.candidates.length=this.neighborhoods.length=0;}
}
