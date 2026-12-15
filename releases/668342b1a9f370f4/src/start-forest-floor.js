import * as T from '../vendor/three/three.module.js';
import {START_FLOOR} from './start-biome-layout.js';
import {mergeVertices} from '../vendor/three/BufferGeometryUtils.js';

// Static, grounded detail. Roots and fallen wood share the existing bark scan;
// they never participate in the driving world or create collision bodies.
export function createStartForestFloor(assets,surface){
 const group=new T.Group();group.name='Starting woodland / roots and fallen wood';group.userData.collision=false;
 const positions=[],uvs=[],colors=[],ends=[],endColors=[];
 const color=new T.Color();let seed=41663;
 const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const ground=(x,z)=>surface(x,z)?.point.y??0;
 function tri(a,b,c,ua,ub,uc){positions.push(...a,...b,...c);uvs.push(...ua,...ub,...uc);colors.push(...Array(9).fill(1));}
 function tube(points,radii,sides=7){
  const rings=[];
  for(let i=0;i<points.length;i++){
   const p=new T.Vector3(...points[i]),dir=new T.Vector3(...points[Math.min(i+1,points.length-1)]).sub(new T.Vector3(...points[Math.max(0,i-1)] )).normalize();
   const side=new T.Vector3().crossVectors(dir,new T.Vector3(0,1,0)).normalize(),up=new T.Vector3().crossVectors(side,dir).normalize();
   rings.push(Array.from({length:sides},(_,j)=>p.clone().addScaledVector(side,Math.cos(j/sides*Math.PI*2)*radii[i]).addScaledVector(up,Math.sin(j/sides*Math.PI*2)*radii[i]).toArray()));
  }
  for(let i=0;i<rings.length-1;i++)for(let j=0;j<sides;j++){
   const k=(j+1)%sides,u=j/sides,v=(j+1)/sides,tone=.68+i/rings.length*.26;
   tri(rings[i][j],rings[i+1][j],rings[i][k],[u,i],[u,i+1],[v,i],tone);
   tri(rings[i][k],rings[i+1][j],rings[i+1][k],[v,i],[u,i+1],[v,i+1],tone);
  }
  return rings;
 }
 for(const tree of START_FLOOR.trees){
  if(tree.height<9)continue;
  const radius=tree.height*.01,base=ground(tree.x,tree.z);
  // Modest root flare; most of each root remains below the soil/litter.
  for(let n=0;n<3;n++){
   const angle=tree.yaw+n*2.399+rand()*.5,reach=.75+rand()*.85,points=[],radii=[];
   for(let k=0;k<5;k++){
    const t=k/4,x=tree.x+Math.cos(angle+t*.3)*reach*t,z=tree.z+Math.sin(angle+t*.3)*reach*t;
    points.push([x,ground(x,z)+radius*(1-t)**2*.4-.045,z]);radii.push(radius*(1-t)**1.3+.01);
   }
   tube(points,radii);
  }
  // Narrow flare seamlessly overlaps the source trunk below knee height.
  const rings=4,sides=9;
  for(let row=0;row<rings-1;row++)for(let j=0;j<sides;j++){
   const point=(i,k)=>{const h=i/(rings-1),a=k/sides*6.283,r=radius*(1.9-h*.95)*(1+.1*Math.sin(k*3));const x=tree.x+Math.cos(a)*r,z=tree.z+Math.sin(a)*r;return[x,(i===0?ground(x,z)-.06:base+h*.35),z];};
   const a=point(row,j),b=point(row+1,j),c=point(row,j+1),d=point(row+1,j+1);
   tri(a,b,c,[j/sides,row],[j/sides,row+1],[(j+1)/sides,row],.75);tri(c,b,d,[(j+1)/sides,row],[j/sides,row+1],[(j+1)/sides,row+1],.75);
  }
 }
 for(const log of START_FLOOR.logs){
  const points=[],radii=[],radius=.2+rand()*.09;
  for(let i=0;i<6;i++){
   const t=i/5,x=log.x+Math.cos(log.yaw)*(t-.5)*log.length,z=log.z+Math.sin(log.yaw)*(t-.5)*log.length;
   points.push([x,ground(x,z)+radius*.58,z]);radii.push(radius*(1-t*.38));
  }
  const rings=tube(points,radii,9);
  for(const i of [0,5])for(let j=0;j<9;j++){
   ends.push(...points[i],...rings[i][j],...rings[i][(j+1)%9]);
   color.setHex(j%3===0?0x8b7655:0xa28e65);endColors.push(...Array(3).fill(color.toArray()).flat());
  }
  for(let i=1;i<5;i+=2){const p=points[i],a=log.yaw+1.2;const end=[p[0]+Math.cos(a)*.7,p[1]+.22,p[2]+Math.sin(a)*.7];tube([p,end],[radius*.3,.025],5);}
 }
 // A few fallen twigs gather around trees rather than evenly covering paths.
 for(const tree of START_FLOOR.trees){
  if(tree.height<12)continue;
  for(let i=0;i<2;i++){
   const a=rand()*6.283,r=1+rand()*1.2,x=tree.x+Math.cos(a)*r,z=tree.z+Math.sin(a)*r,length=.45+rand()*.7;
   const b=rand()*6.283,ex=x+Math.cos(b)*length,ez=z+Math.sin(b)*length;
   tube([[x,ground(x,z)+.018,z],[(x+ex)*.5,ground((x+ex)*.5,(z+ez)*.5)+.04,(z+ez)*.5],[ex,ground(ex,ez)+.015,ez]],[.035,.022,.009],4);
  }
 }
 const rawGeometry=new T.BufferGeometry();rawGeometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));rawGeometry.setAttribute('uv',new T.Float32BufferAttribute(uvs,2));rawGeometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
 const geometry=mergeVertices(rawGeometry);rawGeometry.dispose();geometry.computeVertexNormals();geometry.computeBoundingSphere();
 const source=assets.pine_tree_01.parts.find(p=>!p.material.alphaTest)?.material;
 const material=source?source.clone():new T.MeshStandardMaterial({color:0x756047});material.vertexColors=true;material.roughness=1;material.envMapIntensity=.7;
 material.normalMap=null;material.roughnessMap=null;material.metalnessMap=null;material.aoMap=null;
 const roots=new T.Mesh(geometry,material);roots.name='Root flare, buried roots and forest deadwood';roots.userData.collision=false;roots.receiveShadow=true;group.add(roots);
 const capGeometry=new T.BufferGeometry();capGeometry.setAttribute('position',new T.Float32BufferAttribute(ends,3));capGeometry.setAttribute('color',new T.Float32BufferAttribute(endColors,3));capGeometry.computeVertexNormals();
 const caps=new T.Mesh(capGeometry,new T.MeshStandardMaterial({vertexColors:true,roughness:1,side:T.DoubleSide}));caps.name='Broken wood ends';caps.userData.collision=false;group.add(caps);
 group.userData.stats={triangles:(positions.length+ends.length)/9,drawCalls:2};
 group.dispose=()=>{for(const mesh of group.children){mesh.geometry.dispose();mesh.material.dispose();}group.clear();group.removeFromParent();group.dispatchEvent({type:'dispose'});};
 return group;
}
