// 12 Dec 2026: the usage record card's first-visit hold is its usual height (about 614 px), not 300 px, so the page does not jump
// 314 px when the record arrives in a fresh browser (the night's check: layout shift 0.31 on #/system/usage)
import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const s=readFileSync(new URL('../app/usage-ledger.js',import.meta.url),'utf8');
const m=/if\(!Keep\.hold\(kk,panel\)\)panel\.style\.minHeight='(\d+)px'/.exec(s);
assert.ok(m,'the card holds a first-visit height');assert.ok(+m[1]>=560&&+m[1]<=680,'held near its usual 614 px, got '+m[1]);
console.log('usage-ledger hold ok');
