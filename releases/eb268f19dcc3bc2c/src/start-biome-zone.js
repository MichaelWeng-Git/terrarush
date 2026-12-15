// Art-only sample: starting grove, first bend and the opposing escarpment.
export const startBiomeContains=(x,z)=>x>-78&&x<116&&z>-184&&z<52;
export const smoothRange=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
export function startBiomeWeight(x,z){
 return smoothRange(-78,-55,x)*(1-smoothRange(94,116,x))*smoothRange(-184,-160,z)*(1-smoothRange(32,52,z));
}
export function biomeNoise(x,z){
 const hash=(x,z)=>{let n=Math.imul(x,374761393)^Math.imul(z,668265263);n=Math.imul(n^(n>>>13),1274126177);return((n^(n>>>16))>>>0)/4294967295;};
 const ix=Math.floor(x),iz=Math.floor(z),u=smoothRange(0,1,x-ix),v=smoothRange(0,1,z-iz);
 return (hash(ix,iz)*(1-u)+hash(ix+1,iz)*u)*(1-v)+(hash(ix,iz+1)*(1-u)+hash(ix+1,iz+1)*u)*v;
}
