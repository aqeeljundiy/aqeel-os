import test from 'node:test';
import assert from 'node:assert/strict';
import {answerFiles,addComment,checkSummary} from '../app/v3/pages/code-changes.js';

test('answer review uses the first input and last result once per path and keeps the source for undo',()=>{
 const files=answerFiles(['one','two'],[{files:[{path:'a',before:'first',oldRevision:'first',after:'middle'},{path:'b',before:null,after:'new'}]},{files:[{path:'a',before:'middle',after:'last',revision:'last'}]}]);
 assert.deepEqual(files.map(f=>[f.path,f.version,f.before,f.after]),[['a','one','first','last'],['b','one',null,'new']]);
 assert.equal(files[0].oldRevision,'first');assert.equal(files[0].revision,'last');
 assert.throws(()=>answerFiles(['one','two'],[{files:[]},{error:'incomplete'}]),/incomplete/)
});
test('only a positive acknowledgement dismisses a line comment',async()=>{
 const point={text:'suggestion'};
 for(const pointFn of [()=>{},()=>false,()=>1,async()=>{throw Error('Busy')}])assert.equal(await addComment({point:pointFn},point),false);
 assert.equal(await addComment({point:async p=>p===point},point),true)
});

import {fileLabels} from '../app/v3/pages/code-git.js';
test('review and push keep whole basenames and the folder that disambiguates each one',()=>{
 const files=['packages/shop/ui/confirm-order-a.css','packages/shop/ui/confirm-order-b.css','projects/red/ui/app.js','projects/blue/ui/app.js','app.js'];
 assert.deepEqual([...fileLabels(files).values()],['confirm-order-a.css','confirm-order-b.css','red/ui/app.js','blue/ui/app.js','app.js'])
});

import {moveFocus} from '../app/v3/pages/code-git.js';
test('arrow keys move within the file list, wrap in Git menus and leave Tab alone',()=>{
 let focused=0,prevented=false;
 const items=[0,1,2].map(i=>({focus(){focused=i}})),list={querySelectorAll:()=>items};
 const key=(key,wrap=false)=>moveFocus({key,target:items[focused],preventDefault(){prevented=true},stopPropagation(){}},list,'button',wrap);
 key('Tab');assert.equal(prevented,false);
 key('ArrowDown');assert.equal(focused,1);assert.equal(prevented,true);
 key('End');assert.equal(focused,2);
 key('ArrowDown');assert.equal(focused,2);
 key('ArrowDown',true);assert.equal(focused,0);
 key('ArrowUp',true);assert.equal(focused,2);
 key('Home');assert.equal(focused,0)
});

import {reviewSelection} from '../app/v3/pages/code-changes.js';
test('only the checked contents or permissions go to Git, including binary and mode-only edits',()=>{
 const f={path:'run',proof:'proof',mode:{before:'100644',after:'100755'},parts:2},item={path:f.path,proof:f.proof};
 const take=(...parts)=>reviewSelection({...f,take:new Set(parts)});
 assert.deepEqual(take(0),{...item,mode:false});assert.deepEqual(take(1),{...item,mode:true,hunks:[]});
 assert.deepEqual(take(0,1),{...item,mode:true});
 f.parts=1;assert.deepEqual(take(0),{...item,mode:true,hunks:[]});
 f.parts=4;assert.deepEqual(take(3,2,0),{...item,mode:true,hunks:[0,2]})
});

test('Select all and confirmation use only sensitive blocks, including an older whole-file warning',async()=>{
 const {safeParts,needsConsent}=await import('../app/v3/pages/code-changes.js');
 const file={path:'module.js',proof:'p',parts:4,secret:true,hidden:true,secretHunks:[1],mode:{}};
 file.take=safeParts(file);
 assert.deepEqual([...file.take],[0,2,3]);
 assert.deepEqual(reviewSelection(file),{path:file.path,proof:'p',mode:true,hunks:[0,2]});
 assert.equal(needsConsent(file),false);
 file.take.add(1);assert.equal(needsConsent(file),true);
 for(const f of [{...file,secretHunks:undefined},{...file,staged:true},{...file,proof:null}])assert.equal(safeParts(f).size,0);
 assert.equal(needsConsent({...file,secretHunks:undefined}),true);
 assert.equal(needsConsent({...file,secretHunks:[],secret:false}),false);
 assert.equal(answerFiles(['one','two'],[{files:[file]},{files:[{path:file.path}]}])[0].hidden,true);
});

test('opening a changed file places lost focus on its first control without stealing it back',async()=>{
 const {focusReview}=await import('../app/v3/pages/code-changes.js');
 const body={},ownerDocument={body,activeElement:body};let focused=0;
 const file={ownerDocument,querySelector:()=>({focus:({preventScroll})=>{assert.equal(preventScroll,true);focused++}})};
 focusReview(file);assert.equal(focused,1);
 ownerDocument.activeElement={};focusReview(file);assert.equal(focused,1);
});

test('the Push line counts a file once when the checks changed it in two commits',async()=>{
 const {checksRow}=await import('../app/v3/pages/code-git.js');
 const twice=checksRow([{files:[{path:'app.js'}]},{files:[{path:'app.js',added:true}]}]);
 assert.match(twice,/The checks changed app\.js\./);assert.doesNotMatch(twice,/2 files|added/);
 assert.match(checksRow([{files:[{path:'app.js'}]},{files:[{path:'b.js',added:true}]}]),/The checks changed 1 file and added 1\./);
 assert.equal(checksRow([]),'')
});
test('one notice counts the files the checks touched, including skipped comparisons',()=>{
 const f={path:'app.js'},a={path:'manifest.json',added:true};
 assert.equal(checkSummary(),''); assert.equal(checkSummary([]),'');
 assert.equal(checkSummary([{path:'mode',before:'x',after:'x',mode:['100644','100755']}]),'The checks changed mode.');
 assert.equal(checkSummary([{path:'old',before:'text',after:null}]),'The checks removed old.');
 assert.equal(checkSummary([{path:'bundle',change:'changed',added:true}]),'The checks changed bundle.');
 assert.equal(checkSummary([f,a,{path:'old',change:'removed'}],true),'Checks affected 3 files.');
 assert.equal(checkSummary([f]),'The checks changed app.js.');
 assert.equal(checkSummary([a]),'The checks added manifest.json.');
 assert.equal(checkSummary([f,a,{path:'photo.png',skipped:'Binary file'}]),'The checks changed 2 files and added 1.');
 assert.equal(checkSummary([f,f,a],true),'Checks changed 2, added 1.');
 assert.equal(checkSummary([f,a]),'The checks changed 1 file and added 1.');
 assert.equal(checkSummary([a,{path:'y',added:true}]),'The checks added 2 files.');
 assert.equal(checkSummary([f,{path:'x'}]),'The checks changed 2 files.')
});
