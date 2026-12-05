// Single-flight wrapper for async interval callbacks so slow ticks never pile up concurrently (audit 2 Dec 2026).
export function singleFlight(fn,onErr){
 let busy=false;
 return (...args)=>{
  if(busy)return;
  busy=true;
  return Promise.resolve().then(()=>fn(...args)).catch(e=>{if(onErr)onErr(e)}).finally(()=>{busy=false});
 };
}
