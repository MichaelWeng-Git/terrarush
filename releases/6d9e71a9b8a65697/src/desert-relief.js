import * as THREE from '../vendor/three/three.module.js';
import {buildInSlices,buildNow} from './drive-build.js';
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

export function buildDesertRelief(...args){return buildNow(reliefSteps(...args));}
function* reliefSteps(terrain,base,mask,detail=RELIEF_DETAIL){
  const {nx,nz,x0,z0,step}=terrain,fx=(nx-1)*detail+1,fz=(nz-1)*detail+1,fine=step/detail,heights=new Float32Array(fx*fz);
  const at=(x,z)=>base[Math.min(nz-1,Math.max(0,z))*nx+Math.min(nx-1,Math.max(0,x))];
  const cubic=(a,b,c,d,t)=>b+.5*t*(c-a+t*(2*a-5*b+4*c-d+t*(3*(b-c)+d-a)));
  for(let z=0;z<fz;z++)for(let x=0;x<fx;x++){
    if(!(x%256))yield;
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
export async function prepareDesertRelief(terrain,base,mask){
  if(!base||!mask)return null;
  const result=await workerRelief(terrain,base,mask);
  if(result)return result;
  // If a browser blocks module workers, keep the same fine grid. Stage
  // patches off-scene so the old course stays complete until the swap.
  function* fallback(){
    const relief=yield* reliefSteps(terrain,base,mask);
    relief.patches=[];
    for(const mesh of terrain.group.children){
      yield;
      relief.patches.push(buildReliefPatch(relief,mesh.geometry.boundingBox));
    }
    return relief;
  }
  return buildInSlices(fallback());
}
async function workerRelief({nx,nz,x0,z0,step,group},base,mask){
  if(typeof Worker==='undefined')return null;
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
  if(data.isBufferGeometry)return data;
  const geometry=new THREE.BufferGeometry();
  for(const [name,attribute] of Object.entries(data.attributes)){
    geometry.setAttribute(name,new THREE.BufferAttribute(attribute.array,attribute.itemSize));
  }
  geometry.setIndex(new THREE.BufferAttribute(data.indices,1));
  if(data.tileHeights)geometry.userData.tileHeights=data.tileHeights;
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

// A grid line is an exact cross section of the opaque, continuous terrain.
// If every ray to a box passes below the same nearer cross section, each
// ray must already have hit the terrain. Only use this for the racing eye,
// never for the shadow camera or an overview.
export function terrainOcclusion(terrain,camera){
  const grid=terrain.desertRelief;
  if(!grid||!camera.isPerspectiveCamera||!terrain.group.visible||
    !terrain.group.matrixWorld.equals(identity)||!terrain.material.visible||
    terrain.material.transparent||!terrain.material.depthWrite||terrain.material.wireframe)return null;
  const {heights,nx,nz,x0,z0,step}=grid,e=camera.matrixWorld.elements;
  const x=(e[12]-x0)/step,z=(e[14]-z0)/step,y=e[13];
  // Bound the entire near plane, including the corners. If it clips into
  // the ground or leaves the grid, there is no safe occlusion guarantee.
  const p=camera.projectionMatrix.elements;
  const radius=camera.near*Math.hypot(1,(1+Math.abs(p[8]))/p[0],(1+Math.abs(p[9]))/p[5])+.05;
  const r=radius/step;
  if(x<r||z<r||x+r>nx-1||z+r>nz-1)return null;
  for(let j=Math.floor(z-r);j<=Math.ceil(z+r);j++)for(let i=Math.floor(x-r);i<=Math.ceil(x+r);i++){
    if(heights[j*nx+i]>=y-radius)return null;
  }
  function hidden(x1,z1,x2,z2,top){
    const a=(x1-x0)/step-x,b=(z1-z0)/step-z,c=(x2-x0)/step-x,d=(z2-z0)/step-z;
    // Wide chase views include slopes nearly parallel to the optical axis.
    // Cross the grid perpendicular to each target's longer separation.
    const alongX=Math.max(a,-c)>Math.max(b,-d),sign=(alongX?a:b)>0?1:-1;
    const depth=alongX?x:z,lateral=alongX?z:x,stride=alongX?1:nx,across=alongX?nx:1;
    const limit=alongX?nx:nz,width=alongX?nz:nx,firstLine=Math.round(depth+sign*(16+r));
    const front=sign>0?(alongX?a:b):-(alongX?c:d);
    if(front<24+r)return false;
    const back=sign>0?(alongX?c:d):-(alongX?a:b);
    const left=alongX?b:a,right=alongX?d:c;
    // The extreme slopes occur at box corners. Pick the nearer or farther
    // edge for each one according to its sign relative to the camera.
    const lo=left/(left<0?front:back),hi=right/(right<0?back:front);
    const slope=(top-y)/(top>y?front:back);
    // Missing a ridge only costs a draw. Probe one line every 20 metres,
    // with clearance below the ridge and in front of the target.
    for(let line=firstLine;line>=0&&line<limit;line+=sign*20){
      const distance=sign*(line-depth);
      if(distance>front-5)break;
      const start=Math.floor(lateral+lo*distance),end=Math.ceil(lateral+hi*distance);
      if(start<0||end>=width)break;
      const ceiling=y+slope*distance+.4;
      let i=line*stride+start*across,last=line*stride+end*across;
      while(i<=last&&heights[i]>ceiling)i+=across;
      if(i>last)return true;
    }
    return false;
  }
  return {
    box:({min,max})=>hidden(min.x,min.z,max.x,max.z,max.y),
    sphere:({center:{x,y,z},radius:r})=>hidden(x-r,z-r,x+r,z+r,y+r),
  };
}
const identity=new THREE.Matrix4();

// Relief patches are indexed in consecutive rows. Bound each strip by
// all its vertices, including both edge rows. Restrict each pass to a single
// contiguous range, with independent limits for the eye and the sun.
export function terrainRanges(terrain){return buildNow(rangeSteps(terrain));}
export function prepareTerrainRanges(terrain){return buildInSlices(rangeSteps(terrain));}

function* rangeSteps(terrain){
  if(!terrain.desertRelief)return [];
  const patches=[],templates=new Map();
  for(const mesh of terrain.group.children){
    yield;
    const g=mesh.geometry,positions=g.attributes.position,box=g.boundingBox;
    const width=Math.round((box.max.x-box.min.x)/terrain.desertRelief.step),rows=g.index.count/(6*width);
    if(!Number.isInteger(rows)||width<=0||positions.count!==(width+1)*(rows+1))continue;
    const strips=[],bounds=box.clone().applyMatrix4(mesh.matrixWorld).expandByScalar(.01);
    // The thin last column is cheaper as a single static row range.
    if(width>16){patches.push(tiledPatch(mesh,width,rows,bounds,templates));continue;}
    for(let z=0;z<rows;z+=8){
      const end=Math.min(z+8,rows),strip=box.clone();
      strip.min.z=positions.getZ(z*(width+1));
      strip.max.z=positions.getZ(end*(width+1));
      strip.min.y=Infinity;strip.max.y=-Infinity;
      for(let i=z*(width+1);i<(end+1)*(width+1);i++){
        const y=positions.getY(i);
        strip.min.y=Math.min(strip.min.y,y);strip.max.y=Math.max(strip.max.y,y);
      }
      strips.push({box:strip.applyMatrix4(mesh.matrixWorld).expandByScalar(.01),start:z*width*6,end:end*width*6});
    }
    const eye={start:0,count:0},light={start:0,count:0};
    function clip(frustum,range,occlusion){
      range.count=0;
      if(!frustum.intersectsBox(bounds)||occlusion?.box(bounds))return;
      let i=0,j=strips.length-1;
      while(i<=j&&(!frustum.intersectsBox(strips[i].box)||occlusion?.box(strips[i].box)))i++;
      if(i>j)return;
      while(j>i&&(!frustum.intersectsBox(strips[j].box)||occlusion?.box(strips[j].box)))j--;
      range.start=strips[i].start;
      range.count=strips[j].end-range.start;
    }
    mesh.onBeforeShadow=()=>g.setDrawRange(light.start,light.count);
    mesh.onAfterShadow=()=>g.setDrawRange(eye.start,eye.count);
    patches.push({
      update(view,shadow,occlusion){
        clip(view,eye,occlusion);clip(shadow,light);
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
// Keep one draw per patch per pass. A single index buffer holds three
// consecutive regions: camera only, shared, shadow only. Moving the camera
// never changes positions, normals, UVs, or the triangles within a tile.
export function tileRanges(mesh,bounds,tiles){
  const g=mesh.geometry,index=g.index;
  let eyeCount=0,lightStart=0,lightCount=0,first,last,gapStart,gapEnd,reordered=false;
  const eye=()=>g.setDrawRange(0,eyeCount);
  mesh.onBeforeShadow=()=>g.setDrawRange(lightStart,lightCount);
  mesh.onAfterShadow=eye;
  index.setUsage(THREE.DynamicDrawUsage);
  // Keep equal-sized tiles in their existing slots when they still belong to
  // the same pass. A single tile leaving view no longer shifts the rest of a
  // whole patch. Partial boundary tiles retain the original ordered packing.
  const stride=tiles[0]?.indices.length;
  const slots=tiles.every(t=>t.indices.length===stride)?new Array(tiles.length):null;
  const lengths=[0,0,0,0];
  function pack(mask,cursor){
    const start=cursor,end=start+lengths[mask];
    for(const tile of tiles)if(tile.mask===mask){
      if(slots){
        if(tile.offset>=start&&tile.offset<end)continue;
        // An old slot can still point at a tile moved by an earlier pass.
        while(slots[cursor/stride]?.offset===cursor&&slots[cursor/stride].mask===mask)cursor+=stride;
        slots[cursor/stride]=tile;
      }
      if(tile.offset!==cursor){
        index.array.set(tile.indices,cursor);
        tile.offset=cursor;
        // Writes advance in slot order. Keep the widest untouched interval
        // so two isolated changes need not upload all the tiles in between.
        if(last&&cursor-last>gapEnd-gapStart){gapStart=last;gapEnd=cursor;}
        first=Math.min(first,cursor);last=cursor+tile.indices.length;
      }
      cursor+=tile.indices.length;
    }
    return end;
  }
  return {
    update(view,shadow,occlusion){
      const inspect=view.intersectsBox(bounds)&&!occlusion?.box(bounds);
      const casts=shadow?.intersectsBox(bounds);
      if(!inspect&&!casts){mesh.visible=false;return;}
      let changed=false;
      for(const tile of tiles){
        const mask=(inspect&&view.intersectsBox(tile.box)&&!occlusion?.box(tile.box)?1:0)|
          (casts&&shadow.intersectsBox(tile.box)?2:0);
        if(tile.mask!==mask){
          if(tile.mask)lengths[tile.mask]-=tile.indices.length;
          if(mask)lengths[mask]+=tile.indices.length;
          tile.mask=mask;changed=true;
        }
        if(!mask)tile.offset=-1;
      }
      if(changed){
        first=Infinity;last=gapStart=gapEnd=0;
        lightStart=pack(1,0);
        eyeCount=pack(3,lightStart);
        const end=pack(2,eyeCount);
        lightCount=end-lightStart;
        if(last){
          reordered=true;
          // A hidden tab or culled mesh may still have a pending GPU upload.
          // Merge it rather than discarding changes the renderer hasn't seen.
          if(index.updateRanges.length){
            for(const range of index.updateRanges){
              first=Math.min(first,range.start);
              last=Math.max(last,range.start+range.count);
            }
            index.clearUpdateRanges();
          }else if((gapEnd-gapStart)*index.array.BYTES_PER_ELEMENT>=8192){
            // Limit WebGL to two writes and skip only substantial gaps.
            index.addUpdateRange(first,gapStart-first);
            first=gapEnd;
          }
          index.addUpdateRange(first,last-first);
          index.needsUpdate=true;
        }
      }
      mesh.visible=!!(eyeCount||lightCount);
      mesh.castShadow=lightCount>0;
      eye();
    },
    restore(){
      // Overview loads can release the prepared ranges before any racing
      // frame. Leave untouched buffers and their pending uploads alone.
      if(reordered){
        for(const {indices,stride,start,pitch} of tiles)for(let i=0;i<indices.length;i+=stride){
          index.array.set(indices.subarray(i,i+stride),start+(i/stride)*pitch);
        }
        index.clearUpdateRanges();index.needsUpdate=true;
      }
      mesh.visible=mesh.castShadow=true;
      g.setDrawRange(0,Infinity);
      delete mesh.onBeforeShadow;delete mesh.onAfterShadow;
    }
  };
}

// Precompute exact min/max heights in the relief worker. Other courses use
// the same code in slices when their grid is already on the main thread.
const TILE_STEP=16;
export function tileHeights(position,width,rows){
  const ranges=new Float32Array(Math.ceil(width/TILE_STEP)*Math.ceil(rows/TILE_STEP)*2);
  let i=0;
  for(let z=0;z<rows;z+=TILE_STEP)for(let x=0;x<width;x+=TILE_STEP){
    const x1=Math.min(x+TILE_STEP,width),z1=Math.min(z+TILE_STEP,rows);
    let lo=Infinity,hi=-Infinity;
    for(let j=z;j<=z1;j++)for(let k=x;k<=x1;k++){
      const y=position.getY(j*(width+1)+k);
      lo=Math.min(lo,y);hi=Math.max(hi,y);
    }
    ranges[i++]=lo;ranges[i++]=hi;
  }
  return ranges;
}

function tiledPatch(mesh,width,rows,bounds,templates){
  const {index,attributes:{position}}=mesh.geometry;
  // buildReliefPatch always emits the same row-major index grid at a given
  // size. Share its immutable source tiles, never the live GPU indices.
  const key=width+':'+rows,step=TILE_STEP,tiles=[];
  const heights=mesh.geometry.userData.tileHeights??tileHeights(position,width,rows);
  if(!templates.has(key))templates.set(key,[]);
  const template=templates.get(key);
  for(let z=0;z<rows;z+=step)for(let x=0;x<width;x+=step){
    const x1=Math.min(x+step,width),z1=Math.min(z+step,rows);
    const box=new THREE.Box3();
    const stride=(x1-x)*6,start=(z*width+x)*6,pitch=width*6;
    let indices=template[tiles.length];
    if(!indices){
      indices=new index.array.constructor(stride*(z1-z));
      for(let j=0;j<z1-z;j++){
        const i=start+j*pitch;
        indices.set(index.array.subarray(i,i+stride),j*stride);
      }
      template.push(indices);
    }
    box.min.fromBufferAttribute(position,z*(width+1)+x);
    box.max.fromBufferAttribute(position,z1*(width+1)+x1);
    box.min.y=heights[tiles.length*2];box.max.y=heights[tiles.length*2+1];
    tiles.push({box:box.applyMatrix4(mesh.matrixWorld).expandByScalar(.01),indices,offset:-1,mask:0,stride,start,pitch});
  }
  return tileRanges(mesh,bounds,tiles);
}

// A long curve contains many metres of detailed concrete. Clip groups of
// three panels, only on skins with one transform and their own index data.
export function barrierRanges(mesh){
  const {index,attributes:{position},userData:{segmentIndices}}=mesh.geometry;
  if(mesh.count!==1||!segmentIndices||!index)return null;
  const matrix=new THREE.Matrix4(),p=new THREE.Vector3(),tiles=[],bounds=new THREE.Box3();
  mesh.getMatrixAt(0,matrix);matrix.premultiply(mesh.matrixWorld);
  const step=segmentIndices*3,boxes=mesh.geometry.userData.panelBoxes;
  for(let start=0;start<index.count;start+=step){
    const indices=index.array.slice(start,start+step),box=new THREE.Box3();
    // The barrier skin concatenates identical panel meshes. Scan the panel
    // vertices once, including those shared by multiple triangles.
    if(boxes){
      const i=tiles.length*6;
      box.min.fromArray(boxes,i);box.max.fromArray(boxes,i+3);
    }else{
      const first=start*position.count/index.count,end=(start+indices.length)*position.count/index.count;
      for(let i=first;i<end;i++)box.expandByPoint(p.fromBufferAttribute(position,i));
    }
    box.applyMatrix4(matrix).expandByScalar(.01);bounds.union(box);
    tiles.push({box,indices,offset:-1,mask:0,start,stride:indices.length,pitch:indices.length});
  }
  return tileRanges(mesh,bounds,tiles);
}
