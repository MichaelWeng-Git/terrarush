import * as THREE from '../vendor/three/three.module.js';

// Visual-only road treatment. roadDetail is 1 for asphalt, 2 for edge paint,
// and 0 for all other surfaces. No displacement or collision changes.
export function configureDriveSurfaces(models,renderer,{edgePaint=true}={}){
  const uniforms={
    asphaltEnabled:{value:0},
    asphaltColor:{value:null},asphaltNormal:{value:null},asphaltRoughness:{value:null},
    asphaltTileSize:{value:2.1},asphaltNormalStrength:{value:.45},
    trackEdgePaint:{value:edgePaint?1:0},
    trackEdgeRed:{value:new THREE.Color(0x7e282b)},
    trackEdgeWhite:{value:new THREE.Color(0xaaa99f)},
  };
  let pending=null;
  function loadMap(file,colorSpace){
    return new Promise((resolve,reject)=>{
      let expired=false;
      const timer=setTimeout(()=>{expired=true;reject(new Error('Road texture loading timed out.'));},45000);
      new THREE.TextureLoader().load(new URL('../assets/materials/clean-asphalt/'+file,import.meta.url).href,texture=>{
        clearTimeout(timer);
        if(expired){texture.dispose();return;}
        texture.colorSpace=colorSpace;
        texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
        texture.minFilter=THREE.LinearMipmapLinearFilter;
        texture.magFilter=THREE.LinearFilter;
        texture.anisotropy=Math.min(8,renderer?.capabilities.getMaxAnisotropy()??1);
        texture.needsUpdate=true;
        resolve(texture);
      },undefined,()=>{clearTimeout(timer);reject(new Error('Could not load the asphalt texture.'));});
    });
  }
  async function loadAsphalt(){
    if(!pending)pending=(async()=>{
      const maps=await Promise.allSettled([
        loadMap('clean_asphalt_diff_2k.jpg',THREE.SRGBColorSpace),
        loadMap('clean_asphalt_nor_gl_2k.jpg',THREE.NoColorSpace),
        loadMap('clean_asphalt_rough_2k.jpg',THREE.NoColorSpace),
      ]);
      const failed=maps.find(result=>result.status==='rejected');
      if(failed){for(const result of maps)if(result.status==='fulfilled')result.value.dispose();throw failed.reason;}
      [uniforms.asphaltColor.value,uniforms.asphaltNormal.value,uniforms.asphaltRoughness.value]=maps.map(result=>result.value);
    })().catch(error=>{pending=null;throw error;});
    return pending;
  }
  for(const material of [models.material,models.surfaceMaterial]){
    material.onBeforeCompile=shader=>{
      Object.assign(shader.uniforms,uniforms);
      shader.vertexShader=shader.vertexShader.replace('#include <common>',`#include <common>
        attribute vec2 roadUV;
        attribute float roadDetail;
        varying vec2 vRoadUV;
        varying float vRoadDetail;

`)
        .replace('#include <begin_vertex>',`#include <begin_vertex>
        vRoadUV=roadUV;vRoadDetail=roadDetail;`);
      shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
        varying vec2 vRoadUV;
        varying float vRoadDetail;
        uniform float asphaltEnabled;
        uniform sampler2D asphaltColor;
        uniform sampler2D asphaltNormal;
        uniform sampler2D asphaltRoughness;
        uniform float asphaltTileSize;
        uniform float asphaltNormalStrength;
        uniform float trackEdgePaint;
        uniform vec3 trackEdgeRed;
        uniform vec3 trackEdgeWhite;
        bool isAsphalt(){return asphaltEnabled>0.5&&vRoadDetail>0.5&&vRoadDetail<1.5;}
        bool isPaintedEdge(){return asphaltEnabled>0.5&&trackEdgePaint>0.5&&vRoadDetail>1.5;}
        bool usesRoadTexture(){return isAsphalt()||isPaintedEdge();}
        // Derivative tangent frame follows the same metre-based UVs through
        // curves, ramps and rotated/instanced parts, without adding vertices.
        mat3 roadTangentFrame(vec3 eye,vec3 n,vec2 uv){
          vec3 q0=dFdx(eye),q1=dFdy(eye);
          vec2 st0=dFdx(uv),st1=dFdy(uv);
          vec3 q1perp=cross(q1,n),q0perp=cross(n,q0);
          vec3 t=q1perp*st0.x+q0perp*st1.x;
          vec3 b=q1perp*st0.y+q0perp*st1.y;
          float scale=inversesqrt(max(max(dot(t,t),dot(b,b)),1e-12));
          return mat3(t*scale,b*scale,n);
        }
        float roadHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
        float roadNoise(vec2 p){
          vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
          return mix(mix(roadHash(i),roadHash(i+vec2(1.0,0.0)),f.x),mix(roadHash(i+vec2(0.0,1.0)),roadHash(i+1.0),f.x),f.y);
        }`)
        .replace('#include <color_fragment>',`#include <color_fragment>
        if(vRoadDetail>0.5){
          float footprint=max(fwidth(vRoadUV.y),0.001);
          float detailFade=1.0-smoothstep(0.12,0.65,footprint);
          if(vRoadDetail>1.5){
            // Alternating 2 m edge sections provide an honest distance reference.
            float wave=sin(vRoadUV.y*1.57079633);
            float aa=max(fwidth(wave),0.005);
            float segment=smoothstep(-aa,aa,wave);
            if(isPaintedEdge()){
              // Paint shares the asphalt aggregate, UV scale, normal and
              // roughness. It is a flush coating, not a new raised kerb.
              vec3 aggregate=texture2D(asphaltColor,vRoadUV/asphaltTileSize).rgb;
              float grain=dot(aggregate,vec3(0.2126,0.7152,0.0722));
              // This scan averages about 0.061 in linear luminance. Normalize
              // around its measured mean so the paint keeps real aggregate
              // contrast instead of clipping the entire scan to one shade.
              float paintGrain=clamp(grain/0.061,0.55,1.3);
              float filteredSegment=mix(0.5,segment,detailFade);
              diffuseColor.rgb=mix(trackEdgeRed,trackEdgeWhite,filteredSegment)*paintGrain;
            }else{
              diffuseColor.rgb*=mix(1.0,mix(0.38,1.0,segment),detailFade);
            }
          }else if(isAsphalt()){
            // Replace the old blue vertex tint, rather than multiplying it
            // into the neutral scanned albedo. sRGB decoding is done by WebGL.
            diffuseColor.rgb=texture2D(asphaltColor,vRoadUV/asphaltTileSize).rgb;
          }else{
            // Low-contrast aggregate, filtered away before it can shimmer.
            vec2 cell=floor(vRoadUV*14.0);
            float grain=fract(sin(dot(cell,vec2(127.1,311.7)))*43758.5453);
            float grainFade=1.0-smoothstep(0.02,0.07,max(fwidth(vRoadUV.x),footprint));
            // Larger, irregular 0.5–1 m patches remain readable while moving.
            // Pure repeating stripes can alias at speed; these break that rhythm.
            float macroFade=1.0-smoothstep(0.18,0.8,max(fwidth(vRoadUV.x),footprint));
            float patches=roadNoise(vRoadUV*1.6)*0.7+roadNoise(vRoadUV*3.7)*0.3;
            diffuseColor.rgb*=1.0+(grain-0.5)*0.13*grainFade+(patches-0.5)*0.32*macroFade;
          }
        }`)
        .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        if(usesRoadTexture()){
          roughnessFactor=clamp(texture2D(asphaltRoughness,vRoadUV/asphaltTileSize).g,0.65,1.0);
        }`)
        .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
        if(usesRoadTexture()){
          vec2 asphaltUV=vRoadUV/asphaltTileSize;
          vec3 mapN=texture2D(asphaltNormal,asphaltUV).xyz*2.0-1.0;
          // Keep fine aggregate restrained and fade it before sub-pixel sparkle.
          float normalFade=1.0-smoothstep(0.035,0.16,max(length(dFdx(vRoadUV)),length(dFdy(vRoadUV))));
          mapN.xy*=asphaltNormalStrength*normalFade;
          mat3 roadTBN=roadTangentFrame(-vViewPosition,normal,asphaltUV);
          roadTBN[0]*=faceDirection;roadTBN[1]*=faceDirection;
          normal=normalize(roadTBN*mapN);
        }`);
    };
    material.customProgramCacheKey=()=> 'terrarush-asphalt-painted-edge-v2';
    material.needsUpdate=true;
  }
  return {
    get textures(){return Object.values(uniforms).map(u=>u.value).filter(t=>t?.isTexture);},
    async setAsphalt(enabled){
      uniforms.asphaltEnabled.value=0;
      if(enabled){await loadAsphalt();uniforms.asphaltEnabled.value=1;}
    },
  };
}
