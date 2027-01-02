import test from 'node:test';
import assert from 'node:assert/strict';
import {titleOf} from './workspace-api.mjs';
import {lightChat,lightList} from './light.mjs';
import {cleanChat} from './team.mjs';
const sample='EXAMPLE'.repeat(5)+'X',key='ghp_'+sample;
test('credentials disappear before title truncation and throughout copies, never in the local original',()=>{
 const line='Rose '+key,chat={id:'one',title:line,goal:'password='+sample,messages:[{role:'user',text:line,steps:[{name:line}],compare:{variants:[{text:line}]},attachments:[{name:line}]}]};
 assert.equal(titleOf(line),'Rose [hidden]');
 assert.equal(titleOf('Rose '+('sk-'+'EXAMPLE'.repeat(12))),'Rose [hidden]');
 for(const c of [cleanChat(chat),lightList([{chats:[chat]}]),lightChat(chat,{copy:true})])assert.ok(!JSON.stringify(c).includes(sample));
 assert.equal(lightChat(chat).messages[0].text,line);assert.equal(chat.title,line);
});
