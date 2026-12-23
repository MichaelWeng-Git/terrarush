// TerraRush procedural replacements. All vertices are built here from boxes,
// ribbons, arcs and wedges. No GLB, original game mesh, material or texture loads.
// The layout anchors are unchanged; these are new visual approximations, not
// a claim of identical collision surfaces or identical driving physics.
import * as THREE from '../vendor/three/three.module.js';
import { mergeGeometries } from '../vendor/three/BufferGeometryUtils.js';

const C={road:0x465362,edge:0xdcb366,mark:0xdde5e4,steel:0x536d82,concrete:0x879293,wall:0x466678,green:0x4fc691,yellow:0xe3b349};
const paints=[0x303b43,0x99544e,0xb4936f,0xb8a45e,0x548963,0x488a91,0x566a9c,0x89688f,0x6e6255];
const vec=(x,y,z)=>new THREE.Vector3(x,y,z);

// Rounded noses and clipped fork strips can collapse a quad to one triangle.
// Remove zero-area faces and face pavement toward local +Y (the driving side).
// DoubleSide hides reversed winding from view, but shadow normal bias then
// offsets those faces into the road, making ribbons self-shadow beside junctions.
// Instance rotation still handles banked, vertical and inverted track pieces.
function mergeSurfaces(parts){
  const g=mergeGeometries(parts);
  if(!g)throw new Error('Empty procedural geometry');
  const p=g.attributes.position,detail=g.attributes.roadDetail,keep=[],a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
  let flipped=false;
  for(let i=0;i<p.count;i+=3){
    a.fromBufferAttribute(p,i);b.fromBufferAttribute(p,i+1).sub(a);c.fromBufferAttribute(p,i+2).sub(a);
    b.cross(c);
    if(b.lengthSq()<=1e-14)continue;
    if(detail.getX(i)>.5&&b.y<0){keep.push(i,i+2,i+1);flipped=true;}
    else keep.push(i,i+1,i+2);
  }
  if(flipped||keep.length!==p.count)for(const [name,attribute] of Object.entries(g.attributes)){
    const array=new attribute.array.constructor(keep.length*attribute.itemSize);
    keep.forEach((source,target)=>array.set(attribute.array.subarray(source*attribute.itemSize,(source+1)*attribute.itemSize),target*attribute.itemSize));
    g.setAttribute(name,new THREE.BufferAttribute(array,attribute.itemSize,attribute.normalized));
  }
  if(flipped)g.computeVertexNormals();
  return g;
}

export function orientation(r,axis=0){
  const bases=[new THREE.Quaternion(),new THREE.Quaternion().setFromAxisAngle(vec(0,0,1),Math.PI),new THREE.Quaternion().setFromAxisAngle(vec(0,0,1),-Math.PI/2),new THREE.Quaternion().setFromAxisAngle(vec(0,0,1),Math.PI/2),new THREE.Quaternion().setFromAxisAngle(vec(1,0,0),Math.PI/2),new THREE.Quaternion().setFromAxisAngle(vec(1,0,0),-Math.PI/2)];
  return bases[axis].multiply(new THREE.Quaternion().setFromAxisAngle(vec(0,1,0),r*Math.PI/2*([1,3,5].includes(axis)?-1:1)));
}

