// Audit triage row 11 (4 Dec 2026): the root script updated itself from the app's folder, which the owner's user (who deploys)
// can write, and root's list of allowed sums ($PIN) was used only when someone had made it by hand. The installer now makes it
// with the installed copy's sum, and a refused update tells the owner the exact command to approve it.
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const read=f=>readFileSync(new URL('./'+f,import.meta.url),'utf8');

test('the installer pins the root script it installed, in a root-owned list',()=>{
 const s=read('install.sh'),i=s.indexOf('\nagent_users(){'),fn=s.slice(i,s.indexOf('\n}\n',i));
 const inst=fn.indexOf('install -m 755 -o root -g root "$APP/scripts/agent-users.sh" /usr/local/sbin/aqeelos-agent-users'),pin=fn.indexOf('local pin=/etc/aqeelos/agent-users.sha256');
 assert.ok(inst>0&&pin>inst,'the list is made after the copy is installed');
 assert.ok(pin<fn.indexOf('systemctl')&&pin<fn.indexOf('setsid nohup'),'and before the watcher starts');
 assert.match(fn,/install -d -m 755 -o root -g root \/etc\/aqeelos/);assert.match(fn,/chown root:root "\$pin"; chmod 644 "\$pin"/);
 assert.match(fn,/sum=\$\(sha256sum < \/usr\/local\/sbin\/aqeelos-agent-users \| cut -d' ' -f1\); grep -qx -- "\$sum" "\$pin" \|\| echo "\$sum" >> "\$pin"/);
 assert.equal(read('agent-users.sh').match(/^PIN=\$\{AQ_PIN:-(\S+)\}$/m)?.[1],'/etc/aqeelos/agent-users.sha256','the same file the watcher reads')});

test('a refused update says how to approve it',()=>{
 const s=read('agent-users.sh'),i=s.indexOf('\nself_update(){'),fn=s.slice(i,s.indexOf('\n}\n',i));
 assert.match(fn,/how=" To let it run, read what changed in scripts\/agent-users\.sh, then as root: echo \$sum >> \$PIN"/);
 assert.match(fn,/Nothing else is affected\.\$how"/)});
