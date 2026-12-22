// Shared by the game and the non-interactive film gallery sample.
// This component only renders the animation. It never changes account state.
export function drawSuccess(container){
 container.innerHTML=`
   <div class="success-rays" aria-hidden="true"><svg viewBox="-500 -500 1000 1000" preserveAspectRatio="xMidYMid slice" id="success-rays-svg"></svg></div>
   <div class="success-center"><div class="success-check" aria-hidden="true"><svg viewBox="0 0 48 48"><path d="m12 25 8 8 17-19" fill="none" stroke="currentColor" stroke-width="3"/></svg></div><h1 id="success-title" tabindex="-1">LOGIN COMPLETE</h1></div>
   <div class="success-progress" aria-hidden="true"></div>
`;
 const rays=container.querySelector('svg#success-rays-svg');
for(let i=0;i<48;i++){
 const angle=i*Math.PI/24,x=Math.cos(angle),y=Math.sin(angle),inner=i%3===0?55:90;
 const path=document.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d',`M${x*inner} ${y*inner}L${x*750} ${y*750}`);path.setAttribute('opacity',i%3===0?'.6':'.25');rays.append(path);
}

}
