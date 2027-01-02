import test from 'node:test';
import assert from 'node:assert/strict';
import {publishAudience} from '../app/live.mjs';

const order=['private','unlisted','public'];
test('publishing keeps who can open a site, and stops when that is more than the person chose',()=>{
 for(const visibility of order)for(const approved of order){
  const go=()=>publishAudience({visibility},{visibility:approved,approved});
  if(order.indexOf(visibility)>order.indexOf(approved))assert.throws(go,/More people can open this site than you chose. Nothing was published/);
  else assert.equal(go(),visibility)}
});
test('a new site gets the choice and never opens wider than agreed',()=>{
 for(const visibility of order)assert.equal(publishAudience(undefined,{visibility,approved:visibility}),visibility);
 assert.equal(publishAudience(undefined,{approved:'public'}),'unlisted');assert.equal(publishAudience(undefined,{visibility:'everyone'}),'unlisted');
 assert.throws(()=>publishAudience(undefined,{approved:'private'}),/More people/)
});
test('an older helper keeps the audience too, and its "Only my team" is never ignored',()=>{
 for(const visibility of order){
  // its AI always says unlisted, also for a public site
  for(const choice of ['unlisted','public',undefined])assert.equal(publishAudience({visibility},{visibility:choice,approved:null}),visibility);
  assert.equal(publishAudience(undefined,{visibility,approved:null}),visibility)}
 assert.equal(publishAudience({visibility:'private'},{visibility:'private',approved:null}),'private');
 for(const visibility of ['unlisted','public'])assert.throws(()=>publishAudience({visibility},{visibility:'private',approved:null}),/More people/)
});
