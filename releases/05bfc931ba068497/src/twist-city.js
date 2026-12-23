// Local three-checkpoint practice course only. Both complete buildings and their
// baked low-detail versions are documented in assets/scenery/city/README.md.
import * as THREE from '../vendor/three/three.module.js';
import {attachCityRoadside,CITY_LEVEL} from './twist-roadside.js';
import {cityPlan,streetSurface,attachStreets,onStreet} from './twist-streets.js';
import {laneShader} from './twist-pavement.js';
import {GLTFLoader} from '../vendor/three/GLTFLoader.js';
import {directory,preloadTwistCity} from './twist-city-download.js';
export {preloadTwistCity};
import {instanceBatch,shadowCasterVolume} from './drive-instances.js';

// Keep the original window atlases. Reshape the near and distant shells once
// with the same envelope so that the skyline survives distance switches.
function facadeShape(source,profile){
 if(!profile)return source;
 const g=source.clone(),pos=g.attributes.position;
 g.computeBoundingBox();
 const {min,max}=g.boundingBox;
 const height=max.y-min.y,width=max.x-min.x;
 for(let i=0;i<pos.count;i++){
  const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i),t=(y-min.y)/height;
  if(profile===1)pos.setXYZ(i,x*(1-.44*t),y,z*(1-.24*t));
  else pos.setY(i,y-.68*Math.max(0,t-.69)*height*(x-min.x)/width);
 }
 g.deleteAttribute('normal');g.computeVertexNormals();
 g.computeBoundingSphere();g.computeBoundingBox();
 return g;
}

const glass=[0xffc389,0x649eb1,0x687682,0x76beb2,0xffede0,0xb48672,0x93a9d3,0xb6c1c6];
function district(root,gltf,sites,textures,profile,kind){
 const original=gltf.scenes[0].children[0].material;
 const material=profile?original.clone():original;
 // Neutralise the strong blue baked into the glass before instance tinting.
 material.onBeforeCompile=shader=>{
  const varying='varying vec3 vFacade;\n';
  shader.vertexShader=varying+shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
   vFacade=(instanceMatrix*vec4(position,1.)).xyz;`);
  shader.fragmentShader=varying+shader.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
   float facadeLight=dot(diffuseColor.rgb,vec3(.2126,.7152,.0722));
   diffuseColor.rgb=mix(vec3(facadeLight),diffuseColor.rgb,.14);
   // Use real-world floor heights even after scaling. Fade mullions
   // before they fall below a pixel in the distant skyline.
   vec2 pane=vec2((vFacade.x+vFacade.z)/2.25,vFacade.y/3.65);
   vec2 px=max(vec2(.001),fwidth(pane));
   vec2 frame=(1.-smoothstep(vec2(.012,.048),vec2(.012,.048)+px,abs(fract(pane)-.5)))
      *(1.-smoothstep(vec2(.07),vec2(.38),px));
   float shade=fract(sin(dot(floor(pane+.5),vec2(27.51,85.17)))*430.21);
   diffuseColor.rgb*=1.-.18*shade*(1.-smoothstep(.04,.34,max(px.x,px.y)));
   diffuseColor.rgb*=1.-.42*max(frame.x,frame.y);
   if(vFacade.y<4.8)diffuseColor.rgb*=.57;`);
 };
 material.customProgramCacheKey=()=> 'twist-glass-v3';
 const levels=gltf.scenes.map((scene,i)=>{
  const {geometry:source,name}=scene.children[0];
  const geometry=facadeShape(source,profile);
  geometry.computeBoundingBox();
  const mesh=new THREE.InstancedMesh(geometry,material,sites.length);
  mesh.name=name;mesh.frustumCulled=false;mesh.userData.collision=false;
  mesh.receiveShadow=true;mesh.castShadow=i===1;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0,new THREE.Color());
  // Keep uninitialised instances off the grid until the first camera pass.
  mesh.count=0;
  for(const map of Object.values(material))if(map?.isTexture)textures.add(map);
  root.add(mesh);
  return instanceBatch(mesh);
 });
 const [near,far]=levels;
 const box=near.mesh.geometry.boundingBox.clone().union(far.mesh.geometry.boundingBox);
 const items=sites.map(([x,z,height,turn],i)=>{
  const variation=i*3+profile+kind*5;
  const sy=height/box.max.y;
  const s=THREE.MathUtils.clamp(height/box.max.y,.85,1.08);
  const sx=s*[1,.72,.92,.81][variation%4];
  const sz=s*[.82,1,.76][(i+profile)%3];
  const matrix=new THREE.Matrix4().makeRotationY(turn*Math.PI/2).scale(new THREE.Vector3(sx,sy,sz));
  matrix.setPosition(x,CITY_LEVEL-.2-box.min.y*sy,z);
  const bounds=box.clone().applyMatrix4(matrix);
  const tint=new THREE.Color(glass[variation%glass.length]).multiplyScalar(1.25);
  // Each batch keeps its own last uploaded slot. The same tower can appear
  // in the near colour pass and the simplified shadow pass at the same time.
  return {bounds,close:false,detail:{matrix,tint},proxy:{matrix,tint}};
 });
 return {
  footprints:items.map(item=>item.bounds),
  update(camera,eye,light){
   near.begin();far.begin();
   for(const item of items){
    const distance=item.bounds.distanceToPoint(camera.position);
    const visible=(!camera.isPerspectiveCamera||distance<760)&&eye.intersectsBox(item.bounds);
    item.close=distance<(item.close?85:72);
    near.add(item.detail,visible&&item.close,false);
    far.add(item.proxy,visible&&!item.close,light?.intersectsBox(item.bounds));
   }
   near.finish();far.finish();
  },
  dispose(){
   for(const {mesh} of levels){
    mesh.removeFromParent();mesh.dispose();mesh.geometry.dispose();
   }
   near.mesh.material.dispose();
  }
 };
}

