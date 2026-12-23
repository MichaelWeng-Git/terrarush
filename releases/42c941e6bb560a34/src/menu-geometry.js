import * as THREE from '../vendor/three/three.module.js';
import {createPreviewFootprint} from './terrain-preview-footprint.js';

export const MENU_FRAME_PADDING=1.04;
const CARD_WIDTH=250,ROAD_TONE=60;

// With the low viewing angle a 2 px strip projects to less than one pixel
// on transverse straights. Ease thin strips up to ~1.45 px in that view.
function roadMargin(width,metresPerPixel){
 return Math.max(0,Math.min(2.5*metresPerPixel-width,(3.1*metresPerPixel-width)/2));
}

// Use actual paired cross-sections, never join separate pieces across jumps.
// Widen only the card's ink, following the camber, and lift it clear of the
// coarser terrain along the shoulders. The racing mesh stays untouched.
function traceRoad(runs,m,metresPerPixel,vertex){
 if(runs?.length!==2||runs[0].side===runs[1].side)return;
 const [a,b]=runs.map(run=>run.sections);
 if(a.length!==b.length)return;
 const left=new THREE.Vector3(),right=new THREE.Vector3(),axis=new THREE.Vector3();
 const lastLeft=new THREE.Vector3(),lastRight=new THREE.Vector3();
 const put=p=>vertex(p.x,p.y,p.z,ROAD_TONE);
 let lastMargin=0;
 for(let i=0;i<a.length;i++){
  left.fromArray(a[i].outer).applyMatrix4(m);
  right.fromArray(b[i].outer).applyMatrix4(m);
  axis.subVectors(right,left);
  const margin=roadMargin(axis.length(),metresPerPixel);
  axis.normalize();
  left.addScaledVector(axis,-margin);
  right.addScaledVector(axis,margin);
  left.y+=.24+margin*.54;
  right.y+=.24+margin*.54;
  if(i&&(margin||lastMargin)){
   put(lastLeft);put(lastRight);put(left);
   put(lastRight);put(left);put(right);
  }
  lastLeft.copy(left);lastRight.copy(right);lastMargin=margin;
 }
}

// A tiny, self-contained clay model. Store each vertex as quantized coordinates
// relative to the centre, plus a baked grey value.
// This runs at packaging time, or locally for an unsaved editor layout.
export function buildMenuGeometry({object,markers=[],document,previewTerrain}){
 // A city race has streets beneath it. Its card alone uses the baked relief.
 const terrain=object.userData.terrain??previewTerrain;
 const turnCard=terrain?terrain.nz>=terrain.nx:null;
 const bounds=new THREE.Box3(),xyz=[],point=new THREE.Vector3(),normal=new THREE.Vector3();
 function vertex(x,y,z,shade){
  xyz.push(x,y,z,Math.round(shade));
  bounds.expandByPoint(point.set(x,y,z));
 }
 if(terrain){
  const {nx,nz,step,x0,z0,heights:h}=terrain,footprint=createPreviewFootprint(terrain);
  // The initial card view turns long north/south layouts a quarter turn.
  // Light both from the same side of the card, with a broad overhead fill.
  const light=turnCard?new THREE.Vector3(-43,50,27):new THREE.Vector3(-27,50,-43);
  const mask=footprint.coverage;
  footprint.texture.dispose();
  // At card resolution one reduced grid cell spans about one pixel.
  const stride=2;
  function hill(i){
   const x=i%nx,z=Math.floor(i/nx);
   normal.set(h[i-1]-h[i+1],2*step,h[i-nx]-h[i+nx]).normalize();
   const shade=126+normal.dot(light);
   vertex(x0+x*step,h[i],z0+z*step,shade);
  }
  for(let z=1;z<nz-stride-1;z+=stride)for(let x=1;x<nx-stride-1;x+=stride){
   const a=z*nx+x,b=a+stride,c=a+nx*stride,d=c+stride;
   if(mask[a]+mask[b]+mask[c]+mask[d]<512)continue;
   hill(a);hill(c);hill(b);hill(b);hill(c);hill(d);
  }
 }
 const m=new THREE.Matrix4();
 const centreHint=bounds.getCenter(new THREE.Vector3());
 let radius=0;
 for(let i=0;i<xyz.length;i+=4)radius=Math.max(radius,Math.hypot(xyz[i]-centreHint.x,xyz[i+2]-centreHint.z));
 const metresPerPixel=2*MENU_FRAME_PADDING*radius/CARD_WIDTH;
 const gates=new Map();
 for(const {index} of markers){
  const block=document?.blocks[index];
  if(!block||/Wide|Plane/.test(block.t))continue;
  const width=block.widths?(block.widths[0]+block.widths[1])/2:10;
  gates.set(index,1+2*roadMargin(width,metresPerPixel)/width);
 }
 // Only road pieces and bridge geometry. No props, vegetation or textures.
 for(const mesh of object.children){
  if(!mesh.isMesh)continue;
  const {attributes,index}=mesh.geometry,{position,roadDetail,rail}=attributes;
  const isRoad=Boolean(roadDetail);
  for(let instance=0;instance<(mesh.isInstancedMesh?mesh.count:1);instance++){
   if(mesh.isInstancedMesh)mesh.getMatrixAt(instance,m);else m.copy(mesh.matrix);
   traceRoad(mesh.geometry.userData.railRuns,m,metresPerPixel,vertex);
   const gateScale=gates.get(mesh.userData.indices?.[instance]);
   for(let j=0;j<(index?.count??position.count);j++){
    const i=index?index.getX(j):j;
    point.fromBufferAttribute(position,i);
    const detail=isRoad?roadDetail.getX(i):0;
    // Curbs and rails are sub-pixel at card size. Give them the same ink
    // as the asphalt so they can't break the line on longer courses.
    const onRoute=detail>.5||rail?.getX(i)>.5;
    // Scale the actual gantry in its local frame; leave the deck in place.
    if(gateScale>1&&!onRoute&&point.y>=0)point.multiplyScalar(gateScale);
    point.applyMatrix4(m);
    const tone=onRoute?ROAD_TONE:isRoad?107:132;
    vertex(point.x,point.y+(detail>.5 ? .24 : 0),point.z,tone);
   }
  }
 }
 const centre=bounds.getCenter(new THREE.Vector3()),size=bounds.getSize(new THREE.Vector3());
 const unit=30000/Math.max(size.x,size.y,size.z,1);
 const packed=new Int16Array(xyz.length+4);
 packed.set([1,Number(turnCard??(size.z>=size.x)),0,0]);
 for(let i=0;i<xyz.length;i+=4){
  packed[i+4]=Math.round((xyz[i]-centre.x)*unit);
  packed[i+5]=Math.round((xyz[i+1]-centre.y)*unit);
  packed[i+6]=Math.round((xyz[i+2]-centre.z)*unit);
  packed[i+7]=xyz[i+3];
 }
 return packed;
}
