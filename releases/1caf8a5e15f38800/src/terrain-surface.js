import * as THREE from '../vendor/three/three.module.js';
import {desertShader} from './desert-surface.js';

// Red desert ground: four scanned layers (see desert-surface.js) over a Red
// Sand base. World-space projections keep every scan at its measured scale
// across patch seams, steep hills and the rounded bridge underside.
// Surface detail is shading only: no displacement or collision changes.
export function createTerrainSurface(renderer){
  const diagnostic=typeof location==='undefined'?'':new URLSearchParams(location.search).get('surfaceDiagnostic');
  const uniforms={
    terrainReady:{value:0},terrainColor:{value:null},
    terrainNormal:{value:null},terrainDetail:{value:null},
    cliffColor:{value:null},cliffNormal:{value:null},cliffReady:{value:0},
    woodlandColor:{value:null},woodlandNormal:{value:null},woodlandReady:{value:0},
    terrainTileSize:{value:3},terrainNormalStrength:{value:1.25},
    terrainPixelHeight:{value:1},
  };
  let pending;
  function loadMap(file,colorSpace){
    return new Promise((resolve,reject)=>{
      let expired=false;
      const timer=setTimeout(()=>{expired=true;reject(new Error('Ground texture loading timed out.'));},45000);
      new THREE.TextureLoader().load(new URL('../assets/materials/desert/'+file,import.meta.url).href,texture=>{
        clearTimeout(timer);
        if(expired){texture.dispose();return;}
        texture.colorSpace=colorSpace;
        texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
        texture.minFilter=THREE.LinearMipmapLinearFilter;
        texture.magFilter=THREE.LinearFilter;
        texture.anisotropy=Math.min(8,renderer?.capabilities.getMaxAnisotropy()??1);
        texture.needsUpdate=true;resolve(texture);
      },undefined,()=>{clearTimeout(timer);reject(new Error('Could not load the desert ground.'));});
    });
  }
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
  const loadLayers=(kind,colorSpace)=>Promise.all(LAYERS.map(name=>loadMap(`${name}/${name}_${kind}_1k.jpg`,colorSpace)));
  function preload(){
    if(!pending)pending=(async()=>{
      const maps=await Promise.allSettled([
        loadMap('red_sand/red_sand_diff_1k.jpg',THREE.SRGBColorSpace),
        loadMap('red_sand/red_sand_nor_gl_1k.jpg',THREE.NoColorSpace),
        loadMap('red_sand/red_sand_arm_1k.jpg',THREE.NoColorSpace),
        loadLayers('diff',THREE.SRGBColorSpace),
        loadLayers('nor_gl',THREE.NoColorSpace),
        loadLayers('arm',THREE.NoColorSpace),
        loadMap('../cliff-side/cliff_side_diff_2k.webp',THREE.SRGBColorSpace),
        loadMap('../cliff-side/cliff_side_nor_gl_2k.webp',THREE.NoColorSpace),
      ]);
      const dispose=result=>{if(result.status==='fulfilled')for(const texture of [result.value].flat())texture.dispose();};
      const failed=maps.slice(0,3).find(result=>result.status==='rejected');
      if(failed){maps.forEach(dispose);throw failed.reason;}
      [uniforms.terrainColor.value,uniforms.terrainNormal.value,uniforms.terrainDetail.value]=maps.slice(0,3).map(result=>result.value);
      uniforms.terrainReady.value=1;
      if(maps.slice(3,6).every(result=>result.status==='fulfilled')){
        uniforms.woodlandColor.value=await layerArray(maps[3].value,null,THREE.SRGBColorSpace);
        uniforms.woodlandNormal.value=await layerArray(maps[4].value,maps[5].value,THREE.NoColorSpace);
        uniforms.woodlandReady.value=1;
      }else{
        // A failed decorative layer must not remove the base ground scan.
        maps.slice(3,6).forEach(dispose);
        console.warn('Desert ground layers unavailable; retaining Red Sand.');
      }
      if(maps.slice(6,8).every(result=>result.status==='fulfilled')){
        [uniforms.cliffColor.value,uniforms.cliffNormal.value]=maps.slice(6,8).map(result=>result.value);uniforms.cliffReady.value=1;
      }else maps.slice(6,8).forEach(dispose);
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
        uniform float terrainReady;
        uniform sampler2D terrainColor;
        uniform sampler2D terrainNormal;
        uniform sampler2D terrainDetail;
        uniform sampler2D cliffColor;
        uniform sampler2D cliffNormal;
        uniform float cliffReady;
        uniform float terrainTileSize;
        uniform float terrainNormalStrength;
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
          return mix(mix(terrainHash(i),terrainHash(i+vec2(1,0)),f.x),
            mix(terrainHash(i+vec2(0,1)),terrainHash(i+vec2(1,1)),f.x),f.y);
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
          w=w*w;w/=dot(w,vec3(1.0));
        }
        void terrainTransform(vec2 cell,out mat2 rotation,out vec2 offset){
          float angle=6.2831853*terrainHash(cell+vec2(17.7,83.1));
          rotation=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))
            *mix(.65,1.4,terrainHash(cell+vec2(91.1,17.9)));
          offset=vec2(terrainHash(cell+vec2(29.1,7.3)),terrainHash(cell+vec2(5.8,63.9)));
        }
        vec3 terrainPlane(sampler2D surfaceMap,vec2 uv,vec2 dx,vec2 dy){
          vec2 a,b,c;vec3 w;terrainCells(uv,a,b,c,w);
          mat2 ra,rb,rc;vec2 oa,ob,oc;
          terrainTransform(a,ra,oa);terrainTransform(b,rb,ob);terrainTransform(c,rc,oc);
          return textureGrad(surfaceMap,ra*uv+oa,ra*dx,ra*dy).rgb*w.x
            +textureGrad(surfaceMap,rb*uv+ob,rb*dx,rb*dy).rgb*w.y
            +textureGrad(surfaceMap,rc*uv+oc,rc*dx,rc*dy).rgb*w.z;
        }
        vec3 terrainSample(sampler2D surfaceMap,vec3 weights){
          vec3 p=vTerrainPosition/terrainTileSize;
          // Derivatives precede the branches so projection boundaries retain
          // valid mip gradients. Flat ground only samples the top projection.
          vec3 dx=terrainDX/terrainTileSize,dy=terrainDY/terrainTileSize;
          vec3 detail=vec3(0.0);
          if(weights.x>0.0)detail+=terrainPlane(surfaceMap,p.zy,dx.zy,dy.zy)*weights.x;
          if(weights.y>0.0)detail+=terrainPlane(surfaceMap,p.xz,dx.xz,dy.xz)*weights.y;
          if(weights.z>0.0)detail+=terrainPlane(surfaceMap,p.xy,dx.xy,dy.xy)*weights.z;
          // Prefilter subpixel blend cells to stop random colours sparkling.
          float footprint=max(length(dx),length(dy))*.6;
          return mix(detail,textureLod(surfaceMap,vec2(.5),11.0).rgb,
            smoothstep(.5,2.0,footprint));
        }
        vec3 terrainProjectedNormal(vec3 q0,vec3 q1,vec2 uv,vec2 st0,vec2 st1,vec3 n,float strength,float facing){
          vec3 q1perp=cross(q1,n),q0perp=cross(n,q0);
          vec3 t=q1perp*st0.x+q0perp*st1.x;
          vec3 b=q1perp*st0.y+q0perp*st1.y;
          float scale=inversesqrt(max(max(dot(t,t),dot(b,b)),1e-12));
          vec3 mapN=textureGrad(terrainNormal,uv,st0,st1).xyz*2.0-1.0;
          mapN.xy*=strength;
          return normalize(mat3(t*scale*facing,b*scale*facing,n)*mapN);
        }
        vec3 terrainNormalPlane(vec3 q0,vec3 q1,vec2 uv,vec2 dx,vec2 dy,vec3 n,float strength,float facing){
          vec2 a,b,c;vec3 w;terrainCells(uv,a,b,c,w);
          mat2 ra,rb,rc;vec2 oa,ob,oc;
          terrainTransform(a,ra,oa);terrainTransform(b,rb,ob);terrainTransform(c,rc,oc);
          return normalize(terrainProjectedNormal(q0,q1,ra*uv+oa,ra*dx,ra*dy,n,strength,facing)*w.x
            +terrainProjectedNormal(q0,q1,rb*uv+ob,rb*dx,rb*dy,n,strength,facing)*w.y
            +terrainProjectedNormal(q0,q1,rc*uv+oc,rc*dx,rc*dy,n,strength,facing)*w.z);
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
        vec4 woodlandFieldValue=woodlandField();
        float terrainRockMix=cliffReady*max(woodlandRockCover,1.0-smoothstep(.52,.83,normalize(vTerrainNormal).y+(terrainNoise(vTerrainPosition.xz*.049)-.5)*.16));
        if(terrainReady>0.5){
          vec2 world=vTerrainPosition.xz;
          float variation=mix(.87,1.13,terrainNoise(world*.035)*.65+terrainNoise(world*.011+17.0)*.35);
          if(terrainRockMix<.999){
            if(woodlandFieldValue.a<.999)diffuseColor.rgb=terrainSample(terrainColor,terrainWeights())*variation;
            if(woodlandFieldValue.a>.001)diffuseColor.rgb=mix(diffuseColor.rgb,woodlandSample(woodlandColor,woodlandFieldValue,true).rgb*variation,woodlandFieldValue.a);
          }
          if(terrainRockMix>.001)diffuseColor.rgb=mix(diffuseColor.rgb,cliffSample(cliffColor,terrainWeights())*variation,terrainRockMix);
          diffuseColor.rgb=desertPaint(diffuseColor.rgb);
        }`)
        .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        float terrainOcclusion=1.0;
        vec4 woodlandDetail=vec4(.5,.5,1,1);
        if(terrainReady>0.5&&woodlandFieldValue.a<.999&&terrainRockMix<.999){
          vec3 detail=terrainSample(terrainDetail,terrainWeights());
          roughnessFactor=clamp(detail.g,0.65,1.0);
          terrainOcclusion=detail.r;
        }
        if(woodlandFieldValue.a>.001&&terrainRockMix<.999){
          #ifndef TERRAIN_DISTANT
          woodlandDetail=woodlandSample(woodlandNormal,woodlandFieldValue,false);
          #endif
          roughnessFactor=mix(roughnessFactor,clamp(woodlandDetail.a,.78,1.0),woodlandFieldValue.a);
          terrainOcclusion=mix(terrainOcclusion,1.0,woodlandFieldValue.a);
        }
        roughnessFactor=mix(roughnessFactor,.94,terrainRockMix);`)
        .replace('#include <aomap_fragment>',`#include <aomap_fragment>
        reflectedLight.indirectDiffuse*=terrainOcclusion;
        reflectedLight.indirectSpecular*=terrainOcclusion;`)
        .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
        vec3 woodlandBaseNormal=normal;
        #ifndef TERRAIN_DISTANT
        if(terrainReady>0.5&&woodlandFieldValue.a<.999&&terrainRockMix<.999){
          vec3 weights=terrainWeights(),p=vTerrainPosition/terrainTileSize;
          vec3 dx=terrainDX,dy=terrainDY;
          float footprint=terrainDetailFootprint();
          vec3 q0=(viewMatrix*vec4(dx,0.0)).xyz,q1=(viewMatrix*vec4(dy,0.0)).xyz;
          dx/=terrainTileSize;dy/=terrainTileSize;
          float strength=terrainNormalStrength*(1.0-smoothstep(0.03125,0.125,footprint));
          if(strength>.01){
            vec3 detailNormal=vec3(0.0);
            if(weights.x>0.0)detailNormal+=terrainNormalPlane(q0,q1,p.zy,dx.zy,dy.zy,normal,strength,faceDirection)*weights.x;
            if(weights.y>0.0)detailNormal+=terrainNormalPlane(q0,q1,p.xz,dx.xz,dy.xz,normal,strength,faceDirection)*weights.y;
            if(weights.z>0.0)detailNormal+=terrainNormalPlane(q0,q1,p.xy,dx.xy,dy.xy,normal,strength,faceDirection)*weights.z;
            normal=normalize(detailNormal);
          }
        }
        if(woodlandFieldValue.a>.001&&terrainRockMix<.999)normal=normalize(mix(normal,woodlandBump(woodlandBaseNormal,woodlandDetail.rgb,faceDirection),woodlandFieldValue.a));
        if(terrainRockMix>.001)normal=normalize(mix(normal,cliffBump(woodlandBaseNormal,terrainWeights(),faceDirection),terrainRockMix));
        #endif
        ${diagnostic==='flat'?'normal=woodlandBaseNormal;':''}`);
      const diagnosticOutput={albedo:'diffuseColor.rgb',mask:'woodlandFieldValue.rgb',rock:'vec3(terrainRockMix)'}[diagnostic];
      if(diagnosticOutput)shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`outgoingLight=${diagnosticOutput};\n#include <opaque_fragment>`);
    };
    material.customProgramCacheKey=function(){return 'terrarush-desert-v2-'+diagnostic+(this.userData.environmentBackdrop?'-distant':'');};
    material.needsUpdate=true;
  }
  return {apply,preload,get textures(){return Object.values(uniforms).map(u=>u.value).filter(t=>t?.isTexture);}};
}