export async function attachTwistCity(root,roadSections){
 const loader=new GLTFLoader();
 const bytes=await preloadTwistCity();
 const gltfs=await Promise.all(bytes.map(data=>loader.parseAsync(data,directory.href)));
 const plan=cityPlan(roadSections);
 const streets=await attachStreets(root,plan);
 const textures=new Set();
 const districts=gltfs.flatMap((model,kind)=>[0,1,2].map(profile=>{
  const sites=plan.buildings[kind].filter((_,i)=>i%3===profile);
  return district(root,model,sites,textures,profile,kind);
 }));
 const roadside=attachCityRoadside(root,roadSections,onStreet);
 const clip=new THREE.Matrix4(),eye=new THREE.Frustum(),casters=shadowCasterVolume();
 let surface;
 return {
  textures:[...textures,streets.atlas],
  applyGround(ground,aggregate){
   if(!surface){
    surface=streetSurface(plan,districts.flatMap(d=>d.footprints),roadSections);
    this.textures.push(surface);
   }
   applyCityGround(ground,aggregate,surface);
   applyCityGround(streets.surface,aggregate,surface);
  },
  update(camera,delta,sun){
   // The course visibility pass has already updated the camera and light.
   eye.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
   const light=sun?.castShadow?casters(eye,sun):null;
   streets.update(eye);
   for(const district of districts)district.update(camera,eye,light);
  },
  dispose(){
   surface?.dispose();streets.dispose();roadside.dispose();
   for(const district of districts)district.dispose();
   for(const texture of textures){texture.dispose();texture.image?.close?.();}
  }
 };
}

// Share the same grain and baked shadows across raised paths and asphalt.
// Only concrete inside the kerbs has joints. Fade them at grazing angles.
function applyCityGround(material,aggregate,map){
 const paving=material.vertexColors;
 material.color.setHex(paving?0xffffff:0x474849);
 material.onBeforeCompile=shader=>{
  shader.uniforms.cityAggregate={value:aggregate};
  shader.uniforms.cityPlan={value:map};
  const varying='varying vec3 vCityGround;\n';
  shader.vertexShader=varying+(paving?'':'attribute vec3 lane; varying vec3 vLane;\n')+shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
   vCityGround=position;
   ${paving?'':'vLane=lane;'}`);
  shader.fragmentShader=varying+(paving?'':laneShader)+'uniform sampler2D cityAggregate,cityPlan;\n'+shader.fragmentShader
   .replace('#include <color_fragment>',`#include <color_fragment>
    vec2 planUv=(vCityGround.xz+vec2(960.,880.))/vec2(1664.,1152.);
    planUv.y=1.-planUv.y;
    vec3 lightMapColor=texture2D(cityPlan,planUv).rgb;
    ${paving?'':'diffuseColor.rgb=cityRoad(diffuseColor.rgb);'}
    diffuseColor.rgb*=lightMapColor;
    float fleck=texture2D(cityAggregate,vCityGround.xz/3.6).g;
    diffuseColor.rgb*=.64+clamp(fleck*5.9,0.,.68);
    ${paving?`
    vec2 slab=vCityGround.xz/1.5;
    vec2 aa=max(fwidth(slab),vec2(.001));
    vec2 joint=(1.-smoothstep(vec2(.006),vec2(.006)+aa*.65,abs(fract(slab+.5)-.5)))
                 *(1.-smoothstep(vec2(.03),vec2(.2),aa));
    float concrete=step(.155,vCityGround.y)*(1.-smoothstep(.02,.07,lightMapColor.g-lightMapColor.r));
    diffuseColor.rgb*=1.-.31*concrete*max(joint.x,joint.y);` : ''}`);
 };
 material.customProgramCacheKey=()=>paving?'twist-sidewalk-v1':'twist-asphalt-v4';
 material.needsUpdate=true;
}
