// Tests for AI hours on a Kirimdev line (app/kirimdev.mjs modeAt). Run: node --test scripts/kirimdev-hours.test.mjs
// A Live line is the AI's only inside its weekly windows (Jakarta time, UTC+7); outside them it works as Draft. The line itself
// (drafts outside, answers inside, a reply finished after them, saving) is tested in kirimdev.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {modeAt,silentAt} from '../app/kirimdev.mjs';

const wib=s=>Date.parse(s+':00+07:00');
test('AI hours: Live inside a window, Draft outside; a window past midnight belongs to its start day; Test and Draft stay as set',()=>{
 const live={mode:'live',hours:{ai:[{days:[1,2,3,4,5],from:'09:00',to:'17:00'},{days:[5],from:'22:00',to:'07:00'}]}};
 // 30 Nov 2026 is a Monday
 assert.equal(modeAt(live,wib('2026-11-30T09:00')),'live');assert.equal(modeAt(live,wib('2026-11-30T16:59')),'live');
 assert.equal(modeAt(live,wib('2026-11-30T17:00')),'draft');assert.equal(modeAt(live,wib('2026-11-30T08:59')),'draft');
 assert.equal(modeAt(live,wib('2026-11-29T12:00')),'draft','Sunday has no window');
 // Friday 22:00 to Saturday 07:00
 assert.equal(modeAt(live,wib('2026-12-04T23:30')),'live','Friday night, its start day');assert.equal(modeAt(live,wib('2026-12-05T06:59')),'live','Saturday morning, still the Friday window');
 assert.equal(modeAt(live,wib('2026-12-05T07:00')),'draft');assert.equal(modeAt(live,wib('2026-12-05T23:00')),'draft','Saturday night has no window');
 assert.equal(modeAt(live,wib('2026-12-04T06:00')),'draft','Friday morning would be a Thursday night window');
 assert.equal(modeAt(live,Date.parse('2026-12-04T16:30:00Z')),'live','fixed UTC+7: 16:30 UTC is 23:30 WIB');
 for(const mode of ['test','draft'])assert.equal(modeAt({...live,mode},wib('2026-11-29T12:00')),mode,mode+' is never changed');
 for(const mode of ['test','draft'])assert.equal(modeAt({...live,mode},wib('2026-11-30T10:00')),mode,mode+' is never raised to Live');
 assert.equal(modeAt({mode:'live'},wib('2026-11-29T12:00')),'live','no hours: no schedule');assert.equal(modeAt({mode:'live',hours:{ai:[]}},wib('2026-11-29T12:00')),'live');
 assert.equal(modeAt({mode:'live',hours:{ai:[{days:[0],from:'9',to:'x'}]}},wib('2026-11-29T12:00')),'draft','a window edited wrong by hand never makes it the AI\'s')});

test('outside AI hours a Live line set to silent says nothing; default and other modes are never silent',()=>{
 const ai=[{days:[1],from:'09:00',to:'17:00'}],quiet={mode:'live',hours:{ai,outside:'silent'}};
 assert.equal(silentAt(quiet,wib('2026-11-30T08:59')),true,'Monday before its window');assert.equal(silentAt(quiet,wib('2026-11-30T09:00')),false,'inside: it answers');
 assert.equal(modeAt(quiet,wib('2026-11-30T08:59')),'draft','still held back like Draft everywhere else');
 assert.equal(silentAt({mode:'live',hours:{ai}},wib('2026-11-30T08:59')),false,'no outside setting: drafts, as before');
 for(const mode of ['test','draft'])assert.equal(silentAt({...quiet,mode},wib('2026-11-30T08:59')),false,mode+' is never silent');
 assert.equal(silentAt({mode:'live',hours:{ai:[],outside:'silent'}},wib('2026-11-30T08:59')),false,'no windows: answers all day')});
