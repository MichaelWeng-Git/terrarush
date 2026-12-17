import * as THREE from '../vendor/three/three.module.js';
import {createPreviewFootprint} from './terrain-preview-footprint.js';

// A tiny, self-contained clay model. Store each vertex as quantized coordinates
// relative to the centre, plus a baked grey value.
// This runs at packaging time, or locally for an unsaved editor layout.
export function buildMenuGeometry({object}){
 const terrain=object.userData.terrain;
 const bounds=new THREE.Box3(),xyz=[],point=new THREE.Vector3(),normal=new THREE.Vector3();
 const light=new THREE.Vector3(-.55,.73,.39).normalize();
 function vertex(x,y,z,shade){
  xyz.push(x,y,z,Math.round(shade));
  bounds.expandByPoint(point.set(x,y,z));
 }
 if(terrain){
  const {nx,nz,step,x0,z0,heights:h}=terrain,footprint=createPreviewFootprint(terrain);
  const mask=footprint.coverage;
  footprint.texture.dispose();
  // At card resolution one reduced grid cell spans about one pixel.
  const stride=2;
  function hill(i){
   const x=i%nx,z=Math.floor(i/nx);
   normal.set(h[i-1]-h[i+1],2*step,h[i-nx]-h[i+nx]).normalize();
   const shade=93+103*Math.max(0,normal.dot(light))+10*normal.y;
   vertex(x0+x*step,h[i],z0+z*step,shade);
  }
  for(let z=1;z<nz-stride-1;z+=stride)for(let x=1;x<nx-stride-1;x+=stride){
   const a=z*nx+x,b=a+stride,c=a+nx*stride,d=c+stride;
   if(mask[a]+mask[b]+mask[c]+mask[d]<512)continue;
   hill(a);hill(c);hill(b);hill(b);hill(c);hill(d);
  }
 }
 const m=new THREE.Matrix4();
 // Only road pieces and bridge geometry. No props, vegetation or textures.
 for(const mesh of object.children){
  if(!mesh.isMesh)continue;
  const {attributes,index}=mesh.geometry,{position,normal:n,roadDetail}=attributes;
  const isRoad=Boolean(roadDetail);
  for(let instance=0;instance<(mesh.isInstancedMesh?mesh.count:1);instance++){
   if(mesh.isInstancedMesh)mesh.getMatrixAt(instance,m);else m.copy(mesh.matrix);
   for(let j=0;j<(index?.count??position.count);j++){
    const i=index?index.getX(j):j;
    point.fromBufferAttribute(position,i).applyMatrix4(m);
    if(n)normal.fromBufferAttribute(n,i).transformDirection(m);else normal.set(0,1,0);
    const detail=isRoad?roadDetail.getX(i):0;
    const tone=detail>1.5?220:detail>.5?65:isRoad?126:145;
    vertex(point.x,point.y+(detail>.5 ? .24 : 0),point.z,tone*(.62+.42*Math.max(0,normal.dot(light))));
   }
  }
 }
 const centre=bounds.getCenter(new THREE.Vector3()),size=bounds.getSize(new THREE.Vector3());
 const unit=30000/Math.max(size.x,size.y,size.z,1);
 const packed=new Int16Array(xyz.length+4);
 packed.set([1,size.z>=size.x?1:0,0,0]);
 for(let i=0;i<xyz.length;i+=4){
  packed[i+4]=Math.round((xyz[i]-centre.x)*unit);
  packed[i+5]=Math.round((xyz[i+1]-centre.y)*unit);
  packed[i+6]=Math.round((xyz[i+2]-centre.z)*unit);
  packed[i+7]=xyz[i+3];
 }
 return packed;
}
