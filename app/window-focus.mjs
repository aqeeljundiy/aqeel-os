// The browser's windowId is not an X11 window id. Only raise a window of the browser process on its own
// authenticated display. A title from the web is compared as text here, never passed to a command or a regex.
import {execFile} from 'node:child_process';

const xdo=(env,args)=>new Promise(res=>execFile('xdotool',args,{env,timeout:1200,maxBuffer:65536},(err,out)=>res(err?'':out.trim())));
const number=s=>/^[1-9]\d*$/.test(s);

// Return false if another window is still in front. Some desktops deny Chrome's own activation request.
export async function showWindow({env,pid,title,current,run=xdo}){
 const {DISPLAY,XAUTHORITY}=env||{};
 if(!DISPLAY||!XAUTHORITY||!number(pid))return false;
 const x=(...args)=>run({DISPLAY,XAUTHORITY},args);
 const ids=(await x('search','--onlyvisible','--pid',String(pid))).split(/\s+/).filter(number);
 if(!ids.length)return false;
 let id=ids[0];
 if(ids.length>1){
  if(!title||ids.length>32)return false;
  const names=await Promise.all(ids.map(i=>x('getwindowname',i)));
  const hits=ids.filter((_,i)=>names[i]===title||names[i].startsWith(title+' - '));
  if(hits.length!==1)return false;
  id=hits[0]}
 // Check the id again immediately before raising it. A tab or its viewer may have gone away meanwhile.
 if(await x('getwindowpid',id)!==String(pid)||!await current())return false;
 await x('windowactivate','--sync',id,'windowraise',id);
 return await x('getactivewindow')===id}
