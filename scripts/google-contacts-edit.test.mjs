// Connect Google asks for contacts editing; shares to other agents stay read-only, and older read-only sign-ins still count as Contacts
import test from 'node:test';
import assert from 'node:assert/strict';
import {scopesFor,servicesOf} from '../app/google-connect.mjs';
import {SCOPES} from '../app/google-shares.mjs';
const G='https://www.googleapis.com/auth/';
test('connecting Google asks to read and edit contacts',()=>{const s=scopesFor(['contacts']);assert.ok(s.includes(G+'contacts'));assert.ok(s.includes(G+'contacts.readonly'))});
test('a read-only sign-in still shows Contacts',()=>assert.deepEqual(servicesOf([G+'contacts.readonly']),['contacts']));
test('no share level can edit contacts',()=>{for(const l of Object.values(SCOPES))assert.ok(!l.includes('contacts'))});
