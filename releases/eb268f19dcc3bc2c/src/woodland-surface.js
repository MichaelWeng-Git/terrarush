import {woodlandHabitatShader} from './woodland-habitat.js';

export const woodlandShader=`
uniform sampler2D woodlandMask;
precision highp sampler2DArray;
uniform sampler2DArray woodlandColor;
uniform sampler2DArray woodlandNormal;
uniform float woodlandReady;
uniform vec4 woodlandBounds;
float woodlandRockCover=0.0;
${woodlandHabitatShader}
vec4 woodlandField(){
  vec2 uv=(vTerrainPosition.xz-woodlandBounds.xy)/woodlandBounds.zw;
  if(woodlandReady<.5)return vec4(0);
  // The playable island and its enclosing mountains are one ecosystem.
  // Continue soil, grass openings and shaded litter beyond the authored mask.
  vec4 outer=woodlandOuterField(vTerrainPosition.xz);
  if(any(lessThan(uv,vec2(0)))||any(greaterThan(uv,vec2(1))))return outer;
  // The mask defines metre-scale ecotones; small continuous warp removes
  // straight region edges without stretching the repeated material textures.
  vec2 warp=vec2(terrainNoise(vTerrainPosition.xz*.071+31.0),terrainNoise(vTerrainPosition.xz*.065-27.0))-.5;
  uv+=warp*3.4/woodlandBounds.zw;
  vec4 field=texture2D(woodlandMask,vec2(uv.x,1.0-uv.y));
  woodlandRockCover=1.0-field.a;
  field.a=1.0;
  vec2 margin=min(uv,1.0-uv)*woodlandBounds.zw;
  float edge=smoothstep(0.0,32.0,min(margin.x,margin.y));
  field=mix(outer,field,edge);
  woodlandRockCover*=edge;
  return field;
}
vec4 woodlandTile(sampler2DArray atlas,vec2 uv,vec2 dx,vec2 dy,float layer){
  // Each layer repeats and filters independently down to its own final mip.
  // No early average-colour fade: leaf clusters remain visible at mid range.
  return textureGrad(atlas,vec3(uv,layer),dx,dy);
}
vec3 woodlandPlaneNormal(vec3 mapN,vec2 dx,vec2 dy){
  float facing=gl_FrontFacing?1.0:-1.0;
  vec3 n=normalize((viewMatrix*vec4(vTerrainNormal,0)).xyz)*facing;
  vec3 q0=(viewMatrix*vec4(terrainDX,0)).xyz,q1=(viewMatrix*vec4(terrainDY,0)).xyz;
  vec3 t=cross(q1,n)*dx.x+cross(n,q0)*dy.x;
  vec3 b=cross(q1,n)*dx.y+cross(n,q0)*dy.y;
  float scale=inversesqrt(max(max(dot(t,t),dot(b,b)),1e-12));
  mapN=mapN*2.0-1.0;mapN.xy*=1.25*(1.0-smoothstep(.09,.42,terrainDetailFootprint()));
  return normalize(mat3(t*scale*facing,b*scale*facing,n)*mapN);
}
vec4 woodlandPlane(sampler2DArray atlas,vec2 uv,vec2 dx,vec2 dy,vec4 weights,bool colorMap){
  // Shared triangular cells continuously mix random offsets. No single 2m
  // square is stamped across the whole meadow or stretched into slope ribs.
  vec2 a,b,c;vec3 blend;terrainCells(uv,a,b,c,blend);
  blend*=blend;blend/=dot(blend,vec3(1));
  mat2 ra,rb,rc;vec2 oa,ob,oc;
  terrainTransform(a,ra,oa);terrainTransform(b,rb,ob);terrainTransform(c,rc,oc);
  vec4 result=vec4(0);
  // Local dry pine woodland: shaded needle litter is darker than the sunny
  // grass openings. This is baked-looking ground response, not more lights.
  for(int i=0;i<4;i++){
    if(weights[i]<.001)continue;
    #ifdef TERRAIN_DISTANT
    vec4 sa=woodlandTile(atlas,uv,dx,dy,float(i));
    vec4 sb=sa,sc=sa;
    #else
    vec4 sa=woodlandTile(atlas,ra*uv+oa,ra*dx,ra*dy,float(i));
    vec4 sb=woodlandTile(atlas,rb*uv+ob,rb*dx,rb*dy,float(i));
    vec4 sc=woodlandTile(atlas,rc*uv+oc,rc*dx,rc*dy,float(i));
    #endif
    if(!colorMap){
      // Bring each rotated normal back to the shared projection's tangent
      // frame before mixing. Colour and relief must rotate together.
      sa.xy=(transpose(ra)*(sa.xy*2.0-1.0)/length(ra[0]))*.5+.5;
      sb.xy=(transpose(rb)*(sb.xy*2.0-1.0)/length(rb[0]))*.5+.5;
      sc.xy=(transpose(rc)*(sc.xy*2.0-1.0)/length(rc[0]))*.5+.5;
    }
    vec4 sampleValue=sa*blend.x+sb*blend.y+sc*blend.z;
    if(colorMap){
      // Ground does not acquire a different grade when it crosses the sample
      // boundary. The mask changes coverage, never the same material's colour.
      if(i==0){
        // Dry pine grass has an ochre/olive floor. Green comes primarily from
        // the upright leaves, not a pale opaque carpet beneath every clearing.
        sampleValue.rgb*=vec3(.58,.54,.32);
      }
      if(i==1)sampleValue.rgb*=vec3(.48,.43,.32);
      if(i==2)sampleValue.rgb*=vec3(.9,.84,.72);
    }
    result+=sampleValue*weights[i];
  }
  // Convert each plane's tangent normal using its actual sampling axes BEFORE
  // mixing projections, so bump direction follows the same scan as its colour.
  if(!colorMap){
    float coverage=dot(weights,vec4(1));
    result.rgb=woodlandPlaneNormal(result.rgb/max(coverage,.00001),dx,dy)*coverage;
  }
  return result;
}
vec4 woodlandSample(sampler2DArray atlas,vec4 field,bool colorMap){
  // A grass mask marks habitat, not a sealed lawn. Keep visible scanned soil
  // between plants instead of letting weight sharpening turn 60% into 90% turf.
  // Apply the same mix to colour and normal layers on both sides of the map.
  field.r*=.55;
  vec4 weights=vec4(field.rgb,max(0.0,1.0-dot(field.rgb,vec3(1))));
  weights*=weights;weights/=max(dot(weights,vec4(1)),.00001);
  vec3 p=vTerrainPosition/2.0,dx=terrainDX/2.0,dy=terrainDY/2.0;
  vec3 n=abs(normalize(vTerrainNormal));
  float side=1.0-smoothstep(.62,.94,n.y);
  float xSide=smoothstep(.3,.7,n.x/max(n.x+n.z,.00001));
  vec3 projection=vec3(side*xSide,1.0-side,side*(1.0-xSide));
  // Every layer follows the slope, including grass at meadow edges. Projecting
  // that layer only from above stretched its blades into vertical streaks.
  vec4 topWeights=weights*projection.y;
  vec4 slopeWeights=weights;
  vec4 result=vec4(0);
  if(dot(topWeights,vec4(1))>.001)result+=woodlandPlane(atlas,p.xz,dx.xz,dy.xz,topWeights,colorMap);
  if(projection.x>.001&&dot(slopeWeights,vec4(1))>.001)result+=woodlandPlane(atlas,p.zy,dx.zy,dy.zy,slopeWeights*projection.x,colorMap);
  if(projection.z>.001&&dot(slopeWeights,vec4(1))>.001)result+=woodlandPlane(atlas,p.xy,dx.xy,dy.xy,slopeWeights*projection.z,colorMap);
  if(!colorMap)result.rgb=normalize(result.rgb)*.5+.5;
  return result;
}
vec3 woodlandBump(vec3 n,vec3 encodedViewNormal,float facing){
  return normalize(encodedViewNormal*2.0-1.0);
}
`;