class Builder{
  constructor(){this.parts=[];this.collisionOnly=[];this.railRuns=[];}
  add(g,color,rail=false,collisionOnly=false){g=g.index?g.toNonIndexed():g;const c=new THREE.Color(color),a=new Float32Array(g.attributes.position.count*3);for(let i=0;i<a.length;i+=3){a[i]=c.r;a[i+1]=c.g;a[i+2]=c.b;}g.setAttribute('color',new THREE.BufferAttribute(a,3));for(const n of Object.keys(g.attributes))if(!['position','normal','color'].includes(n))g.deleteAttribute(n);g.clearGroups();g.setAttribute('rail',new THREE.Float32BufferAttribute(new Array(g.attributes.position.count).fill(rail?1:0),1));g.setAttribute('roadUV',new THREE.BufferAttribute(new Float32Array(g.attributes.position.count*2),2));g.setAttribute('roadDetail',new THREE.BufferAttribute(new Float32Array(g.attributes.position.count),1));(collisionOnly?this.collisionOnly:this.parts).push(g);return g;}
  box(x0,y0,z0,x1,y1,z1,c=C.concrete){const g=new THREE.BoxGeometry(Math.max(.05,x1-x0),Math.max(.05,y1-y0),Math.max(.05,z1-z0));g.translate((x0+x1)/2,(y0+y1)/2,(z0+z1)/2);this.add(g,c);}
  quad(a,b,c,d,color,rail=false,collisionOnly=false){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute([...a,...b,...c,...a,...c,...d],3));g.computeVertexNormals();return this.add(g,color,rail,collisionOnly);}
  facingQuad(a,b,c,d,color,outward,rail=false,collisionOnly=false){
    // Jolt mesh contacts use triangle winding. Double-sided rendering used to
    // hide inverted rail faces, which pushed a car into the right-hand wall.
    const normal=vec(...b).sub(vec(...a)).cross(vec(...c).sub(vec(...a)));
    return normal.dot(vec(...outward))<0?this.quad(a,d,c,b,color,rail,collisionOnly):this.quad(a,b,c,d,color,rail,collisionOnly);
  }
  wedge(x0,x1,z0,z1,low,high,c,base=0){const a=[x0,low,z1],b=[x1,low,z1],d=[x0,high,z0],e=[x1,high,z0];this.quad(a,d,e,b,c);this.quad([x0,base,z1],[x0,base,z0],d,a,c);this.quad([x1,base,z0],[x1,base,z1],b,e,c);this.quad([x0,base,z0],[x1,base,z0],e,d,c);this.quad([x1,base,z1],[x0,base,z1],a,b,c);}
  ribbon(frames,width=10,color=C.road,rails=true,railAt=()=>true,roundEnds=null,wallAt=()=>true){
    // Reuse a cross-section at each join instead of leaving gaps between
    // consecutive curved quads. Analytical curve normals take precedence.
    frames=frames.map((p,i)=>{const a=frames[Math.max(0,i-1)],b=frames[Math.min(frames.length-1,i+1)],dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz)||1;return{nx:-dz/len,nz:dx/len,...p};});
    let along=frames[0]?.station??0;const runs=new Map();
    for(let i=0;i<frames.length-1;i++){
      const p=frames[i],q=frames[i+1],dx=q.x-p.x,dz=q.z-p.z,len=Math.hypot(dx,dz)||1,nx=-dz/len,nz=dx/len;
      const left=rails&&railAt(i,-1),right=rails&&railAt(i,1);
      const strips=rails?[[-.5,-.46,left?.6:0,left?C.steel:color],[-.46,-.42,0,left?C.edge:color],[-.42,.42,0,color],[.42,.46,0,right?C.edge:color],[.46,.5,right?.6:0,right?C.steel:color]]:[[-.5,.5,0,color]];
      const pt=(f,u,h)=>{u=THREE.MathUtils.clamp(u,f.minU??-.5,f.maxU??.5);return[f.x+(f.nx??nx)*u*(f.width??width),f.y+h+u*(f.bank||0),f.z+(f.nz??nz)*u*(f.width??width)];};
      // Optional visual skins follow the exact rail cross-sections. Recording
      // these points does not change any driving or collision triangles.
      for(const side of [-1,1]){
        if(side<0?left:right){
          const section=f=>({inner:pt(f,side*.46,0),outer:pt(f,side*.5,0)});
          if(!runs.has(side)){const run={side,sections:[section(p)]};runs.set(side,run);this.railRuns.push(run);}
          runs.get(side).sections.push(section(q));
        }else runs.delete(side);
      }
      const next=along+Math.hypot(dx,q.y-p.y,dz);
      for(const [u,v,h,c] of strips){
        const part=h>0?this.facingQuad(pt(p,u,h),pt(q,u,h),pt(q,v,h),pt(p,v,h),c,[0,1,0],true):this.quad(pt(p,u,h),pt(q,u,h),pt(q,v,h),pt(p,v,h),c);
        if(h===0){
          // Metre-spaced visual cues follow the ribbon through bends and ramps.
          // These attributes never change the road or its collision positions.
          const pw=p.width??width,qw=q.width??width;
          const uv=[[u*pw,along],[u*qw,next],[v*qw,next],[u*pw,along],[v*qw,next],[v*pw,along]].flat();
          part.setAttribute('roadUV',new THREE.Float32BufferAttribute(uv,2));
          part.attributes.roadDetail.array.fill(c===C.edge?2:1);
        }
      }
      // A replacement concrete barrier has an irregular foot. Keep a sealed
      // asphalt bed below it, otherwise its underside exposes white earth.
      for(const [active,u,v] of [[left,-.5,-.46],[right,.46,.5]])if(active){
        const bed=this.quad(pt(p,u,0),pt(q,u,0),pt(q,v,0),pt(p,v,0),color);
        bed.attributes.roadDetail.array.fill(1);
        bed.setAttribute('roadUV',new THREE.Float32BufferAttribute([u*width,along,u*width,next,v*width,next,u*width,along,v*width,next,v*width,along],2));
      }
      along=next;
      for(const side of [-.5,.5])if(wallAt(i,Math.sign(side))){const active=side<0?left:right;this.facingQuad(pt(p,side,-.7),pt(q,side,-.7),pt(q,side,active?.6:0),pt(p,side,active?.6:0),C.steel,[nx*side,0,nz*side],active);}
      if(roundEnds)this.facingQuad(pt(p,-.5,-.7),pt(p,.5,-.7),pt(q,.5,-.7),pt(q,-.5,-.7),C.steel,[0,-1,0]);
      // Close the inside face for collision only; keep all visible vertices unchanged.
      for(const side of [-.46,.46])if(side<0?left:right)this.facingQuad(pt(p,side,-.7),pt(q,side,-.7),pt(q,side,.6),pt(p,side,.6),C.steel,[-nx*side,0,-nz*side],true,true);
    }
    // Close the exposed slab below the driving surface, never across the
    // takeoff lane. The centre of the lip retains its original position.
    for(const [end,f] of [['start',frames[0]],['end',frames.at(-1)]])if(roundEnds===end||roundEnds==='both'){
      const edge=(side,h)=>[f.x+f.nx*side*(f.width??width),f.y+h+side*(f.bank||0),f.z+f.nz*side*(f.width??width)];
      const sign=end==='start'?1:-1;
      this.facingQuad(edge(-.5,-.7),edge(.5,-.7),edge(.5,0),edge(-.5,0),C.steel,[-f.nz*sign,0,f.nx*sign]);
    }
  }
  boundary(sections){
    this.railRuns.push({side:1,sections});
    const raised=p=>[p[0],p[1]+.6,p[2]];
    for(let i=1;i<sections.length;i++){
      const a=sections[i-1],b=sections[i];
      const outward=a.outer.map((v,j)=>v-a.inner[j]);
      this.facingQuad(raised(a.inner),raised(b.inner),raised(b.outer),raised(a.outer),C.steel,[0,1,0],true);
      this.facingQuad(a.inner,b.inner,raised(b.inner),raised(a.inner),C.steel,outward.map(v=>-v),true);
      this.facingQuad(b.outer,a.outer,raised(a.outer),raised(b.outer),C.steel,outward,true);
    }
    for(const [s,neighbor] of [[sections[0],sections[1]],[sections.at(-1),sections.at(-2)]]){
      const outward=s.inner.map((v,j)=>v-neighbor.inner[j]);
      this.facingQuad(s.inner,s.outer,raised(s.outer),raised(s.inner),C.steel,outward,true);
    }
  }
  geometry(){const g=mergeSurfaces(this.parts);g.userData.railRuns=this.railRuns;if(this.jumpPath)g.userData.jumpPath=this.jumpPath;g.computeVertexNormals();g.computeBoundingBox();g.computeBoundingSphere();if(this.collisionOnly.length){const collision=mergeSurfaces([...this.parts,...this.collisionOnly]);collision.computeBoundingBox();collision.computeBoundingSphere();g.userData.collisionGeometry=collision;g.addEventListener('dispose',()=>collision.dispose());}for(const p of [...this.parts,...this.collisionOnly])p.dispose();return g;}
}

