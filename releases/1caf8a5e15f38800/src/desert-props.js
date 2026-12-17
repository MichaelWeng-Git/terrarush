import * as THREE from '../vendor/three/three.module.js';
import {mergeGeometries} from '../vendor/three/BufferGeometryUtils.js';

// Procedural desert props, built once at load: four cacti. Original shapes,
// no scanned source. They have no collider; cars knock them over (drive-scenery.js).
// tools/build-desert.mjs builds the same props to read their sizes.

let seed=7;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
const range=(a,b)=>a+(b-a)*random();
const paint=(geometry,fn)=>{
  const p=geometry.attributes.position,c=new Float32Array(p.count*3),v=new THREE.Vector3(),col=new THREE.Color();
  for(let i=0;i<p.count;i++){fn(v.fromBufferAttribute(p,i),col,i);c[i*3]=col.r;c[i*3+1]=col.g;c[i*3+2]=col.b;}
  geometry.setAttribute('color',new THREE.BufferAttribute(c,3));geometry.deleteAttribute('uv');return geometry;
};
const flat=(geometry,r,g,b)=>paint(geometry.index?geometry.toNonIndexed():geometry,(v,c)=>c.setRGB(r,g,b));

// A tube along a path with fluted ribs: radius(t) shapes it, tips close to a point.
function tube(points,radius,{radial=12,ribs=0,depth=0,color}={}){
  const curve=new THREE.CatmullRomCurve3(points),n=Math.max(6,points.length*3),positions=[],colors=[],indices=[];
  const frames=curve.computeFrenetFrames(n,false),p=new THREE.Vector3(),col=new THREE.Color();
  for(let i=0;i<=n;i++){
    const t=i/n;curve.getPointAt(t,p);const r=radius(t),N=frames.normals[i],B=frames.binormals[i];
    for(let k=0;k<=radial;k++){
      const a=k/radial*Math.PI*2,groove=ribs?.5+.5*Math.cos(a*ribs):1,rr=r*(1-depth*(1-groove));
      positions.push(p.x+(N.x*Math.cos(a)+B.x*Math.sin(a))*rr,p.y+(N.y*Math.cos(a)+B.y*Math.sin(a))*rr,p.z+(N.z*Math.cos(a)+B.z*Math.sin(a))*rr);
      color(col,t,groove);colors.push(col.r,col.g,col.b);
    }
  }
  for(let i=0;i<n;i++)for(let k=0;k<radial;k++){const a=i*(radial+1)+k,b=a+radial+1;indices.push(a,a+1,b,b,a+1,b+1);}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  g.setIndex(indices);return g.toNonIndexed();
}
const finish=(parts,keepGround=false)=>{const g=mergeGeometries(parts.map(p=>{const q=p.index?p.toNonIndexed():p;for(const k of Object.keys(q.attributes))if(k!=='position'&&k!=='color')q.deleteAttribute(k);return q;}));g.computeVertexNormals();
  g.computeBoundingBox();const b=g.boundingBox;g.translate(-(b.min.x+b.max.x)/2,keepGround?0:-b.min.y,-(b.min.z+b.max.z)/2);g.computeBoundingBox();g.computeBoundingSphere();return g;};
const V=(x,y,z)=>new THREE.Vector3(x,y,z);

// ---- cacti ----
const cactusGreen=(c,t,groove)=>c.setRGB(.10+.07*groove+.03*t,.22+.15*groove+.04*t,.07+.04*groove);
const stem=(points,r,ribs=9)=>tube(points,t=>r*Math.min(1,.55+t*4)*Math.sqrt(Math.max(.0,1-Math.pow(Math.max(0,t-.86)/.14,2))),{radial:ribs*2,ribs,depth:.2,color:cactusGreen});
const blossom=(x,y,z,s,r,g,b)=>flat(new THREE.IcosahedronGeometry(s,0).translate(x,y,z),r,g,b);
function columnar(height,arms){
  const parts=[stem([V(0,0,0),V(.03,height*.5,0),V(0,height,0)],.42)];
  parts.push(blossom(0,height,.0,.2,1,.93,.78));
  for(const [a,y,reach,top] of arms){
    const x=Math.cos(a),z=Math.sin(a);
    parts.push(stem([V(x*.2,y,z*.2),V(x*reach*.75,y+.05,z*reach*.75),V(x*reach,y+.7,z*reach),V(x*reach,top,z*reach)],.27,7));
    parts.push(blossom(x*reach,top,z*reach,.14,1,.9,.72));
  }
  return finish(parts);
}
function barrel(){
  const parts=[tube([V(0,0,0),V(0,.6,0),V(0,1.15,0)],t=>.55*Math.sqrt(Math.max(0,1-Math.pow(2*t-1,2)*.82)),{radial:22,ribs:11,depth:.24,color:(c,t,g)=>c.setRGB(.14+.30*(1-g)+.04*t,.25+.11*g,.07+.03*g)})];
  for(let k=0;k<7;k++){const a=k/7*Math.PI*2;parts.push(blossom(Math.cos(a)*.2,1.13,Math.sin(a)*.2,.1,1,.78,.12));}
  return finish(parts);
}
function pear(){
  const parts=[],pad=(x,y,z,s,yaw,lean)=>{
    const g=new THREE.SphereGeometry(.5,7,5).scale(1,1.3,.2).translate(0,.6,0).scale(s,s,s).rotateZ(lean).rotateY(yaw).translate(x,y,z);
    parts.push(paint(g.toNonIndexed(),(v,c)=>{const h=(v.y-y)/s;c.setRGB(.15+.07*h,.30+.09*h,.10+.03*h);}));
    const top=V(0,1.25*s,0).applyAxisAngle(V(0,0,1),lean).applyAxisAngle(V(0,1,0),yaw);return{x:x+top.x,y:y+top.y,z:z+top.z};
  };
  for(let k=0;k<5;k++){
    const yaw=range(0,6.28),a=range(0,6.28),d=range(0,.8),base=pad(Math.cos(a)*d,-.05,Math.sin(a)*d,range(.8,1.05),yaw,range(-.25,.25));
    for(let m=0,count=1+Math.floor(random()*2);m<count;m++){
      const tip=pad(base.x,base.y-.12,base.z,range(.55,.75),yaw+range(-.5,.5),range(-.7,.7));
      // Ripe fruit along the rim: the one hot colour in the whole plant.
      for(let q=0;q<3;q++)parts.push(blossom(tip.x+range(-.18,.18),tip.y-.02,tip.z+range(-.1,.1),.09,.82,.12,.34));
    }
  }
  return finish(parts);
}

export function createDesertProps(){
  seed=7;
  const cactus=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.9,metalness:0,envMapIntensity:.3});
  const geometries={cactus_tall:columnar(7,[[.4,2.6,1.25,5.4],[3.5,3.4,1.1,5.9]]),cactus_twin:columnar(5.2,[[2.2,1.9,1.05,3.9]]),cactus_barrel:barrel(),cactus_pear:pear()};
  const props={};
  for(const [name,geometry] of Object.entries(geometries)){
    const size=geometry.boundingBox.getSize(new THREE.Vector3());
    props[name]={geometry,material:cactus,size,height:size.y,width:Math.max(size.x,size.z),prop:true};
  }
  return props;
}
