import * as THREE from '../vendor/three/three.module.js';
import {geologySurface} from './canyon-geology.js';
import {DESERT_FIELD as F} from './desert-surface.js';

// Real ground relief for the art surface: cuesta benches, hummocks, dunes,
// carved washes, gullies and stepped strata, as geometry that casts shadows.
// The terrain meshes are rebuilt at RELIEF_DETAIL times the collision grid.
// Collision heights, raycasts and contact triangles are not touched, and the
// baked mask holds the relief at zero beside roads, gates and jump corridors.
export const RELIEF_DETAIL=2;

// ---- the ground shader's noise, in 32-bit float like the GPU, so painted
// sand, stone and grit line up with the geometry they describe ----
const f=Math.fround,fract=v=>f(v-Math.floor(v));
function hash(x,z){
  let a=fract(f(x*f(.1031))),b=fract(f(z*f(.1031))),c=a;
  const d=f(f(a*f(b+33.33))+f(f(b*f(c+33.33))+f(c*f(a+33.33))));
  a=f(a+d);b=f(b+d);c=f(c+d);return fract(f(f(a+b)*c));
}
export function noise(x,z){
  const ix=Math.floor(x),iz=Math.floor(z);let u=x-ix,v=z-iz;u=u*u*(3-2*u);v=v*v*(3-2*v);
  const a=hash(ix,iz),b=hash(ix+1,iz),c=hash(ix,iz+1),d=hash(ix+1,iz+1);
  return a+(b-a)*u+(c+(d-c)*u-a-(b-a)*u)*v;
}
export const fbm=(x,z)=>noise(x,z)*.5+noise(x*2.03+13.1,z*2.03+13.1)*.25+noise(x*4.01-7.7,z*4.01-7.7)*.125+noise(x*8.07+3.3,z*8.07+3.3)*.0625;
export const smooth=(a,b,v)=>{const t=Math.min(1,Math.max(0,(v-a)/(b-a)));return t*t*(3-2*t);};
export function field(x,z){
  const region=noise(x*.0037+8.1,z*.0037+2.6)-.5;
  const wx=.83*x+.56*z,wz=(-.56*x+.83*z)*.42;
  const drift=smooth(.50,.74,fbm(wx*F.driftScale*1.5+F.driftOffset[0],wz*F.driftScale*1.5+F.driftOffset[1])+region*.24-.035);
  const wash=1-smooth(.012,.05,Math.abs(fbm(x*F.washScale+F.washOffset[0],z*F.washScale+F.washOffset[1])-F.washLevel));
  const slab=smooth(.60,.635,fbm(x*F.slabScale+F.slabOffset[0],z*F.slabScale+F.slabOffset[1]));
  return{drift,wash,slab,wx,wz};
}

// Metres added to the art surface at (x,z). y and up describe the smooth base.
export function reliefHeight(x,z,y,up){
  const g=field(x,z),flat=smooth(.80,.93,up),steep=1-smooth(.74,.93,up);
  // Cuestas: a short scarp, then a long back slope down to the next scarp.
  const benches=smooth(.40,.58,noise(x*.011+2.2,z*.011+9.4))*(1-g.drift*.9);
  const t=fbm(x*.024+4.7,z*.024+1.3)*8+noise(x*.21+3.1,z*.21+3.1)*.42,ft=t-Math.floor(t);
  let h=(smooth(0,.2,ft)-ft)*1.5*benches*flat;
  h+=(noise(x*.14+11,z*.14+11)-.5)*1.0+(noise(x*.37-3,z*.37-3)-.5)*.42;
  // Sand piles up into low dunes with crests across the wind; washes are cut in.
  h+=g.drift*(.3+(noise(g.wx*.55+17,g.wz*.3+17)-.5)*.9)*flat;
  h-=g.wash*.75*flat;
  // Slopes are gullied; cliffs break into strata ledges.
  const rill=1-Math.abs(2*noise(x*.085+31,z*.085+7)-1);
  h-=rill*rill*rill*1.3*(1-flat)*(1-steep*.5);
  const q=y/1.9+noise(x*.045+5,z*.045+5)*1.2,fq=q-Math.floor(q);
  h+=(smooth(0,.45,fq)-fq)*.75*steep;
  return h;
}