const frames=(fn,n=32)=>Array.from({length:n+1},(_,i)=>fn(i/n));
const smoothOffset=t=>t*t*t*(10+t*(-15+6*t));
const smoothDerivative=t=>30*t*t*(1-t)*(1-t);
function smoothLane(length,side){
  return frames(t=>{const dx=side*20*smoothDerivative(t),len=Math.hypot(length,dx);return{x:side*20*smoothOffset(t),y:0,z:10-length*t,nx:length/len,nz:dx/len};},80);
}
const line=(length=20,fn=()=>0,x=0,z=10)=>frames(t=>({x,y:fn(t),z:z-length*t}));
function roundedLine(length,y,bank,z,width,ends,capLength=4){
  // An elliptical nose rounds the complete front visibly in plan view. Its
  // middle retains the authored lip, elevation and longitudinal slope.
  const radius=Math.min(capLength,length/2.5),ts=new Set(Array.from({length:33},(_,i)=>i/32));
  for(let i=0;i<=16;i++){
    const distance=radius*(1-Math.cos(i*Math.PI/32));
    if(ends==='start'||ends==='both')ts.add(distance/length);
    if(ends==='end'||ends==='both')ts.add(1-distance/length);
  }
  return [...ts].sort((a,b)=>a-b).filter((t,i,a)=>!i||t-a[i-1]>1e-8).map(t=>{
    const distance=Math.min(ends==='start'||ends==='both'?t*length:Infinity,ends==='end'||ends==='both'?(1-t)*length:Infinity);
    const inset=distance<radius?width/2*(1-Math.sqrt(Math.max(0,1-(1-distance/radius)**2))):0;
    return{x:0,y:y(t),z:z-length*t,nx:1,nz:0,bank:bank(t),width:width-2*inset};
  });
}
const curve=(radius=30,width=10,bank=0,ends=null)=>{
  const length=radius*Math.PI/2;
  // The rounded lip starts beyond the side rails. Keeping full lane width
  // beneath their extended ends avoids pulling the barriers inward as hooks.
  const samples=ends?roundedLine(length,()=>0,()=>bank,10,width,ends,2).map(p=>({t:(10-p.z)/length,width:p.width})):Array.from({length:49},(_,i)=>({t:i/48,width}));
  return samples.map(p=>{const a=p.t*Math.PI/2;return{x:radius*(1-Math.cos(a)),y:bank?5:0,z:10-radius*Math.sin(a),nx:Math.cos(a),nz:Math.sin(a),width:p.width,bank};});
};
function pillar(g,name,bounds){
  if(name==='PillarTopSlope'){
    // A banked-road support ends below its sloping underside. The former
    // ten-metre post and horizontal cap pierced the road and stopped cars.
    g.box(-1.1,0,-1.1,1.1,2,1.1,C.steel);
    g.wedge(-2.2,2.2,-2.2,2.2,1.9,6.3,C.steel,1.4);
    return;
  }
  const [lo,hi]=bounds,h=name==='PillarTopLow'?4:Math.max(5,hi[1]);g.box(-1.1,0,-1.1,1.1,h,1.1,C.steel);
  if(/Top|Bottom|Short/.test(name))g.box(-2.2,/Bottom/.test(name)?0:h-.5,-2.2,2.2,/Bottom/.test(name)?.5:h,2.2,C.concrete);
  if(/Branch/.test(name)){g.box(lo[0]+1,h-1,-1.1,hi[0]-1,h,1.1,C.steel);g.box(-1.1,h-1,lo[2]+1,1.1,h,hi[2]-1,C.steel);}
}
function gate(g,name,deck=true,widths=null,roundEnds=null){
  const wide=/Wide/.test(name),plane=/Plane/.test(name),w=widths?(widths[0]+widths[1])/2:wide?(plane?38:30):(plane?18:10),cx=wide?10:0,c=/Start/.test(name)?C.green:/Finish/.test(name)?C.mark:C.yellow;
  const path=roundEnds?roundedLine(20,()=>0,()=>0,10,w,roundEnds).map(p=>({...p,x:p.x+cx})):line(20,()=>0,cx);
  if(widths)path.forEach(p=>{const rounding=roundEnds?p.width/w:1;p.width=THREE.MathUtils.lerp(widths[0],widths[1],smoothOffset((10-p.z)/20))*rounding;});
  if(deck){
    const railAt=i=>!['start','end'].some(end=>(roundEnds===end||roundEnds==='both')&&[path[i],path[i+1]].some(p=>{const lip=end==='start'?path[0]:path.at(-1);return Math.hypot(p.x-lip.x,p.z-lip.z)<4-1e-6;}));
    g.ribbon(path,w,C.road,!plane,railAt,roundEnds);
    // A checkpoint deck can also be a landing lip. Include its real path so
    // terrain cuts the gap rather than growing a hill through the flight.
    if(roundEnds)g.jumpPath=path.map(p=>[p.x,p.y,p.z]);
  }
  g.box(cx-w/2-.6,0,-.5,cx-w/2,6,.5,c);g.box(cx+w/2,0,-.5,cx+w/2+.6,6,.5,c);g.box(cx-w/2-.6,6,-.5,cx+w/2+.6,6.8,.5,c);
}

