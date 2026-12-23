// The same generators build synchronous offline previews and live courses.
// Yield only when the current slice has used its budget, then resume after
// the browser has had an opportunity to submit and paint the race frame.
export function buildNow(steps){
  let result;
  do{result=steps.next();}while(!result.done);
  return result.value;
}
export async function buildInSlices(steps){
  if(typeof requestAnimationFrame!=='function')return buildNow(steps);
  let start=performance.now();
  for(;;){
    const result=steps.next();
    if(result.done)return result.value;
    if(performance.now()-start<3)continue;
    await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
    start=performance.now();
  }
}
