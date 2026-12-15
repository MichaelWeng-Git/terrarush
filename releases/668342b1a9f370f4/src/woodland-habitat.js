// One broad habitat field controls distant tree groups and their ground cover.
// Keep these bounded hashes equivalent to terrainHash / terrainNoise in GLSL.
const fract=x=>x-Math.floor(x),mix=(a,b,t)=>a+(b-a)*t;
const smooth=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
function hash(x,z){
 let a=fract(x*.1031),b=fract(z*.1031),c=fract(x*.1031);
 const d=a*(b+33.33)+b*(c+33.33)+c*(a+33.33);a+=d;b+=d;c+=d;
 return fract((a+b)*c);
}
function noise(x,z){
 const ix=Math.floor(x),iz=Math.floor(z),u=smooth(0,1,x-ix),v=smooth(0,1,z-iz);
 return mix(mix(hash(ix,iz),hash(ix+1,iz),u),mix(hash(ix,iz+1),hash(ix+1,iz+1),u),v);
}
export function woodlandHabitat(x,z){
 const grove=smooth(.30,.70,noise(x*.0105+13,z*.0105+13));
 const opening=smooth(.30,.66,noise(x*.023+41,z*.023+41));
 const grass=(.12+opening*.62)*(1-grove*.68);
 const litter=(.12+grove*.70)*(1-grass*.8);
 return {grove,grass,litter};
}
export const woodlandHabitatShader=`
vec4 woodlandOuterField(vec2 world){
 float grove=smoothstep(.30,.70,terrainNoise(world*.0105+13.0));
 float opening=smoothstep(.30,.66,terrainNoise(world*.023+41.0));
 float grass=(.12+opening*.62)*(1.0-grove*.68);
 float litter=(.12+grove*.70)*(1.0-grass*.8);
 return vec4(grass,litter,.04,1.0);
}
`;
