import * as THREE from '../vendor/three/three.module.js';
import {createBridgeSupports,createBridgeSoffit} from './drive-bridge.js';
import {buildNow,buildInSlices} from './drive-build.js';

// Derive smooth earthworks from the roadway, without editing any
// road, gate or jump anchor here. The same height field drives rendering and contact.
const STEP=2, MARGIN=110;
const ray=new THREE.Ray(),end=new THREE.Vector3();
const smooth=(a,b,x)=>THREE.MathUtils.smoothstep(x,a,b);
const clamp=THREE.MathUtils.clamp;
// A rounded minimum remains below both limits, so smoothing cannot bury asphalt.
const roundedMin=(a,b,k)=>{if(!Number.isFinite(b))return a;const h=Math.max(k-Math.abs(a-b),0)/k;return Math.min(a,b)-h*h*k*.25;};
const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
const p=new THREE.Vector3(),near=new THREE.Vector3(),tri=new THREE.Triangle();
const normal=new THREE.Vector3(),matrix=new THREE.Matrix4();

function blur(input,nx,nz){
  const temp=new Float32Array(input.length),out=new Float32Array(input.length);
  const weights=Array.from({length:17},(_,i)=>Math.exp(-.5*((i-8)/4)**2));
  const sum=weights.reduce((a,b)=>a+b,0);
  for(let z=0;z<nz;z++)for(let x=0;x<nx;x++){
    let value=0;for(let k=-8;k<=8;k++)value+=input[z*nx+clamp(x+k,0,nx-1)]*weights[k+8];
    temp[z*nx+x]=value/sum;
  }
  for(let z=0;z<nz;z++)for(let x=0;x<nx;x++){
    let value=0;for(let k=-8;k<=8;k++)value+=temp[clamp(z+k,0,nz-1)*nx+x]*weights[k+8];
    out[z*nx+x]=value/sum;
  }
  return out;
}

function spreadHeight(field,nx,nz,slope,minimum){
  // Eight-neighbour distance envelope: heights transition at a bounded slope
  // all the way to the hills, rather than ending abruptly beside the road.
  const relax=(i,j,d)=>{const candidate=field[j]+(minimum?1:-1)*d*slope;field[i]=minimum?Math.min(field[i],candidate):Math.max(field[i],candidate);};
  for(let pass=0;pass<2;pass++){
    for(let z=0;z<nz;z++)for(let x=0;x<nx;x++){const i=z*nx+x;if(x)relax(i,i-1,STEP);if(z){relax(i,i-nx,STEP);if(x)relax(i,i-nx-1,STEP*Math.SQRT2);if(x<nx-1)relax(i,i-nx+1,STEP*Math.SQRT2);}}
    for(let z=nz-1;z>=0;z--)for(let x=nx-1;x>=0;x--){const i=z*nx+x;if(x<nx-1)relax(i,i+1,STEP);if(z<nz-1){relax(i,i+nx,STEP);if(x)relax(i,i+nx-1,STEP*Math.SQRT2);if(x<nx-1)relax(i,i+nx+1,STEP*Math.SQRT2);}}
  }
}

// Extend nearest-road distances and heights into the surroundings. The ridge
// follows every bend of the map, rather than an unrelated circular skyline.
function roadDistance(nearest,shoulder,nx,nz){
  const distance=nearest.slice(),height=shoulder.slice();
  const relax=(i,j,step)=>{const d=distance[j]+step;if(d<distance[i]){distance[i]=d;height[i]=height[j];}};
  for(let pass=0;pass<2;pass++){
    for(let z=0;z<nz;z++)for(let x=0;x<nx;x++){const i=z*nx+x;if(x)relax(i,i-1,STEP);if(z){relax(i,i-nx,STEP);if(x)relax(i,i-nx-1,STEP*Math.SQRT2);if(x+1<nx)relax(i,i-nx+1,STEP*Math.SQRT2);}}
    for(let z=nz-1;z>=0;z--)for(let x=nx-1;x>=0;x--){const i=z*nx+x;if(x+1<nx)relax(i,i+1,STEP);if(z+1<nz){relax(i,i+nx,STEP);if(x)relax(i,i+nx-1,STEP*Math.SQRT2);if(x+1<nx)relax(i,i+nx+1,STEP*Math.SQRT2);}}
  }
  return {distance,height};
}