// Curved connectors use the same road, curbs, guardrail runs and collision
// geometry as the catalog pieces. The shell clears the chase camera and gates.
function roadSection({roadFrames,tunnel}){
  const g=new Builder();
  g.ribbon(roadFrames);
  if(tunnel){
    const point=(f,[side,height])=>{
      const d=side*(f.width*.5+1.5);
      return [f.x+f.nx*d,f.y+height,f.z+f.nz*d];
    };
    const arch=[[-1,-1],[-1,4],[-.74,7],[-.38,8.5],[.38,8.5],[.74,7],[1,4],[1,-1]];
    for(let i=1;i<roadFrames.length;i++){
      const p=roadFrames[i-1],q=roadFrames[i];
      const rib=i===1||i===roadFrames.length-1||i%10===0;
      for(let j=1;j<arch.length;j++){
        const a=arch[j-1],b=arch[j];
        g.quad(point(p,a),point(p,b),point(q,b),point(q,a),rib?C.edge:0x465361);
      }
    }
  }
  return g.geometry();
}
export function buildPart(name,definition,color=0,env='summer',deck=true,rails='both',smooth=false,roundEnds=null,widths=null){
  if(!definition)throw new Error('Unknown TerraRush replacement: '+name);
  if(definition.roadFrames)return roadSection(definition);
  const paletteEnv=({1:'summer',2:'winter',3:'desert'})[color]||env;
  const g=new Builder(),[lo,hi]=definition.bounds,paint=color>=32?paints[color-32]??C.concrete:paletteEnv==='winter'?0xb7c7cf:paletteEnv==='desert'?0xbda774:C.concrete;
  const width=hi[0]-lo[0],depth=hi[2]-lo[2],height=hi[1]-lo[1];
  if(name==='RouteArrow'){
    // Painted chevron: visible in both editor and game, never a physical bump.
    g.quad([-1.4,.02,-1.4],[0,.02,.7],[0,.02,1.8],[-1.4,.02,-.3],C.mark);
    g.quad([0,.02,.7],[1.4,.02,-1.4],[1.4,.02,-.3],[0,.02,1.8],C.mark);
  }
  else if(/Start|Checkpoint|Finish/.test(name))gate(g,name,deck,widths,roundEnds);
  else if(/^Sign/.test(name)){
    g.box(-.25,0,-9.5,.25,5.5,-9,C.steel);g.box(-3.5,4,-9.6,3.5,6.5,-9.1,C.edge);
    const flip=/Left|Down/.test(name)?-1:1;
    if(/Arrow/.test(name)){const shape=new THREE.Shape();shape.moveTo(-2*flip,-.35);shape.lineTo(.5*flip,-.35);shape.lineTo(.5*flip,-.9);shape.lineTo(2*flip,0);shape.lineTo(.5*flip,.9);shape.lineTo(.5*flip,.35);shape.lineTo(-2*flip,.35);shape.closePath();const a=new THREE.ShapeGeometry(shape);if(/Up|Down/.test(name))a.rotateZ(Math.PI/2);a.translate(0,5.25,-9.05);g.add(a,C.road);}else g.box(-2.5,4.9,-9.05,2.5,5.5,-9,C.road);
  }
  else if(/^Pillar/.test(name))pillar(g,name,definition.bounds);
  else if(name==='SlopeGentle'){
    // Ease both ends of the 15 m elevation change over the long straights.
    // A crest radius above 430 m keeps the car on the road at racing speed.
    g.ribbon(frames(t=>({x:0,y:7.5*(1-Math.cos(Math.PI*t)),z:10-180*t}),144));
  }
  else if(/Straight|^Slope|^ToTilted/.test(name)){
    let L=name==='StraightShort'?10:20,y=()=>0,bank=()=>0;
    if(/ToTilted/.test(name)){L=60;bank=t=>(/Left/.test(name)?-10:10)*t;y=()=>5;}
    else if(/Tilted/.test(name)){bank=()=>-10;y=()=>5;}
    else if(/SlopeUpLong/.test(name)){L=40;y=t=>10*t*t;}
    else if(/SlopeDownLong/.test(name)){L=40;y=t=>10*(1-t)*(1-t);}
    else if(/SlopeUp/.test(name))y=t=>5*t*t;
    else if(/SlopeDown/.test(name))y=t=>5*(1-t)*(1-t);
    else if(/^Slope$/.test(name))y=t=>10*t;
    const z=/SlopeDownLong/.test(name)?30:name==='StraightShort'?5:10,w=/Wide/.test(name)?20:10;
    const path=roundEnds?roundedLine(L,y,bank,z,w,roundEnds):line(L,y,0,z).map((p,i,a)=>({...p,bank:bank(i/(a.length-1))}));
    if(widths)path.forEach(p=>{
      // Rounded noses add nonuniform samples: use physical distance for the
      // taper and preserve the elliptical width multiplier at an open lip.
      const t=(z-p.z)/L,rounding=roundEnds?p.width/w:1;
      p.width=THREE.MathUtils.lerp(widths[0],widths[1],smoothOffset(t))*rounding;
    });
    const railAt=(i,side)=>{
      if(!(rails==='both'||(rails==='left'&&side<0)||(rails==='right'&&side>0)))return false;
      // End the rail before the rounded lip: no inward hooks beside a jump.
      // The driving surface, slope and end position are unchanged.
      for(const [end,lip] of [['start',path[0]],['end',path.at(-1)]] )if(roundEnds===end||roundEnds==='both'){
        if([path[i],path[i+1]].some(p=>Math.hypot(p.x-lip.x,p.z-lip.z)<4-1e-6))return false;
      }
      return true;
    };
    // Terrain uses the complete centreline even where the visual rail ends.
    g.ribbon(path,w,C.road,true,railAt,roundEnds);
    if(roundEnds)g.jumpPath=path.map(p=>[p.x,p.y,p.z]);
    if(/Pillar/.test(name))pillar(g,'PillarShort',[[-5,0,-5],[5,5,5]]);
  }
  else if(/^TurnS(Left|Right|Long)/.test(name)){
    const length=/Long/.test(name)?80:60,dir=/Left/.test(name)?-1:1;
    g.ribbon(smooth?smoothLane(length,dir):frames(t=>{const dx=dir*120*t*(1-t),n=Math.hypot(length,dx);return{x:dir*20*(3*t*t-2*t*t*t),y:0,z:10-length*t,nx:length/n,nz:dx/n};},64),10);
  }
  else if(/^Turn/.test(name)){
    const radius=/Sharp/.test(name)?10:/Long3/.test(name)?90:/Long2/.test(name)?70:/Long/.test(name)?50:30;
    const wide=/Wide/.test(name),left=/LeftWide/.test(name),path=curve(radius+(left?20:0),wide?20:10,/Tilted/.test(name)?-10:0,roundEnds);
    // Stop before the rounded cap narrows: the extended side rails stay on
    // the full-width road edge instead of curling inward across the jump.
    const railAt=i=>[path[i],path[i+1]].every(p=>p.width>=(wide?20:10)-1e-6);
    g.ribbon(path,wide?20:10,C.road,true,railAt,roundEnds);
    if(/Pillar/.test(name))pillar(g,'PillarShort',[[-5,0,-5],[5,5,5]]);
  }
  else if(/^ToWide/.test(name)){
    const side=/Left/.test(name)?-1:/Right/.test(name)?1:0;
    g.ribbon(frames(t=>({x:side*5*t,y:0,z:10-20*t,width:10+10*t})),20);
  }
  else if(/^Intersection/.test(name)){
    if(/Y/.test(name)){
      const signs=name==='IntersectionYLongLeft'?[-1]:[-1,1];
      const nose=[],gapEdges=[];
      for(const sign of signs){
        const path=smooth?smoothLane(80,sign):frames(t=>({x:sign*20*t*t,y:0,z:10-80*t}));
        // Adjacent fork segments share the same cross-section vertices. Using
        // separate segment normals leaves tiny cracks at the curved joins.
        if(!smooth)path.forEach((p,i)=>{const a=path[Math.max(0,i-1)],b=path[Math.min(path.length-1,i+1)],dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz);p.nx=-dz/len;p.nz=dx/len;});
        // The two branch ribbons meet at x=0; they must not draw duplicate
        // coplanar pavement in the shared stem of the junction.
        if(signs.length===2)path.forEach(p=>{const middle=-p.x/(10*p.nx);if(sign>0)p.minU=Math.max(-.5,middle);else p.maxU=Math.min(.5,middle);});
        // Shared pavement is open: an inner rail must not cut through the
        // opposite branch. Keep it only after the two lanes have separated.
        const boundaryAt=(i,side)=>signs.length===1||side===sign||Math.abs(path[i].x)*2>11;
        // The clipped inner edge is inside one shared paved surface. An
        // underground slab wall here casts a thin shadow through its centre
        // seam (and adds an internal collider), so only build exterior walls.
        g.ribbon(path,10,C.road,true,boundaryAt,null,boundaryAt);
        if(signs.length===2){
          const end=path.findIndex(p=>Math.abs(p.x)*2>11),f=path[end];
          nose.push({inner:[f.x-sign*f.nx*4.6,0,f.z-sign*f.nz*4.6],outer:[f.x-sign*f.nx*5,0,f.z-sign*f.nz*5]});
          gapEdges.push(path.slice(0,end+1).map(p=>{
            const u=sign>0?Math.max(-.5,-p.x/(10*p.nx)):Math.min(.5,-p.x/(10*p.nx));
            return new THREE.Vector2(p.x+p.nx*u*10,p.z+p.nz*u*10);
          }));
        }

      }
      if(nose.length===2){
        const [left,right]=nose,frontZ=Math.max(left.inner[2],right.inner[2])+1.6;
        const sections=frames(t=>{const u=1-t;const point=(key,offset)=>[u*u*left[key][0]+t*t*right[key][0],0,u*u*left[key][2]+2*u*t*(frontZ+offset)+t*t*right[key][2]];return{inner:point('inner',0),outer:point('outer',-.4)};},12);
        g.boundary(sections);
        // Seal the small V-shaped earth wedge in front of the new nose.
        // Its perimeter uses the same clipped ribbon edges, with no overlap.
        const outline=[...gapEdges[0],...sections.slice(1,-1).map(s=>new THREE.Vector2(s.outer[0],s.outer[2])),...gapEdges[1].slice().reverse()];
        const split=outline.findIndex(p=>Math.abs(p.x)>1e-7);
        const contour=[outline[Math.max(0,split-1)],...outline.slice(split,outline.length-Math.max(0,split-1))];
        for(const face of THREE.ShapeUtils.triangulateShape(contour,[])){
          const points=face.map(i=>[contour[i].x,0,contour[i].y]),part=g.quad(...points,points[0],C.road);
          part.attributes.roadDetail.array.fill(1);
          const pos=part.attributes.position;
          part.setAttribute('roadUV',new THREE.Float32BufferAttribute(Array.from({length:pos.count},(_,i)=>[pos.getX(i),pos.getZ(i)]).flat(),2));
        }
      }
    }else{
      // Three non-overlapping rectangles leave a clean four-way intersection.
      const pavement=(x0,z0,x1,z1)=>{const q=g.quad([x0,0,z0],[x0,0,z1],[x1,0,z1],[x1,0,z0],C.road);q.attributes.roadDetail.array.fill(1);q.setAttribute('roadUV',new THREE.Float32BufferAttribute([x0,z0,x0,z1,x1,z1,x0,z0,x1,z1,x1,z0],2));};
      pavement(-5,-10,5,10);pavement(-10,-5,-5,5);pavement(5,-5,10,5);
      for(const sx of [-1,1])for(const sz of [-1,1]){
        const section=(x,z,ox,oz)=>({inner:[sx*x,0,sz*z],outer:[sx*ox,0,sz*oz]});
        const sections=[section(4.6,10,5,10)];
        for(let i=0;i<=12;i++){const angle=Math.PI+i*Math.PI/24;sections.push(section(6+1.4*Math.cos(angle),6+1.4*Math.sin(angle),6+Math.cos(angle),6+Math.sin(angle)));}
        sections.push(section(10,4.6,10,5));g.boundary(sections);
        // Fill the tiny round corner outside the plus-shaped deck.
        for(let i=1;i<sections.length-2;i++){const a=sections[i].outer,b=sections[i+1].outer,q=g.quad([sx*5,0,sz*5],a,b,[sx*5,0,sz*5],C.road);q.attributes.roadDetail.array.fill(1);const p=q.attributes.position;q.setAttribute('roadUV',new THREE.Float32BufferAttribute(Array.from({length:p.count},(_,j)=>[p.getX(j),p.getZ(j)]).flat(),2));}
      }
    }
  }
  else if(name==='OuterCornerWide')g.ribbon(curve(10,20),20);
  else if(/^WallTrack/.test(name)){
    if(/MiddleCorner/.test(name)){for(let i=0;i<24;i++){const a=i*Math.PI/48,b=(i+1)*Math.PI/48;g.quad([10-20*Math.cos(a),0,10-20*Math.sin(a)],[10-20*Math.cos(b),0,10-20*Math.sin(b)],[10-20*Math.cos(b),5,10-20*Math.sin(b)],[10-20*Math.cos(a),5,10-20*Math.sin(a)],C.wall);}}
    else if(/Middle/.test(name))g.box(-10,0,-10,10,5,-9,C.wall);
    else if(/Ceiling/.test(name))g.box(-10,4.3,-10,10,5,10,C.wall);
    else{for(let i=0;i<32;i++){const a=i*Math.PI/64,b=(i+1)*Math.PI/64;const top=/Top/.test(name);const y=t=>top?20*Math.cos(t):20*(1-Math.cos(t)),z=t=>10-20*Math.sin(t);g.quad([-10,y(a),z(a)],[10,y(a),z(a)],[10,y(b),z(b)],[-10,y(b),z(b)],C.wall);}}
  }
  else if(/^PlaneWall/.test(name))g.box(lo[0],0,hi[2]-.8,hi[0],5,hi[2],C.wall);
  else if(/^Plane|^HalfPlane/.test(name)){
    if(/Vertical/.test(name)){
      for(let i=0;i<32;i++){const a=i*Math.PI/64,b=(i+1)*Math.PI/64;g.quad([-10,20*(1-Math.cos(a)),10-20*Math.sin(a)],[10,20*(1-Math.cos(a)),10-20*Math.sin(a)],[10,20*(1-Math.cos(b)),10-20*Math.sin(b)],[-10,20*(1-Math.cos(b)),10-20*Math.sin(b)],paint);}
    }else if(/Slope/.test(name))g.wedge(lo[0],hi[0],lo[2],hi[2],0,10,paint,-.7);
    else g.box(lo[0],-.6,lo[2],hi[0],0,hi[2],paint);
  }
  else if(/Block/.test(name)){
    let x0=lo[0],x1=hi[0],z0=lo[2],z1=hi[2];
    if(/^HalfBlock/.test(name))z0=(z0+z1)/2;
    if(/Slope|Sloped/.test(name)){
      let low=0,high=Math.max(5,height);if(/Down/.test(name))[low,high]=[high,0];g.wedge(x0,x1,z0,z1,low,high,paint,0);
    }else g.box(x0,0,z0,x1,5,z1,paint);
  }
  else throw new Error('No procedural builder for '+name);
  return g.geometry();
}

