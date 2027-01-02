import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=name=>readFileSync(new URL(name,import.meta.url),'utf8');
// The hidden /link frame has no preload. Exercise the actual window bridge, IPC handlers and placement without Electron.
test('the window places the native page, scales it with zoom, and gets it out of the way of menus',()=>{
 const main=source('main.cjs'),listeners={},api={},win={webContents:{getZoomFactor:()=>1.25}};
 const electron={contextBridge:{exposeInMainWorld:(k,v)=>api[k]=v},ipcRenderer:{send:(k,r)=>listeners[k]({sender:win.webContents},r)},ipcMain:{on:(k,f)=>listeners[k]=f}};
 const view={setVisible(v){this.visible=v},setBounds(r){this.bounds={...r}},setBorderRadius(r){this.radius=r}};
 const context={win,shown:false,stageRect:null,frameRect:null,...electron,tabs:new Map([['tab',{view}]]),active:'tab',clearTimeout};
 runInNewContext(main.slice(main.indexOf('function place()'),main.indexOf("ipcMain.handle('aq:info'")),context);
 runInNewContext(source('preload.cjs'),{require:()=>electron,location:new URL('https://example.com'),process:{argv:[]}});
 const {frame,stage}=api.aqDesktop,box={visible:true,x:0,y:0,width:1200,height:900};
 assert.equal(typeof stage,'function');assert.equal(api.cbaDesktop,undefined);
 frame(box);stage({visible:true,x:512,y:96,width:480,height:600,radius:8});
 assert.deepEqual(view.bounds,{x:640,y:120,width:600,height:750});assert.equal(view.radius,10);assert.equal(view.visible,true);
 frame({...box,overlays:[{x:530,y:100,width:220,height:140}]});assert.equal(view.visible,false);
 frame({...box,overlays:[{x:30,y:100,width:220,height:140}]});assert.equal(view.visible,true);
 stage({visible:false});assert.equal(view.visible,false);
 assert.match(source('../../app/v3/pages/code-web.js'),/aqDesktop\??\.stage/);
});