export function buildDesertRelief(terrain,base,mask,detail=RELIEF_DETAIL){
  const {nx,nz,x0,z0,step}=terrain,fx=(nx-1)*detail+1,fz=(nz-1)*detail+1,fine=step/detail,heights=new Float32Array(fx*fz);
  const at=(x,z)=>base[Math.min(nz-1,Math.max(0,z))*nx+Math.min(nx-1,Math.max(0,x))];
  const cubic=(a,b,c,d,t)=>b+.5*t*(c-a+t*(2*a-5*b+4*c-d+t*(3*(b-c)+d-a)));
  for(let z=0;z<fz;z++)for(let x=0;x<fx;x++){
    const ix=Math.min(nx-2,Math.floor(x/detail)),iz=Math.min(nz-2,Math.floor(z/detail)),u=x/detail-ix,v=z/detail-iz,i=iz*nx+ix;
    // The accepted surface exactly, as its own triangles.
    const flat=u+v<=1?base[i]+(base[i+1]-base[i])*u+(base[i+nx]-base[i])*v:base[i+nx+1]-(base[i+nx+1]-base[i+nx])*(1-u)-(base[i+nx+1]-base[i+1])*(1-v);
    const m=((mask[i]*(1-u)+mask[i+1]*u)*(1-v)+(mask[i+nx]*(1-u)+mask[i+nx+1]*u)*v)/255;
    if(m<=0){heights[z*fx+x]=flat;continue;}
    const row=k=>cubic(at(ix-1,iz+k),at(ix,iz+k),at(ix+1,iz+k),at(ix+2,iz+k),u);
    const round=cubic(row(-1),row(0),row(1),row(2),v);
    const dx=(at(ix+1,iz)-at(ix-1,iz)+at(ix+2,iz+1)-at(ix,iz+1))/(4*step),dz=(at(ix,iz+1)-at(ix,iz-1)+at(ix+1,iz+2)-at(ix+1,iz))/(4*step);
    const y=flat+(round-flat)*m;
    heights[z*fx+x]=y+reliefHeight(x0+x*fine,z0+z*fine,y,1/Math.hypot(dx,1,dz))*m;
  }
  return{heights,nx:fx,nz:fz,x0,z0,step:fine,detail};
}

// Only pass the grid dimensions and art layers. The live collision field
// must stay available to the driver while the desert is being calculated.
export async function prepareDesertRelief({nx,nz,x0,z0,step,group},base,mask){
  if(!base||!mask||typeof Worker==='undefined')return null;
  let worker,timer;
  try{
    worker=new Worker(new URL('./desert-relief-worker.js',import.meta.url),{type:'module'});
    return await new Promise(resolve=>{
      timer=setTimeout(()=>resolve(null),8000);
      worker.onmessage=event=>resolve(event.data);
      worker.onerror=event=>{event.preventDefault();resolve(null);};
      const patches=group.children.map(mesh=>mesh.geometry.boundingBox);
      worker.postMessage({grid:{nx,nz,x0,z0,step},base,mask,patches});
    });
  }catch{return null;}
  finally{clearTimeout(timer);worker?.terminate();}
}

export function buildReliefPatch({heights,nx,nz,x0,z0,step},box){
  const ox=Math.round((box.min.x-x0)/step),oz=Math.round((box.min.z-z0)/step),w=Math.round((box.max.x-box.min.x)/step),h=Math.round((box.max.z-box.min.z)/step);
  const positions=new Float32Array((w+1)*(h+1)*3),normals=new Float32Array(positions.length),indices=(w+1)*(h+1)<=65535?new Uint16Array(w*h*6):new Uint32Array(w*h*6);
  for(let z=0,n=0;z<=h;z++)for(let x=0;x<=w;x++,n+=3){
    const gx=ox+x,gz=oz+z;
    positions[n]=x0+gx*step;positions[n+1]=heights[gz*nx+gx];positions[n+2]=z0+gz*step;
    // Shared field derivatives: no lighting seams between patches.
    const dx=(heights[gz*nx+Math.min(nx-1,gx+1)]-heights[gz*nx+Math.max(0,gx-1)])/(2*step),dz=(heights[Math.min(nz-1,gz+1)*nx+gx]-heights[Math.max(0,gz-1)*nx+gx])/(2*step),l=Math.hypot(dx,1,dz);
    normals[n]=-dx/l;normals[n+1]=1/l;normals[n+2]=-dz/l;
  }
  for(let z=0,n=0;z<h;z++)for(let x=0;x<w;x++){const i=z*(w+1)+x;indices[n++]=i;indices[n++]=i+w+1;indices[n++]=i+1;indices[n++]=i+1;indices[n++]=i+w+1;indices[n++]=i+w+2;}
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));geometry.setAttribute('normal',new THREE.BufferAttribute(normals,3));
  geometry.setIndex(new THREE.BufferAttribute(indices,1));geometry.computeBoundingBox();geometry.computeBoundingSphere();
  return geometry;
}