export class LayoutMeshes{
  constructor(types){this.types=types;this.cache=new Map();this.material=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.9,side:THREE.DoubleSide});this.surfaceMaterial=this.material.clone();this.surfaceMaterial.polygonOffset=true;this.surfaceMaterial.polygonOffsetFactor=-2;this.surfaceMaterial.polygonOffsetUnits=-2;}
  geometry(type,color,env,deck=true,rails='both',smooth=false,roundEnds=null,widths=null){const name=type.replace(/^tr:/,''),key=[name,color,env,deck,rails,smooth,roundEnds,widths?.join(',')].join(':');if(!this.cache.has(key))this.cache.set(key,buildPart(name,this.types[name],color,env,deck,rails,smooth,roundEnds,widths));return this.cache.get(key);}
  build(track){const root=new THREE.Group(),groups=new Map(),m=new THREE.Matrix4(),scale=vec(1,1,1);track.blocks.forEach((b,i)=>{const k=b.t+':'+b.color+':'+(b.deck!==false)+':'+(b.rails??'both')+':'+(b.smooth===true)+':'+(b.roundEnds??'')+':'+(b.widths?.join(',')??'');if(!groups.has(k))groups.set(k,[]);groups.get(k).push([b,i]);});for(const items of groups.values()){const [first]=items[0],surface=!/^(?:(?:Half|Quarter)?Block|Pillar|Sign)/.test(first.t.slice(3)),mesh=new THREE.InstancedMesh(this.geometry(first.t,first.color,track.env,first.deck!==false,first.rails??'both',first.smooth===true,first.roundEnds??null,first.widths??null),surface?this.surfaceMaterial:this.material,items.length);mesh.renderOrder=surface?1:0;mesh.userData.indices=items.map(([,i])=>i);items.forEach(([b],i)=>{m.compose(vec(b.x*5,b.y*5,b.z*5),orientation(b.r,b.axis),scale);mesh.setMatrixAt(i,m);});mesh.computeBoundingBox();mesh.computeBoundingSphere();mesh.castShadow=mesh.receiveShadow=true;if(first.t==='tr:RouteArrow'){mesh.userData.collision=false;mesh.castShadow=false;mesh.renderOrder=2;}root.add(mesh);}return root;}
}
