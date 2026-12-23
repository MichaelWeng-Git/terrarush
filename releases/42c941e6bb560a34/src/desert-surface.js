// Red desert ground. Four scanned Poly Haven layers share one array texture:
// 0 Red Sand (3 m), 1 Red Laterite Soil Stones (2 m), 2 Sandy Gravel 02 (2.5 m),
// 3 Sandstone Cracks (2 m). Coverage is a continuous world-space field, so the
// playable mesa and the distant ridges read as one landscape with no mask edge.
// Shading only: no displacement, no collision change.
// tools/build-desert.mjs ports desertDrift/desertWash to place shrubs along the
// same pale washes; keep both in step when changing the constants below.
export const DESERT_FIELD={driftScale:.018,driftOffset:[11.3,4.7],washScale:.0105,washOffset:[40.2,9.6],washLevel:.47,
  gravelScale:.031,gravelOffset:[70.4,31.2],slabScale:.024,slabOffset:[-23.6,57.1]};
const f=DESERT_FIELD,v2=a=>`vec2(${a.map(n=>n.toFixed(2)).join(',')})`;

export const desertShader=`
precision highp sampler2DArray;
uniform sampler2DArray woodlandColor;
uniform sampler2DArray woodlandNormal;
uniform float woodlandReady;
// Metres of sub-mesh relief and how much of a ledge riser this fragment is; set by woodlandField().
float desertHeight=0.0,desertRiser=0.0,desertCrest=.5;
float desertFbm(vec2 p){
  return terrainNoise(p)*.5+terrainNoise(p*2.03+13.1)*.25+terrainNoise(p*4.01-7.7)*.125+terrainNoise(p*8.07+3.3)*.0625;
}
// rgb = laterite gravel, pale sand, bare sandstone; the remainder is red sand.
vec4 woodlandField(){
  vec2 w=vTerrainPosition.xz;
  float up=normalize(vTerrainNormal).y;
  // Metre-scale breakup keeps every boundary ragged instead of a smooth blob.
  float fine=terrainNoise(w*.83)-.5,mid=terrainNoise(w*.19+5.3)-.5;
  float edge=fine*.11+mid*.08+(terrainNoise(w*3.3-1.7)-.5)*.07;
  // Sand is laid down by a prevailing wind: drifts run long and narrow, feathering out downwind.
  vec2 wind=vec2(.83*w.x+.56*w.y,(-.56*w.x+.83*w.y)*.42);
  // Whole districts are sandier or barer than others; without this the
  // patches repeat at one scale and read as camouflage from a distance.
  float region=terrainNoise(w*.0037+vec2(8.1,2.6))-.5;
  // Wind-laid pale sand: broad drifts plus thin winding dry washes.
  float drift=smoothstep(.50,.74,desertFbm(wind*${f.driftScale}*1.5+${v2(f.driftOffset)})+edge+region*.24-.035);
  float wash=1.0-smoothstep(.012,.05,abs(desertFbm(w*${f.washScale}+${v2(f.washOffset)})-${f.washLevel})+edge*.25);
  float pale=max(drift,wash*.92)*smoothstep(.70,.9,up);
  // Loose dark gravel collects on slopes and in scattered stony patches.
  float scree=1.0-smoothstep(.80,.95,up+fine*.05);
  float gravel=max(scree*.9,smoothstep(.60,.70,desertFbm(w*${f.gravelScale}+${v2(f.gravelOffset)})+edge-region*.16));
  // Bare sandstone pavement where the soil has been stripped off.
  float slab=smoothstep(.60,.635,desertFbm(w*${f.slabScale}+${v2(f.slabOffset)})+edge*.8)*smoothstep(.62,.85,up);
  #ifdef TERRAIN_DISTANT
  // Haze flattens ground contrast on the far ridges.
  pale*=.4;gravel*=.45;slab*=.5;
  #endif
  pale*=1.0-slab;
  // Relief the terrain mesh cannot carry: stepped bedrock benches where soil
  // is thin, hummocks everywhere, low dune ridges across the wind in sand.
  float benches=smoothstep(.40,.58,terrainNoise(w*.011+vec2(2.2,9.4))+mid*.25)*(1.0-pale*.9)*smoothstep(.75,.92,up);
  float t=desertFbm(w*.024+vec2(4.7,1.3))*8.0+terrainNoise(w*.21+3.1)*.42+fine*.16,ft=fract(t);
  float rise=smoothstep(0.0,.14,ft);
  desertRiser=(1.0-smoothstep(.0,.2,ft))*benches;
  float hummock=(terrainNoise(w*.14+11.0)-.5)*.9+mid*.35+fine*.14;
  float dune=(terrainNoise(vec2(wind.x*.55,wind.y*.3)+17.0)-.5)*.5*pale;
  desertCrest=clamp(.5+hummock*.8+dune*1.6+(rise-.5)*benches*.5,0.0,1.0);
  desertHeight=mix(t,floor(t)+rise,benches)*.6+hummock+dune;
  // Risers expose stone; grit gathers at their feet.
  slab=max(slab,desertRiser*.45);pale*=1.0-desertRiser*.75;
  gravel=max(gravel,benches*smoothstep(.2,.34,ft)*(1.0-smoothstep(.34,.5,ft))*.7);
  gravel*=(1.0-slab)*(1.0-pale);
  return vec4(gravel,pale,slab,1.0);
}
vec4 woodlandTile(sampler2DArray atlas,vec2 uv,vec2 dx,vec2 dy,float layer){
  return textureGrad(atlas,vec3(uv,layer),dx,dy);
}
vec3 woodlandPlaneNormal(vec3 mapN,vec2 dx,vec2 dy){
  float facing=gl_FrontFacing?1.0:-1.0;
  vec3 n=normalize((viewMatrix*vec4(vTerrainNormal,0)).xyz)*facing;
  vec3 q0=(viewMatrix*vec4(terrainDX,0)).xyz,q1=(viewMatrix*vec4(terrainDY,0)).xyz;
  vec3 t=cross(q1,n)*dx.x+cross(n,q0)*dy.x;
  vec3 b=cross(q1,n)*dx.y+cross(n,q0)*dy.y;
  float scale=inversesqrt(max(max(dot(t,t),dot(b,b)),1e-12));
  mapN=mapN*2.0-1.0;mapN.xy*=1.35*(1.0-smoothstep(.09,.42,terrainDetailFootprint()));
  return normalize(mat3(t*scale*facing,b*scale*facing,n)*mapN);
}
// The colour and normal/roughness arrays share coordinates and derivatives.
// Pick the triangle, rotate its three scans and compute layer weights once.
#ifndef TERRAIN_DISTANT
vec4 rotatedNormal(mat2 rotation,vec2 p,vec2 dx,vec2 dy,float layer){
  vec4 n=woodlandTile(woodlandNormal,p,dx,dy,layer);
  n.xy=(transpose(rotation)*(n.xy*2.0-1.0)/length(rotation[0]))*.5+.5;
  return n;
}
#endif
vec4 woodlandPlane(vec2 uv,vec2 dx,vec2 dy,vec4 weights,inout vec4 detail){
  #ifndef TERRAIN_DISTANT
  vec2 a,b,c;vec3 blend;terrainCells(uv,a,b,c,blend);
  blend*=blend;blend/=dot(blend,vec3(1));
  // Skip sub-quantization contributions from the other two scan cells.
  // Projected coordinates use explicit gradients even at a cell boundary.
  blend*=step(vec3(.0001),blend);
  blend/=dot(blend,vec3(1));
  mat2 ra,rb,rc;vec2 oa,ob,oc;
  terrainTransform(a,ra,oa);terrainTransform(b,rb,ob);terrainTransform(c,rc,oc);
  vec4 normalLayer=vec4(0);
  #endif
  vec4 size=vec4(.6667,1.0,.8,1.0);
  vec4 result=vec4(0);
  for(int i=0;i<4;i++){
    if(weights[i]<.001)continue;
    vec2 p=uv*size[i],px=dx*size[i],py=dy*size[i];
    #ifdef TERRAIN_DISTANT
    vec4 layer=woodlandTile(woodlandColor,p,px,py,float(i));
    #else
    vec4 layer=vec4(0);

    if(blend.x>0.){
      vec2 st=ra*p+oa,sx=ra*px,sy=ra*py;
      layer+=woodlandTile(woodlandColor,st,sx,sy,float(i))*blend.x;
      normalLayer+=rotatedNormal(ra,st,sx,sy,float(i))*(blend.x*weights[i]);
    }
    if(blend.y>0.){
      vec2 st=rb*p+ob,sx=rb*px,sy=rb*py;
      layer+=woodlandTile(woodlandColor,st,sx,sy,float(i))*blend.y;
      normalLayer+=rotatedNormal(rb,st,sx,sy,float(i))*(blend.y*weights[i]);
    }
    if(blend.z>0.){
      vec2 st=rc*p+oc,sx=rc*px,sy=rc*py;
      layer+=woodlandTile(woodlandColor,st,sx,sy,float(i))*blend.z;
      normalLayer+=rotatedNormal(rc,st,sx,sy,float(i))*(blend.z*weights[i]);
    }
    #endif
    layer.rgb*=i==0?vec3(1.22,.83,.56):i==1?vec3(1.12,.82,.62):i==2?vec3(.98,.76,.53):vec3(1.06,.80,.58);
    result+=layer*weights[i];
  }
  #ifndef TERRAIN_DISTANT
  float coverage=dot(weights,vec4(1));
  normalLayer.rgb=woodlandPlaneNormal(normalLayer.rgb/max(coverage,.00001),dx,dy)*coverage;
  detail+=normalLayer;
  #endif
  return result;
}
vec4 woodlandSample(vec4 field,inout vec4 detail){
  vec4 weights=vec4(max(0.0,1.0-dot(field.rgb,vec3(1))),field.rgb);
  // Sharpen transitions: sand lies in drifts, it does not cross-fade.
  weights*=weights;weights/=max(dot(weights,vec4(1)),.00001);
  vec3 p=vTerrainPosition/2.0,dx=terrainDX/2.0,dy=terrainDY/2.0;
  vec3 n=abs(normalize(vTerrainNormal));
  float side=1.0-smoothstep(.62,.94,n.y);
  float xSide=smoothstep(.3,.7,n.x/max(n.x+n.z,.00001));
  vec3 projection=vec3(side*xSide,1.0-side,side*(1.0-xSide));
  vec4 result=vec4(0);
  if(projection.y>.001)result+=woodlandPlane(p.xz,dx.xz,dy.xz,weights*projection.y,detail);
  if(projection.x>.001)result+=woodlandPlane(p.zy,dx.zy,dy.zy,weights*projection.x,detail);
  if(projection.z>.001)result+=woodlandPlane(p.xy,dx.xy,dy.xy,weights*projection.z,detail);
  #ifndef TERRAIN_DISTANT
  detail.rgb=normalize(detail.rgb)*.5+.5;
  #endif
  // Broad mineral variation: iron-rich orange to paler, dustier ground.
  float iron=terrainNoise(vTerrainPosition.xz*.0071+3.7)*.6+terrainNoise(vTerrainPosition.xz*.023-9.1)*.4;
  result.rgb*=mix(vec3(.93,.98,1.03),vec3(1.10,.97,.86),iron);
  // Metre-scale mottling stays visible from the map, where the grain itself is subpixel.
  result.rgb*=.92+.16*terrainNoise(vTerrainPosition.xz*.31+21.0)*terrainNoise(vTerrainPosition.xz*1.7-4.0)*2.0;
  // Shade hollows and riser cracks, lift crests: relief that reads without relying on the sun angle.
  result.rgb*=(.86+.24*desertCrest)*(1.0-.38*desertRiser);
  // Scattered dark grit and pale flecks: the ground never reads as one smooth sheet.
  float grit=terrainNoise(vTerrainPosition.xz*2.7+5.0),patchy=terrainNoise(vTerrainPosition.xz*.43-11.0);
  result.rgb*=1.0-.20*smoothstep(.70,.82,grit)*smoothstep(.35,.7,patchy);
  result.rgb*=1.0+.14*smoothstep(.74,.86,terrainNoise(vTerrainPosition.xz*3.9-8.0))*smoothstep(.4,.75,1.0-patchy);
  return result;
}
// Painted-desert colour: mineral bands that follow elevation across slopes and
// cliffs, and broad ochre, maroon and pale caliche districts on the flats.
vec3 desertPaint(vec3 c){
  vec2 w=vTerrainPosition.xz;
  float slope=1.0-smoothstep(.72,.97,normalize(vTerrainNormal).y);
  float bed=vTerrainPosition.y*.42+terrainNoise(w*.021+4.0)*2.4;
  float band=terrainNoise(vec2(bed,7.3)),thin=terrainNoise(vec2(bed*3.1+2.0,1.9));
  vec3 strata=mix(vec3(.74,.60,.72),vec3(1.24,1.06,.70),smoothstep(.25,.75,band));
  strata=mix(strata,vec3(1.22,1.16,1.04),smoothstep(.72,.86,thin)*.8);
  c*=mix(vec3(1.0),strata,.22+.5*slope);
  float ochre=smoothstep(.56,.74,terrainNoise(w*.0105+vec2(31.0,5.0))+(terrainNoise(w*.11)-.5)*.2);
  float maroon=smoothstep(.58,.76,terrainNoise(w*.0085+vec2(-12.0,44.0))+(terrainNoise(w*.13+9.0)-.5)*.2);
  c*=mix(vec3(1.0),vec3(1.22,1.07,.66),ochre*.6);
  c*=mix(vec3(1.0),vec3(.78,.62,.70),maroon*.55*(1.0-ochre));
  // Desert varnish: dark streaks running down the steep faces.
  float streak=terrainNoise(vec2(dot(w,vec2(.83,.56))*.9,vTerrainPosition.y*.07+3.0));
  c*=1.0-.34*smoothstep(.55,.8,streak)*smoothstep(.45,.9,slope);
  return c;
}
vec3 woodlandBump(vec3 n,vec3 encodedViewNormal,float facing){
  vec3 detail=normalize(encodedViewNormal*2.0-1.0);
  // Bump from the relief height (Mikkelsen, unnormalised so it is exact in metres).
  vec3 sx=dFdx(-vViewPosition),sy=dFdy(-vViewPosition);
  vec3 r1=cross(sy,n),r2=cross(n,sx);
  float det=dot(sx,r1)*facing;
  vec3 grad=sign(det)*(dFdx(desertHeight)*r1+dFdy(desertHeight)*r2);
  vec3 relief=normalize(abs(det)*n-grad*.55);
  return normalize(detail+relief-n);
}
`;
