import {loadScan} from './drive-texture.js';
import * as THREE from '../vendor/three/three.module.js';
import {desertShader} from './desert-surface.js';

// Red desert ground: four scanned layers including the red sand base.
// World-space projections keep every scan at its measured scale
// across patch seams, steep hills and the rounded bridge underside.
// Surface detail is shading only: no displacement or collision changes.
export function createTerrainSurface(renderer){
  const diagnostic=typeof location==='undefined'?'':new URLSearchParams(location.search).get('surfaceDiagnostic');
  const uniforms={
    cliffColor:{value:null},cliffNormal:{value:null},
    woodlandColor:{value:null},woodlandNormal:{value:null},woodlandReady:{value:0},
    terrainPixelHeight:{value:1},
  };
  let pending;
  const loadMap=(file,colorSpace,options)=>loadScan(new URL('../assets/materials/desert/'+file,import.meta.url).href,colorSpace,renderer,options);
  const LAYERS=['red_sand','red_laterite_soil_stones','sandy_gravel_02','sandstone_cracks'],SIZE=1024;
  function pixels(texture){
    const canvas=document.createElement('canvas');canvas.width=canvas.height=SIZE;
    const context=canvas.getContext('2d',{willReadFrequently:true});
    context.drawImage(texture.image,0,0,SIZE,SIZE);
    return context.getImageData(0,0,SIZE,SIZE).data;
  }
  async function layerArray(textures,alphaTextures,colorSpace){
    // Decode once at loading. Independent layers keep correct mipmaps at
    // every camera distance, without a neighbouring scan's colour leaking in.
    const stride=SIZE*4,data=new Uint8Array(SIZE*stride*LAYERS.length);
    // Read one decoded scan at a time, allowing input and physics between layers.
    const scans=[...textures,...(alphaTextures||[])];
    await Promise.allSettled(scans.map(t=>t.image.decode?.()));
    for(const [layer,texture] of textures.entries()){
      await new Promise(requestAnimationFrame);
      const rgb=pixels(texture),alpha=alphaTextures?pixels(alphaTextures[layer]):null,offset=layer*SIZE*stride;
      // Poly Haven ARM maps keep roughness in green; it rides in the alpha of the normal layer.
      if(alpha)for(let i=0;i<rgb.length;i+=4)rgb[i+3]=alpha[i+1];
      // DataArrayTexture cannot flipY on upload; retain TextureLoader's usual
      // bottom-up UV convention, including the OpenGL tangent normal map.
      for(let row=0;row<SIZE;row++)data.set(rgb.subarray(row*stride,(row+1)*stride),offset+(SIZE-1-row)*stride);
    }
    const anisotropy=textures[0].anisotropy;
    for(const texture of [...textures,...(alphaTextures||[])])texture.dispose();
    const texture=new THREE.DataArrayTexture(data,SIZE,SIZE,LAYERS.length);
    texture.colorSpace=colorSpace;
    texture.internalFormat=colorSpace===THREE.SRGBColorSpace?'SRGB8_ALPHA8':'RGBA8';
    texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
    texture.generateMipmaps=true;texture.minFilter=THREE.LinearMipmapLinearFilter;texture.magFilter=THREE.LinearFilter;
    texture.anisotropy=anisotropy;texture.needsUpdate=true;
    return texture;
  }
  const loadLayers=(kind,colorSpace)=>Promise.all(LAYERS.map(name=>loadMap(`${name}/${name}_${kind}_1k.jpg`,colorSpace,{flip:false})));
  function preload(){
    if(!pending)pending=(async()=>{
      const maps=await Promise.allSettled([
        loadLayers('diff',THREE.SRGBColorSpace),
        loadLayers('nor_gl',THREE.NoColorSpace),
        loadLayers('arm',THREE.NoColorSpace),
        loadMap('../cliff-side/cliff_side_diff_2k.webp',THREE.SRGBColorSpace),
        loadMap('../cliff-side/cliff_side_nor_gl_2k.webp',THREE.NoColorSpace),
      ]);
      const dispose=result=>{if(result.status==='fulfilled')for(const texture of [result.value].flat())texture.dispose();};
      const failed=maps.find(result=>result.status==='rejected');
      if(failed){maps.forEach(dispose);throw failed.reason;}
      // Layer zero already contains all three red-sand scans. There is no
      // intermediate single-sand frame while waiting for the full course.
      const color=await layerArray(maps[0].value,null,THREE.SRGBColorSpace);
      try{
        uniforms.woodlandNormal.value=await layerArray(maps[1].value,maps[2].value,THREE.NoColorSpace);
      }catch(error){color.dispose();maps.forEach(dispose);throw error;}
      uniforms.woodlandColor.value=color;
      [uniforms.cliffColor.value,uniforms.cliffNormal.value]=maps.slice(3).map(result=>result.value);
      uniforms.woodlandReady.value=1;
    })().catch(error=>{pending=null;throw error;});
    return pending;
  }
  function updatePixelHeight(activeRenderer){
    if(!activeRenderer)return;
    uniforms.terrainPixelHeight.value=activeRenderer.getRenderTarget()?.height||activeRenderer.domElement.height||1;
  }
  function apply(material){
    // Match the scan's measured sRGB mean during loading; the shader uses its
    // original diffuse pixels once ready, without multiplying this tint in.
    material.color.setHex(0x8a4f33);
    material.precision='highp';
    if(['albedo','mask','rock'].includes(diagnostic))material.toneMapped=false;
    material.onBeforeRender=updatePixelHeight;
    material.onBeforeCompile=function(shader,activeRenderer){
      // Background ridges share the exact ground palette and lighting. Their
      // subpixel detail uses a cheaper compile variant, not a different tint.
      if(this.userData.environmentBackdrop)shader.defines={...shader.defines,TERRAIN_DISTANT:1};
      // The map preview invokes this compiler with its cloned material as
      // `this`; install the same per-camera callback on that actual material.
      this.onBeforeRender=updatePixelHeight;
      // The preview may render only once. Seed its resolution during compile,
      // then use the camera projection uniform directly even on that first frame.
      updatePixelHeight(activeRenderer||renderer);
      Object.assign(shader.uniforms,uniforms);
      shader.vertexShader=shader.vertexShader.replace('#include <common>',`#include <common>
        varying vec3 vTerrainPosition;
        varying vec3 vTerrainNormal;`)
        .replace('#include <begin_vertex>',`#include <begin_vertex>
        vec4 terrainPosition=vec4(transformed,1.0);
        #ifdef USE_INSTANCING
          terrainPosition=instanceMatrix*terrainPosition;
        #endif
        vTerrainPosition=(modelMatrix*terrainPosition).xyz;
        vTerrainNormal=inverseTransformDirection(transformedNormal,viewMatrix);`);
      shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
        varying vec3 vTerrainPosition;
        varying vec3 vTerrainNormal;
        uniform sampler2D cliffColor;
        uniform sampler2D cliffNormal;
        uniform float terrainPixelHeight;
        uniform mat4 projectionMatrix;
        vec3 terrainDX,terrainDY;
        vec3 terrainWeights(){
          vec3 weights=pow(abs(vTerrainNormal),vec3(4.0));
          weights=max(weights-vec3(.003),vec3(0.0));
          return weights/max(dot(weights,vec3(1.0)),0.00001);
        }
        float terrainHash(vec2 p){
          // Bounded arithmetic avoids large-angle sine precision loss on GPUs.
          vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);
          return fract((q.x+q.y)*q.z);
        }
        float terrainNoise(vec2 p){
          vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
          // terrainHash uses q.x == q.z. Compute both x and y coordinates
          // once per cell and evaluate the four corners in parallel.
          vec4 q=fract(vec4(i,i+1.0)*.1031);
          vec4 x=q.xzxz,y=q.yyww;
          vec4 d=x*(y+33.33)+y*(x+33.33)+x*(x+33.33);
          x+=d;y+=d;
          vec4 h=fract((x+y)*x);
          return mix(mix(h.x,h.y,f.x),mix(h.z,h.w,f.x),f.y);
        }
        void terrainGradients(out vec3 dx,out vec3 dy){
          // Texture filtering must use the derivative of the coordinates that
          // are actually sampled. Re-projecting through the interpolated normal
          // underestimated steep-slope footprints and produced moire stripes.
          dx=dFdx(vTerrainPosition);dy=dFdy(vTerrainPosition);
        }
        float terrainDetailFootprint(){
          // Smooth projected distance controls the normal/detail fade. Keep it
          // separate from exact per-triangle texture derivatives to avoid
          // printing the 2m mesh as scallops along a slope's foot.
          vec3 ray=isOrthographic?normalize(vec3(-viewMatrix[0][2],-viewMatrix[1][2],-viewMatrix[2][2])):normalize(vTerrainPosition-cameraPosition);
          float facing=max(abs(dot(normalize(vTerrainNormal),ray)),.25);
          float pixelSpan=2.0/(abs(projectionMatrix[1][1])*terrainPixelHeight);
          return pixelSpan*(isOrthographic?1.0:length(vTerrainPosition-cameraPosition))/facing;
        }
        // Break up the scan's small aligned clumps as well as whole-tile repeats.
        // Neighbouring triangles share samples along their edge; squared weights
        // keep those transitions smooth without introducing hard cell borders.
        void terrainCells(vec2 uv,out vec2 a,out vec2 b,out vec2 c,out vec3 w){
          uv*=.6;
          vec2 grid=vec2(uv.x-uv.y*0.577350269,uv.y*1.154700538);
          vec2 cell=floor(grid),f=fract(grid);
          if(f.x+f.y<1.0){
            a=cell;b=cell+vec2(1,0);c=cell+vec2(0,1);
            w=vec3(1.0-f.x-f.y,f.x,f.y);
          }else{
            a=cell+vec2(1,1);b=cell+vec2(0,1);c=cell+vec2(1,0);
            w=vec3(f.x+f.y-1.0,1.0-f.x,1.0-f.y);
          }
          // woodlandPlane squares these weights again before normalising.
          w*=w;
        }
        void terrainTransform(vec2 cell,out mat2 rotation,out vec2 offset){
          float angle=6.2831853*terrainHash(cell+vec2(17.7,83.1));
          rotation=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))
            *mix(.65,1.4,terrainHash(cell+vec2(91.1,17.9)));
          offset=vec2(terrainHash(cell+vec2(29.1,7.3)),terrainHash(cell+vec2(5.8,63.9)));
        }
        ${desertShader}
        vec3 cliffWarpGradient(vec3 p,vec3 d){
          return d+vec3(
            .9*cos(p.z*.31+p.x*.19)*(d.z*.31+d.x*.19)+.35*cos(p.y*.73+p.z*.13)*(d.y*.73+d.z*.13),
            .18*cos(p.x*.43)*d.x*.43+.12*cos(p.z*.57)*d.z*.57,
            .85*cos(p.x*.29-p.z*.17)*(d.x*.29-d.z*.17)+.4*cos(p.y*.61+p.x*.11)*(d.y*.61+d.x*.11));
        }
        void cliffCoordinates(out vec3 p,out vec3 dx,out vec3 dy){
          vec3 base=vTerrainPosition/14.5;
          dx=cliffWarpGradient(base,terrainDX/14.5);dy=cliffWarpGradient(base,terrainDY/14.5);
          // Broad continuous geological distortion breaks repeated
          // columns without blending away close mineral/stratum detail.
          p=base+vec3(.9*sin(base.z*.31+base.x*.19)+.35*sin(base.y*.73+base.z*.13),
            .18*sin(base.x*.43)+.12*sin(base.z*.57),
            .85*sin(base.x*.29-base.z*.17)+.4*sin(base.y*.61+base.x*.11));
        }
        vec3 cliffSample(sampler2D map,vec3 weights){
          vec3 p,dx,dy;cliffCoordinates(p,dx,dy);vec3 result=vec3(0);
          vec3 alternate=p+vec3(.43,.69,.27);
          float blend=smoothstep(.3,.7,terrainNoise(vTerrainPosition.xz*.093+vTerrainPosition.y*.031));
          if(weights.x>.001)result+=mix(textureGrad(map,p.zy,dx.zy,dy.zy).rgb,textureGrad(map,alternate.zy,dx.zy,dy.zy).rgb,blend)*weights.x;
          if(weights.y>.001)result+=mix(textureGrad(map,p.xz,dx.xz,dy.xz).rgb,textureGrad(map,alternate.xz,dx.xz,dy.xz).rgb,blend)*weights.y;
          if(weights.z>.001)result+=mix(textureGrad(map,p.xy,dx.xy,dy.xy).rgb,textureGrad(map,alternate.xy,dx.xy,dy.xy).rgb,blend)*weights.z;
          return result;
        }
        vec3 cliffBumpPlane(vec3 q0,vec3 q1,vec2 uv,vec2 dx,vec2 dy,vec3 n,float strength,float facing){
          vec3 t=cross(q1,n)*dx.x+cross(n,q0)*dy.x;
          vec3 b=cross(q1,n)*dx.y+cross(n,q0)*dy.y;
          float scale=inversesqrt(max(max(dot(t,t),dot(b,b)),1e-12));
          vec3 mapN=textureGrad(cliffNormal,uv,dx,dy).xyz*2.0-1.0;mapN.xy*=strength;
          return normalize(mat3(t*scale*facing,b*scale*facing,n)*mapN);
        }
        vec3 cliffBump(vec3 n,vec3 weights,float facing){
          vec3 p,dx,dy;cliffCoordinates(p,dx,dy);
          vec3 q0=(viewMatrix*vec4(terrainDX,0)).xyz,q1=(viewMatrix*vec4(terrainDY,0)).xyz;
          float strength=1.05*(1.0-smoothstep(.22,1.1,terrainDetailFootprint()));
          if(strength<.01)return n;
          vec3 result=vec3(0);
          vec3 alternate=p+vec3(.43,.69,.27);
          float blend=smoothstep(.3,.7,terrainNoise(vTerrainPosition.xz*.093+vTerrainPosition.y*.031));
          if(weights.x>.001)result+=mix(cliffBumpPlane(q0,q1,p.zy,dx.zy,dy.zy,n,strength,facing),cliffBumpPlane(q0,q1,alternate.zy,dx.zy,dy.zy,n,strength,facing),blend)*weights.x;
          if(weights.y>.001)result+=mix(cliffBumpPlane(q0,q1,p.xz,dx.xz,dy.xz,n,strength,facing),cliffBumpPlane(q0,q1,alternate.xz,dx.xz,dy.xz,n,strength,facing),blend)*weights.y;
          if(weights.z>.001)result+=mix(cliffBumpPlane(q0,q1,p.xy,dx.xy,dy.xy,n,strength,facing),cliffBumpPlane(q0,q1,alternate.xy,dx.xy,dy.xy,n,strength,facing),blend)*weights.z;
          return normalize(result);
        }`)
        .replace('#include <color_fragment>',`#include <color_fragment>
        terrainGradients(terrainDX,terrainDY);
        vec4 woodlandFieldValue=vec4(0),woodlandDetail=vec4(0);
        float terrainRockMix=0.0;
        if(woodlandReady>.5){
          vec2 world=vTerrainPosition.xz;
          float slopeY=normalize(vTerrainNormal).y;
          // Noise shifts the two thresholds by at most .08. Retain a
          // guard band around cliffs for neighbouring relief derivatives.
          if(slopeY<.91)terrainRockMix=1.0-smoothstep(.52,.83,slopeY+(terrainNoise(world*.049)-.5)*.16);
          if(slopeY>.40)woodlandFieldValue=woodlandField();
          float variation=mix(.87,1.13,terrainNoise(world*.035)*.65+terrainNoise(world*.011+17.0)*.35);
          if(terrainRockMix<.999)diffuseColor.rgb=woodlandSample(woodlandFieldValue,woodlandDetail).rgb*variation;
          if(terrainRockMix>.001)diffuseColor.rgb=mix(diffuseColor.rgb,cliffSample(cliffColor,terrainWeights())*variation,terrainRockMix);
          diffuseColor.rgb=desertPaint(diffuseColor.rgb);
        }`)
        .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        if(woodlandReady>.5){
          #ifdef TERRAIN_DISTANT
          woodlandDetail.a=1.0;
          #endif
          roughnessFactor=mix(clamp(woodlandDetail.a,.78,1.0),.94,terrainRockMix);
        }`)
        .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
        vec3 woodlandBaseNormal=normal;
        #ifndef TERRAIN_DISTANT
        if(woodlandReady>.5&&terrainRockMix<.999)normal=woodlandBump(woodlandBaseNormal,woodlandDetail.rgb,faceDirection);
        if(terrainRockMix>.001)normal=normalize(mix(normal,cliffBump(woodlandBaseNormal,terrainWeights(),faceDirection),terrainRockMix));
        #endif
        ${diagnostic==='flat'?'normal=woodlandBaseNormal;':''}`);
      const diagnosticOutput={albedo:'diffuseColor.rgb',mask:'woodlandFieldValue.rgb',rock:'vec3(terrainRockMix)'}[diagnostic];
      if(diagnosticOutput)shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`outgoingLight=${diagnosticOutput};\n#include <opaque_fragment>`);
    };
    material.customProgramCacheKey=function(){return 'terrarush-desert-v5-'+diagnostic+(this.userData.environmentBackdrop?'-distant':'');};
    material.needsUpdate=true;
  }
  return {apply,preload,get textures(){return Object.values(uniforms).map(u=>u.value).filter(t=>t?.isTexture);}};
}