// Read the road's own cross-sections, so an embankment follows the authored
// ramp rather than inventing a new takeoff angle, height or landing position.
function jumpFoundation(geometry,transform,end){
  if(!geometry.userData.jumpPath)return null;
  const centers=geometry.userData.jumpPath.map(point=>new THREE.Vector3().fromArray(point).applyMatrix4(transform));
  if(end==='start')centers.reverse();
  const lip=centers.at(-1),direction=lip.clone().sub(centers[0]);direction.y=0;direction.normalize();
  return {lip,direction};
}

// Zero initial gradient gives a rounded crest and shoulder, then a steady
// earth slope. Neither end gets a vertical cut face or a raised landing wall.
const earthDrop=(distance,grade,rounding)=>grade*(distance-rounding*(1-Math.exp(-distance/rounding)));
// Keep the lip clearance, then ease the lower half of the slope into the valley.
const flightDrop=distance=>earthDrop(distance,2.2,.9)-earthDrop(Math.max(0,distance-8),1.3,4);
function pairJumps(foundations){
  const pairs=[],used=new Set();
  for(const from of foundations){
    if(used.has(from))continue;
    const candidates=foundations.filter(to=>to!==from&&!used.has(to)).map(to=>{
      const delta=to.lip.clone().sub(from.lip),length=delta.dot(from.direction);
      const across=Math.abs(delta.x*from.direction.z-delta.z*from.direction.x);
      return {from,to,length,across};
    }).filter(pair=>pair.length>8&&pair.across<1&&pair.from.direction.dot(pair.to.direction)<-.99)
      .sort((a,b)=>a.length-b.length);
    if(candidates[0]){pairs.push(candidates[0]);used.add(from);used.add(candidates[0].to);}
  }
  return pairs;
}

function flightCap(corridors,x,z,base){
  let cap=Infinity;
  for(const corridor of corridors){
    const {from,to,length}=corridor;
    const dx=x-from.lip.x,dz=z-from.lip.z,direction=from.direction;
    const u=dx*direction.x+dz*direction.z,v=Math.abs(dx*direction.z-dz*direction.x);
    const outside=Math.max(-u,0,u-length);
    if(outside>40||v>90)continue;
    const along=clamp(u,0,length);
    // Drop promptly beyond the actual lip; the old broad crest still filled
    // the first metres of the gap even when its distant centre was low.
    // The short gap must reach the surrounding ground. Rounded shoulders leave
    // the authored lip heights intact, with a level floor between them.
    const shortGap=length<=50;
    // Leave a level floor even in a 20 m hop: the former fixed 18 m shoulders
    // overlap there and keep the valley above ground throughout the gap.
    const shoulderLength=Math.min(18,(length-4)/2);
    const lowFloor=shortGap
      ?base+Math.max((from.lip.y-.18-base)*(1-smooth(0,shoulderLength,along)),(to.lip.y-.18-base)*(1-smooth(0,shoulderLength,length-along)))
      :Math.max(from.lip.y-.18-flightDrop(along),to.lip.y-.18-flightDrop(length-along));
    // Confine the deeper cut to the flight corridor, blending back into the
    // previous broad valley at its sides so nearby straights keep their hills.
    const sideFloor=shortGap?lowFloor:Math.max(from.lip.y-.18-earthDrop(along,.9,4),to.lip.y-.18-earthDrop(length-along,.9,4));
    const floor=THREE.MathUtils.lerp(lowFloor,sideFloor,smooth(22,60,v));
    // Keep a 44 m wide corridor clear. Side slopes only rise outside that
    // corridor, and merge with adjoining routes without clipping their lips.
    let ceiling=floor+earthDrop(Math.max(0,v-22),1.2,4)+outside*1.5;
    // Adjacent jumps sit only 40 m apart. Widening one valley must not carve
    // away the foundation of the other, higher takeoff/landing lip.
    for(const other of corridors)if(other!==corridor)for(const end of [other.from,other.to]){
      const weight=1-smooth(6,18,Math.hypot(x-end.lip.x,z-end.lip.z));
      if(weight>0)ceiling=THREE.MathUtils.lerp(ceiling,Math.max(ceiling,end.lip.y+.5),weight);
    }
    cap=Math.min(cap,ceiling);
  }
  return cap;
}

