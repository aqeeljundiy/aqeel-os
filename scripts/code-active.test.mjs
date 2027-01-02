import test from 'node:test';
import assert from 'node:assert/strict';
import {createCodeDeviceRoutes} from '../app/code-device-routes.mjs';
test('a decision needs the original device, the active turn and continuing access',async t=>{
 let result,allowed=true,revoked=false;
 const requests=[],h={user:'one',dev:'pc',agent:'shared',runId:'run',pre:'',active:()=>allowed,revoke:()=>{revoked=true}};
 const routes=createCodeDeviceRoutes({users:{byId:id=>({id})},code:{who:async token=>({user:'one',key:token.slice(4)})},codeRuns:new Map([['h',h]]),
  GATE:{origin:'https://engine.invalid'},readBody:async()=>JSON.stringify({handle:'h',choice:'once'}),send:(_,status,data)=>{result={status,data}}});
 t.mock.method(globalThis,'fetch',async url=>{requests.push(url);return Response.json({})});
 const call=async(op,key='pc')=>{await routes({method:'POST',headers:{authorization:'Bearer aqc_'+key}},{},'/ui/code/engine/'+op);return result.status};
 assert.equal(await call('approval','other'),403);assert.equal(await call('check'),200);
 allowed=false;
 for(const action of ['check','approval','steer'])assert.equal(await call(action),403);
 assert.equal(revoked,true);assert.deepEqual(requests,[]);
});
