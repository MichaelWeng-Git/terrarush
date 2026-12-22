import * as THREE from '../vendor/three/three.module.js';

// Static geometry is shared by many road instances. Build this once per shape,
// then visit only nearby triangles, including when the car is inside the empty
// bounding box of an arched bridge. Keep original face order for contact ties.
const cache=new WeakMap(),LEAF_SIZE=12;
export function collisionIndex(geometry){
  if(cache.has(geometry))return cache.get(geometry);
  const position=geometry.attributes.position,index=geometry.index;
  const count=index?index.count:position.count,faces=[];
  const vertex=new THREE.Vector3();
  const start=geometry.drawRange.start,end=Math.min(count,start+geometry.drawRange.count);
  for(let i=start;i<end;i+=3){
    const vertices=[0,1,2].map(offset=>index?index.getX(i+offset):i+offset);
    const bounds=new THREE.Box3();
    for(const v of vertices)bounds.expandByPoint(vertex.fromBufferAttribute(position,v));
    faces.push({vertices,faceIndex:Math.floor(i/3),bounds,center:bounds.getCenter(new THREE.Vector3())});
  }
  function build(faces){
    const bounds=new THREE.Box3(),centers=new THREE.Box3();
    for(const face of faces){bounds.union(face.bounds);centers.expandByPoint(face.center);}
    if(faces.length<=LEAF_SIZE)return {bounds,faces};
    const size=centers.getSize(new THREE.Vector3());
    const axis=size.x>=size.y&&size.x>=size.z?'x':size.y>=size.z?'y':'z';
    faces.sort((a,b)=>a.center[axis]-b.center[axis]||a.faceIndex-b.faceIndex);
    const middle=Math.floor(faces.length/2);
    return {bounds,left:build(faces.slice(0,middle)),right:build(faces.slice(middle))};
  }
  const root=build(faces),stack=[];
  const faceOrder=(a,b)=>a.faceIndex-b.faceIndex;
  const tree={
    query(bounds,ray=null,found=[]){
      found.length=0;
      stack.push(root);
      while(stack.length){
        const node=stack.pop();
        if(!node.bounds.intersectsBox(bounds)||(ray&&!ray.intersectsBox(node.bounds)))continue;
        if(node.faces){
          for(const face of node.faces)if(face.bounds.intersectsBox(bounds)&&(!ray||ray.intersectsBox(face.bounds)))found.push(face);
        }else stack.push(node.right,node.left);
      }
      return found.length>1?found.sort(faceOrder):found;
    },
  };
  cache.set(geometry,tree);return tree;
}