export class DriveTerrain {
  // Tools need a synchronous terrain. In the lobby, give rendering and input
  // a turn between patches without exposing a half-built collision surface.
  static async prepare(root,document,cached){
    const terrain=new DriveTerrain(root,document,cached,buildInSlices);
    await terrain.ready;
    return terrain;
  }
  constructor(root,document,cached=null,schedule=buildNow){
    if(cached){
      const {step,nx,nz,x0,z0,groundHeight,heights,jumpCorridors}=cached;
      Object.assign(this,{step,nx,nz,x0,z0,groundHeight,heights,jumpCorridors});
    }else this.generate(root,document);
    this.ready=schedule(this.buildPatches(root,document));
  }
  generate(root,document){
    const box=new THREE.Box3().setFromObject(root);
    // Base terrain follows the lowest driving surface, not the bottom of old
    // scenery blocks. This avoids deep artificial pits below the whole track.
    let lowestRoad=Infinity;
    root.updateMatrixWorld(true);
    for(const batch of root.children)if(batch.isInstancedMesh&&batch.geometry.attributes.roadDetail){
      const position=batch.geometry.attributes.position,detail=batch.geometry.attributes.roadDetail;
      for(let instance=0;instance<batch.count;instance++){
        batch.getMatrixAt(instance,matrix);matrix.premultiply(batch.matrixWorld);
        for(let i=0;i<position.count;i++)if(detail.getX(i)>.5){a.fromBufferAttribute(position,i).applyMatrix4(matrix);lowestRoad=Math.min(lowestRoad,a.y);}
      }
    }
    this.step=STEP;
    this.groundHeight=Number.isFinite(lowestRoad)?lowestRoad-12:box.min.y-12;
    this.x0=Math.floor((box.min.x-MARGIN)/STEP)*STEP;
    this.z0=Math.floor((box.min.z-MARGIN)/STEP)*STEP;
    this.nx=Math.ceil((box.max.x+MARGIN-this.x0)/STEP)+1;
    this.nz=Math.ceil((box.max.z+MARGIN-this.z0)/STEP)+1;
    const {nx,nz,x0,z0,groundHeight:base}=this;
    const roadCap=new Float32Array(nx*nz).fill(Infinity),roadSeed=new Float32Array(nx*nz).fill(base);
    const nearest=new Float32Array(nx*nz).fill(Infinity),shoulder=new Float32Array(nx*nz).fill(Infinity);
    const foundations=[],roadSamples=[];
    root.updateMatrixWorld(true);
    const eachCell=(xmin,xmax,zmin,zmax,fn)=>{
      for(let z=Math.max(0,Math.floor((zmin-z0)/STEP));z<=Math.min(nz-1,Math.ceil((zmax-z0)/STEP));z++)
        for(let x=Math.max(0,Math.floor((xmin-x0)/STEP));x<=Math.min(nx-1,Math.ceil((xmax-x0)/STEP));x++)fn(x0+x*STEP,z0+z*STEP,z*nx+x);
    };
    for(const batch of root.children){
      if(!batch.isInstancedMesh)continue;
      const indices=batch.userData.indices;
      if(!indices)continue;
      const isBlock=/^tr:(?:(?:Half|Quarter)?Block|Pillar)/.test(document.blocks[indices[0]].t);
      const pos=batch.geometry.attributes.position,detail=batch.geometry.attributes.roadDetail;
      for(let instance=0;instance<batch.count;instance++){
        const block=document.blocks[indices[instance]];
        batch.getMatrixAt(instance,matrix);matrix.premultiply(batch.matrixWorld);
        if(block.roundEnds)for(const end of ['start','end'])if(block.roundEnds===end||block.roundEnds==='both'){
          const foundation=jumpFoundation(batch.geometry,matrix,end);
          if(foundation)foundations.push(foundation);
        }
        if(isBlock)continue;
        if(!detail)continue;
        for(let j=0;j<pos.count;j+=3){
          if(detail.getX(j)<.5)continue;
          a.fromBufferAttribute(pos,j).applyMatrix4(matrix);b.fromBufferAttribute(pos,j+1).applyMatrix4(matrix);c.fromBufferAttribute(pos,j+2).applyMatrix4(matrix);
          // Retain edge and interior samples to prevent the coarse earth grid
          // interpolating above a road between grid vertices.
          for(const weights of [[1,0,0],[0,1,0],[0,0,1],[.5,.5,0],[0,.5,.5],[.5,0,.5],[1/3,1/3,1/3]]){
            roadSamples.push([a.x*weights[0]+b.x*weights[1]+c.x*weights[2],a.y*weights[0]+b.y*weights[1]+c.y*weights[2],a.z*weights[0]+b.z*weights[1]+c.z*weights[2]]);
          }
          const ay=a.y,by=b.y,cy=c.y;
          a.y=b.y=c.y=0;tri.set(a,b,c);
          if(tri.getArea()<1e-7)continue;
          eachCell(Math.min(a.x,b.x,c.x)-8,Math.max(a.x,b.x,c.x)+8,Math.min(a.z,b.z,c.z)-8,Math.max(a.z,b.z,c.z)+8,(x,z,i)=>{
            p.set(x,0,z);tri.closestPointToPoint(p,near);const distance=p.distanceTo(near);
            if(distance>8)return;
            tri.getBarycoord(near,normal);const y=normal.x*ay+normal.y*by+normal.z*cy;
            // The lowest deck wins at a genuine overpass. Everywhere else
            // use the closest surface, so sloping lips are not undercut by
            // a lower sample three metres farther down the same ramp.
            roadCap[i]=Math.min(roadCap[i],y-.18+distance*1.2);
            if(distance<nearest[i]-1e-5){nearest[i]=distance;shoulder[i]=y-.18;}
            else if(Math.abs(distance-nearest[i])<1e-5)shoulder[i]=Math.min(shoulder[i],y-.18);

          });
        }
      }
    }
    const corridors=pairJumps(foundations);
    this.jumpCorridors=corridors;
    for(let i=0;i<roadSeed.length;i++)if(nearest[i]<=2)roadSeed[i]=shoulder[i];
    // A broad continuous earth envelope grows from the entire roadway, not
    // isolated piles under each jump end. Smooth it, then fit the shoulder
    // back to the deck so the road reads as inlaid asphalt rather than a slab.
    spreadHeight(roadSeed,nx,nz,.42,false);
    spreadHeight(roadCap,nx,nz,1.2,true);
    this.heights=blur(roadSeed,nx,nz);
    const surroundings=roadDistance(nearest,shoulder,nx,nz);
    const ridge=new Float32Array(nx*nz);
    for(let z=0;z<nz;z++)for(let x=0;x<nx;x++){
      const i=z*nx+x,d=surroundings.distance[i],wx=x0+x*STEP,wz=z0+z*STEP;
      const rise=smooth(2.5,26,d),fade=1-smooth(48,100,d);
      const crest=14+3*Math.sin(wx*.024+wz*.009)+2*Math.sin(wz*.037-wx*.013);
      ridge[i]=base+(surroundings.height[i]-base+crest*rise)*fade;
    }
    const softRidge=blur(ridge,nx,nz);
    for(let z=0;z<nz;z++)for(let x=0;x<nx;x++){
      const i=z*nx+x,wx=x0+x*STEP,wz=z0+z*STEP,clearance=flightCap(corridors,wx,wz,base);
      let hill=Math.max(this.heights[i],THREE.MathUtils.lerp(this.heights[i],softRidge[i],smooth(1.5,7,surroundings.distance[i])));
      if(nearest[i]<=8){
        const weight=1-smooth(1.5,8,nearest[i]);
        hill=THREE.MathUtils.lerp(hill,shoulder[i],weight);
      }
      const rounding=6*smooth(1.5,8,nearest[i]);
      this.heights[i]=Math.max(base,rounding>0?roundedMin(roundedMin(hill,roadCap[i],rounding),clearance,rounding):Math.min(hill,roadCap[i],clearance));
    }
    // Relax the complete constrained shape, not just the initial ridge. This
    // removes the hard creases introduced by intersecting height envelopes.
    // Road shoulders stay fitted; exact asphalt and flight clearance remain strict.
    const relaxed=blur(blur(this.heights,nx,nz),nx,nz);
    for(let z=0;z<nz;z++)for(let x=0;x<nx;x++){
      // Use continuous road distance rather than the truncated seed distance.
      const i=z*nx+x,weight=smooth(1.5,6,surroundings.distance[i]);
      const hill=THREE.MathUtils.lerp(this.heights[i],relaxed[i],weight);
      const ceiling=flightCap(corridors,x0+x*STEP,z0+z*STEP,base),rounding=6*smooth(1.5,8,nearest[i]);
      // roadCap is an eight-neighbour distance envelope, not a smooth surface.
      // Reapplying it here stamped its 2 m ridges back into the relaxed slope.
      // The fitted shoulder is retained by weight=0 beside asphalt; the exact
      // road-surface clearance pass below protects every driving triangle.
      let flightWeight=0;
      for(const {from,length} of corridors){
        const dx=x0+x*STEP-from.lip.x,dz=z0+z*STEP-from.lip.z;
        const along=dx*from.direction.x+dz*from.direction.z;
        const across=Math.abs(dx*from.direction.z-dz*from.direction.x);
        flightWeight=Math.max(flightWeight,(1-smooth(12,24,across))*(1-smooth(0,10,Math.max(-along,0,along-length))));
      }
      // Exact clearance matters inside a flight path. Its broad construction
      // envelope must not re-cut the adjacent, already-smoothed hillsides.
      const safe=rounding>0?roundedMin(hill,ceiling,rounding):Math.min(hill,ceiling);
      let height=Math.max(base,THREE.MathUtils.lerp(hill,safe,flightWeight));
      // Match the flat ground with zero gradient, instead of chopping a steep
      // slope off at the base plane. This band sits below the lowest road.
      if(height<base+8){const t=(height-base)/8;height=base+8*t*t*(2-t);}
      this.heights[i]=height;
    }
    for(const [x,y,z] of roadSamples){
      const gx=(x-x0)/STEP,gz=(z-z0)/STEP,ix=Math.floor(gx),iz=Math.floor(gz),u=gx-ix,v=gz-iz,i=iz*nx+ix;
      const cells=u+v<=1?[[i,1-u-v],[i+nx,v],[i+1,u]]:[[i+1,1-v],[i+nx,1-u],[i+nx+1,u+v-1]];
      const height=cells.reduce((sum,[index,weight])=>sum+this.heights[index]*weight,0),excess=height-(y-.12);
      if(excess>0){
        const total=cells.reduce((sum,[,weight])=>sum+weight*weight,0);
        for(const [index,weight] of cells)this.heights[index]-=excess*weight/total;
      }
    }
  }
  *buildPatches(root,document){
    const {nx,nz,x0,z0,groundHeight:base}=this;
    this.group=new THREE.Group();this.group.name='Natural terrain';this.group.userData.collision=false;
    this.material=new THREE.MeshStandardMaterial({color:0x9a9e9b,roughness:1});this.geometries=[];
    const patch=48,patterns=new Map();
    for(let oz=0;oz<nz-1;oz+=patch)for(let ox=0;ox<nx-1;ox+=patch){
      const w=Math.min(patch,nx-1-ox),h=Math.min(patch,nz-1-oz);
      const positions=new Float32Array((w+1)*(h+1)*3),normals=new Float32Array(positions.length);
      let offset=0,minY=Infinity,maxY=-Infinity;
      for(let z=0;z<=h;z++)for(let x=0;x<=w;x++){
        const gx=ox+x,gz=oz+z,i=gz*nx+gx,wx=x0+gx*STEP,wz=z0+gz*STEP;
        normal.set((this.heights[gz*nx+Math.max(0,gx-1)]-this.heights[gz*nx+Math.min(nx-1,gx+1)])/(2*STEP),1,(this.heights[Math.max(0,gz-1)*nx+gx]-this.heights[Math.min(nz-1,gz+1)*nx+gx])/(2*STEP)).normalize();
        const y=this.heights[i];
        minY=Math.min(minY,y);maxY=Math.max(maxY,y);
        positions[offset]=wx;positions[offset+1]=y;positions[offset+2]=wz;
        normal.toArray(normals,offset);offset+=3;
      }
      // All complete patches have the same winding. Keep their live indices
      // independent because the race camera can reorder just one patch.
      const key=w*(patch+1)+h;
      if(!patterns.has(key)){
        const pattern=new Uint16Array(w*h*6);
        let j=0;
        for(let z=0;z<h;z++)for(let x=0;x<w;x++){
          const i=z*(w+1)+x;
          pattern[j++]=i;pattern[j++]=i+w+1;pattern[j++]=i+1;
          pattern[j++]=i+1;pattern[j++]=i+w+1;pattern[j++]=i+w+2;
        }
        patterns.set(key,pattern);
      }
      const geometry=new THREE.BufferGeometry();
      geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));
      geometry.setAttribute('normal',new THREE.BufferAttribute(normals,3));
      geometry.setIndex(new THREE.BufferAttribute(patterns.get(key).slice(),1));
      geometry.boundingBox=new THREE.Box3(new THREE.Vector3(positions[0],minY,positions[2]),
        new THREE.Vector3(positions[offset-3],maxY,positions[offset-1]));
      geometry.boundingSphere=geometry.boundingBox.getBoundingSphere(new THREE.Sphere());
      const mesh=new THREE.Mesh(geometry,this.material);mesh.receiveShadow=true;mesh.castShadow=true;this.group.add(mesh);this.geometries.push(geometry);
      yield;
    }
    // Original platform instances must not leave invisible box collisions.
    for(const batch of [...root.children]){
      const first=document.blocks[batch.userData.indices?.[0]];
      if(batch.isInstancedMesh&&first&&/^tr:(?:(?:Half|Quarter)?Block|Pillar)/.test(first.t)){
        root.remove(batch);batch.dispose();
      }
    }

    root.add(this.group);root.userData.terrain=this;root.userData.groundHeight=base;
    // The two bridge supports use fixed Jumper Airlines world coordinates.
    if(document.source?.url==='https://polytrackcodes.com/tracks/jumper-airlines'){
      this.supports=createBridgeSupports(this);root.add(this.supports);
      this.soffit=createBridgeSoffit(root,document,this.material);if(this.soffit){root.add(this.soffit);this.geometries.push(this.soffit.geometry);}
    }
  }
  vertex(x,z,out){return out.set(this.x0+x*STEP,this.heights[z*this.nx+x],this.z0+z*STEP);}
  // A heightfield cell cannot rise above any of its four corners. Reject
  // probes wholly above it before building or testing either triangle.
  cellTop(x,z){
    const i=z*this.nx+x,h=this.heights;
    return Math.max(h[i],h[i+1],h[i+this.nx],h[i+this.nx+1]);
  }
  triangles(xmin,xmax,zmin,zmax,fn,minY=-Infinity){
    const x1=clamp(Math.floor((xmin-this.x0)/STEP),0,this.nx-2),x2=clamp(Math.floor((xmax-this.x0)/STEP),0,this.nx-2);
    const z1=clamp(Math.floor((zmin-this.z0)/STEP),0,this.nz-2),z2=clamp(Math.floor((zmax-this.z0)/STEP),0,this.nz-2);
    if(xmax<this.x0||zmax<this.z0||xmin>this.x0+(this.nx-1)*STEP||zmin>this.z0+(this.nz-1)*STEP)return;
    for(let z=z1;z<=z2;z++)for(let x=x1;x<=x2;x++){
      if(minY>this.cellTop(x,z)+1e-6)continue;
      this.vertex(x,z,a);this.vertex(x,z+1,b);this.vertex(x+1,z,c);fn(a,b,c);
      this.vertex(x+1,z,a);this.vertex(x,z+1,b);this.vertex(x+1,z+1,c);fn(a,b,c);
    }
  }
  raycast(origin,direction,distance){
    ray.set(origin,direction);end.copy(origin).addScaledVector(direction,distance);let best=null;
    this.triangles(Math.min(origin.x,end.x),Math.max(origin.x,end.x),Math.min(origin.z,end.z),Math.max(origin.z,end.z),(a,b,c)=>{
      if(!ray.intersectTriangle(a,b,c,false,p))return;
      const d=p.distanceTo(origin);if(d>distance||best&&best.distance<=d)return;
      tri.set(a,b,c).getNormal(normal);if(normal.dot(direction)>=0)return;
      best={distance:d,point:p.clone(),normal:normal.clone(),rail:false};
    },Math.min(origin.y,end.y));return best;
  }
  surface(x,z,minY=-Infinity){
    const gx=(x-this.x0)/STEP,gz=(z-this.z0)/STEP,ix=Math.floor(gx),iz=Math.floor(gz);
    if(ix<0||iz<0||ix>=this.nx-1||iz>=this.nz-1)return null;
    if(minY>this.cellTop(ix,iz)+1e-6)return null;
    const u=gx-ix,v=gz-iz;
    if(u+v<=1){this.vertex(ix,iz,a);this.vertex(ix,iz+1,b);this.vertex(ix+1,iz,c);}
    else{this.vertex(ix+1,iz,a);this.vertex(ix,iz+1,b);this.vertex(ix+1,iz+1,c);}
    tri.set(a,b,c).getNormal(normal);
    const y=a.y-(normal.x*(x-a.x)+normal.z*(z-a.z))/normal.y;
    return {point:new THREE.Vector3(x,y,z),normal:normal.clone()};
  }
  sphere(center,radius){
    let best=null;
    // Earth is a solid volume, not a double-sided sheet. Recover even when a
    // tumbling probe has already crossed the surface; never push it downwards.
    const surface=this.surface(center.x,center.z,center.y);
    if(surface&&center.y<surface.point.y){
      const depth=radius+surface.point.clone().sub(center).dot(surface.normal);
      best={depth,point:surface.point,normal:surface.normal,rail:false};
    }
    this.triangles(center.x-radius,center.x+radius,center.z-radius,center.z+radius,(a,b,c)=>{
      tri.set(a,b,c).closestPointToPoint(center,near);const d=center.distanceTo(near);
      if(d>=radius||d<1e-7||best&&best.depth>=radius-d)return;
      const n=center.clone().sub(near).multiplyScalar(1/d);
      if(n.y<0)return;
      best={depth:radius-d,point:near.clone(),normal:n,rail:false};
    },center.y-radius);return best;
  }
  dispose(){this.soffit?.removeFromParent();this.soffit?.dispose();this.supports?.removeFromParent();this.supports?.geometry.dispose();this.supports?.material.dispose();this.supports?.dispose();for(const geometry of this.geometries)geometry.dispose();this.material.dispose();this.group.removeFromParent();this.group.clear();}
}
