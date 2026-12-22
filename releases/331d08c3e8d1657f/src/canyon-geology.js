import * as THREE from '../vendor/three/three.module.js';

// A separate art surface. The accepted terrain height field, raycasts, contact
// triangles and every road remain untouched. The baked field is identical in
// the road / jump / landing safety corridors.
export function geologySurface(terrain,heights){
  const {nx,nz,x0,z0,step}=terrain;
  if(heights.length!==nx*nz)throw new Error('Canyon surface dimensions do not match this track.');
  return (x,z)=>{
    const gx=(x-x0)/step,gz=(z-z0)/step,ix=Math.floor(gx),iz=Math.floor(gz),u=gx-ix,v=gz-iz;
    if(ix<0||iz<0||ix>=nx-1||iz>=nz-1)return null;
    const i=iz*nx+ix;
    let y,dx,dz;
    if(u+v<=1){dx=(heights[i+1]-heights[i])/step;dz=(heights[i+nx]-heights[i])/step;y=heights[i]+dx*u*step+dz*v*step;}
    else{dx=(heights[i+nx+1]-heights[i+nx])/step;dz=(heights[i+nx+1]-heights[i+1])/step;y=heights[i+nx+1]-dx*(1-u)*step-dz*(1-v)*step;}
    return {point:new THREE.Vector3(x,y,z),normal:new THREE.Vector3(-dx,1,-dz).normalize()};
  };
}

export function applyCanyonGeology(terrain,heights){
  if(!heights||terrain.visualSurface)return;
  const {nx,nz,x0,z0,step}=terrain;
  terrain.visualSurface=geologySurface(terrain,heights);
  terrain.visualHeights=heights;
  for(const mesh of terrain.group.children){
    const g=mesh.geometry,p=g.attributes.position,n=g.attributes.normal;
    for(let i=0;i<p.count;i++){
      const x=Math.round((p.getX(i)-x0)/step),z=Math.round((p.getZ(i)-z0)/step),index=z*nx+x;
      p.setY(i,heights[index]);
      // Shared field derivatives prevent lighting seams at chunk boundaries.
      const dx=(heights[z*nx+Math.min(nx-1,x+1)]-heights[z*nx+Math.max(0,x-1)])/(2*step);
      const dz=(heights[Math.min(nz-1,z+1)*nx+x]-heights[Math.max(0,z-1)*nx+x])/(2*step);
      const length=Math.hypot(dx,1,dz);n.setXYZ(i,-dx/length,1/length,-dz/length);
    }
    p.needsUpdate=n.needsUpdate=true;g.computeBoundingBox();g.computeBoundingSphere();
  }
}