// The worker transfers typed arrays directly. Avoid scanning every vertex
// for bounds a second time when the driver is already on the track.
export function restoreSceneryMesh(data){
  const geometry=new THREE.BufferGeometry();
  for(const [name,attribute] of Object.entries(data.attributes)){
    geometry.setAttribute(name,new THREE.BufferAttribute(attribute.array,attribute.itemSize));
  }
  geometry.setIndex(new THREE.BufferAttribute(data.indices,1));
  geometry.boundingBox=new THREE.Box3().copy(data.box);
  geometry.boundingSphere=new THREE.Sphere().copy(data.sphere);
  return geometry;
}

export function applyDesertRelief(terrain,mask,prepared=null){
  if(!mask||terrain.desertRelief||!terrain.visualHeights)return;
  if(mask.length!==terrain.nx*terrain.nz)throw new Error('Relief mask dimensions do not match this track.');
  const relief=prepared??buildDesertRelief(terrain,terrain.visualHeights,mask);
  terrain.desertRelief=relief;
  terrain.visualSurface=geologySurface(relief,relief.heights);
  for(const [i,mesh] of terrain.group.children.entries()){
    const old=mesh.geometry,box=old.boundingBox;
    const geometry=relief.patches?restoreSceneryMesh(relief.patches[i]):buildReliefPatch(relief,box);
    const slot=terrain.geometries?.indexOf(old);if(slot>=0)terrain.geometries[slot]=geometry;
    mesh.geometry=geometry;old.dispose();
  }
  delete relief.patches;
}

// Relief patches are indexed in consecutive rows. Bound each strip by the
// full patch height and both of its edge rows. Restrict each pass to a single
// contiguous range, with independent limits for the eye and the sun.
export function terrainRanges(terrain){
  if(!terrain.desertRelief)return [];
  const patches=[];
  for(const mesh of terrain.group.children){
    const g=mesh.geometry,positions=g.attributes.position,box=g.boundingBox;
    const width=Math.round((box.max.x-box.min.x)/terrain.desertRelief.step),rows=g.index.count/(6*width);
    if(!Number.isInteger(rows)||width<=0||positions.count!==(width+1)*(rows+1))continue;
    const strips=[],bounds=box.clone().applyMatrix4(mesh.matrixWorld).expandByScalar(.01);
    for(let z=0;z<rows;z+=8){
      const end=Math.min(z+8,rows),strip=box.clone();
      strip.min.z=positions.getZ(z*(width+1));
      strip.max.z=positions.getZ(end*(width+1));
      strips.push({box:strip.applyMatrix4(mesh.matrixWorld).expandByScalar(.01),start:z*width*6,end:end*width*6});
    }
    const eye={start:0,count:0},light={start:0,count:0};
    function clip(frustum,range){
      range.count=0;
      if(!frustum.intersectsBox(bounds))return;
      let i=0,j=strips.length-1;
      while(i<=j&&!frustum.intersectsBox(strips[i].box))i++;
      if(i>j)return;
      while(j>i&&!frustum.intersectsBox(strips[j].box))j--;
      range.start=strips[i].start;
      range.count=strips[j].end-range.start;
    }
    mesh.onBeforeShadow=()=>g.setDrawRange(light.start,light.count);
    mesh.onAfterShadow=()=>g.setDrawRange(eye.start,eye.count);
    patches.push({
      update(view,shadow){
        clip(view,eye);clip(shadow,light);
        mesh.visible=!!(eye.count||light.count);
        mesh.castShadow=light.count>0;
        g.setDrawRange(eye.start,eye.count);
      },
      restore(){
        mesh.visible=mesh.castShadow=true;
        g.setDrawRange(0,Infinity);
        delete mesh.onBeforeShadow;delete mesh.onAfterShadow;
      }
    });
  }
  return patches;
}
