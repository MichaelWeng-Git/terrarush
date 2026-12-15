import * as THREE from '../vendor/three/three.module.js';

// The detailed terrain already contains its flat valley floor. Extend that
// surface outside its rectangle instead of drawing a second plane underneath
// it: coplanar valley faces otherwise fight the 30 km plane in the depth buffer.
export function createGroundApron(terrain=null,extent=15000){
  const positions=[],normals=[],indices=[];
  function rectangle(x1,z1,x2,z2){
    if(x2<=x1||z2<=z1)return;
    const offset=positions.length/3;
    positions.push(x1,0,z1,x1,0,z2,x2,0,z1,x2,0,z2);
    for(let i=0;i<4;i++)normals.push(0,1,0);
    indices.push(offset,offset+1,offset+2,offset+2,offset+1,offset+3);
  }
  function seam(x1,z1,y1,x2,z2,y2,nx,nz){
    if(Math.max(y1,y2)<=0)return;
    const offset=positions.length/3;
    positions.push(x1,0,z1,x2,0,z2,x1,y1,z1,x2,y2,z2);
    for(let i=0;i<4;i++)normals.push(nx,0,nz);
    const forward=-(z2-z1)*nx+(x2-x1)*nz>0;
    const faces=forward?[0,1,2,1,3,2]:[0,2,1,1,2,3];
    for(const i of faces)indices.push(offset+i);
  }
  if(terrain){
    const xmin=terrain.x0,xmax=xmin+(terrain.nx-1)*terrain.step;
    const zmin=terrain.z0,zmax=zmin+(terrain.nz-1)*terrain.step;
    const edge=Math.max(extent,Math.abs(xmin)+1000,Math.abs(xmax)+1000,Math.abs(zmin)+1000,Math.abs(zmax)+1000);
    rectangle(-edge,-edge,xmin,edge);rectangle(xmax,-edge,edge,edge);
    rectangle(xmin,-edge,xmax,zmin);rectangle(xmin,zmax,xmax,edge);
    // Smoothing can leave the perimeter up to 1.4 mm above the base. Close
    // that tiny vertical edge exactly, without adding another horizontal
    // layer or changing the height field used by vehicle collision.
    const height=(x,z)=>terrain.heights[z*terrain.nx+x]-terrain.groundHeight;
    for(let x=0;x<terrain.nx-1;x++)for(const z of [0,terrain.nz-1]){
      const worldX=xmin+x*terrain.step,worldZ=zmin+z*terrain.step;
      seam(worldX,worldZ,height(x,z),worldX+terrain.step,worldZ,height(x+1,z),0,z===0?-1:1);
    }
    for(let z=0;z<terrain.nz-1;z++)for(const x of [0,terrain.nx-1]){
      const worldX=xmin+x*terrain.step,worldZ=zmin+z*terrain.step;
      seam(worldX,worldZ,height(x,z),worldX,worldZ+terrain.step,height(x,z+1),x===0?-1:1,0);
    }
  }else rectangle(-extent,-extent,extent,extent);
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
  geometry.setIndex(indices);geometry.computeBoundingBox();geometry.computeBoundingSphere();
  return geometry;
}
