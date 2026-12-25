// 24 Dec 2026 (Health i31bc018e): an agent that runs its code as its own Linux user saw the pictures people sent it and could not
// open them: the note in the message named the engine's own file. 2026-12-24-own-copies.patch (and its v0.23.6 copy) names the
// agent's own copy as well, copies a new picture before the next command, and keeps that copy read only and away from the
// original. The first tests run the patch's own code; the last one tries it with real Linux users (own-copies-users.sh).
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {execFileSync,spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
const N='2026-12-24-own-copies.patch',COPIES=[[N,'tools/environments/file_sync.py'],['v0.23.6/'+N,'terminal_backends/file_sync.py']];
const read=n=>readFileSync(new URL('../engine/patches/'+n,import.meta.url),'utf8').replace(/\r\n/g,'\n');
const PY=process.env.PYTHON||'python3',python=(()=>{try{execFileSync(PY,['--version'],{stdio:'pipe'});return true}catch{return false}})();
// one file's part of the patch, and the lines it adds without the leading +
const part=(patch,file)=>{const i=patch.indexOf('diff --git a/'+file+' ');assert.ok(i>=0,file+' is in the patch');const j=patch.indexOf('\ndiff --git ',i+1);return patch.slice(i,j<0?undefined:j)};
const added=(patch,file)=>part(patch,file).split('\n').filter(l=>l.startsWith('+')&&!l.startsWith('+++')).map(l=>l.slice(1)).join('\n');
const MODULE='agent/aq_own_copies.py',mode=p=>added(p,MODULE).match(/^COPY_MODE = 0o(\d{3})$/m)[1];

for(const [c,sync] of COPIES){
 test(c+': the note is added after the pictures are put back, and the copy step uses the new rules',()=>{const p=read(c);
  assert.match(part(p,'agent/turn_context.py'),/\n     replay_for_agent\(agent, api_messages\)\n\+    from agent\.aq_own_copies import name_own_copies[^\n]*\n\+    name_own_copies\(api_messages\)\n/);
  const s=part(p,sync);
  assert.match(s,/\n             not force\n\+            and mark == self\._aq_inputs_mark\n/,'a new picture does not wait for the interval');
  assert.equal(s.match(/\n\+ +self\._aq_inputs_mark = mark\n/g).length,2,'both ways a copy round can end well remember what it saw');
  assert.match(s,/\n\+ +if is_kept_input\(host_path\):\n\+ +os\.chmod\(staged_path, COPY_MODE\)\n/);
  assert.match(s,/\n\+        if is_kept_input\(host_path\):[^\n]*\n\+[^\n]*\n\+            return 0\n/,'an agent\'s copy never goes back over the original')});

 test(c+': nothing is opened to other users',()=>{const p=read(c),m=mode(p);assert.equal(m[2],'0','other users');assert.ok([...m].every(d=>!(d&2)),'read only: '+m);
  for(const f of [MODULE,sync,'agent/turn_context.py'])assert.doesNotMatch(added(p,f),/0o\d\d[1-7]|setfacl|a\+r|o\+r/,f)});

 test(c+': the agent is told the full path of its own copy, once, and only for its own pictures',{skip:!python&&'needs python3'},()=>{
  const out=JSON.parse(execFileSync(PY,['-I','-'],{encoding:'utf8',input:`
import sys, json, types
ENV = {'TERMINAL_ENV': 'ssh', 'TERMINAL_SSH_HOST': '127.0.0.1', 'TERMINAL_SSH_USER': 'ag-shop'}
ROOT, OWN = '/srv/engine/profiles/shop/cache/documents/native-inputs', '~/.hermes/cache/documents/native-inputs'
def mod(name, **kw):
    m = types.ModuleType(name); m.__dict__.update(kw); m.__path__ = []; sys.modules[name] = m
for pkg in ('gateway', 'tools', 'terminal_backends'): mod(pkg)
mod('gateway.session_ingress_media', native_inputs_root=lambda: ROOT, native_inputs_store=lambda: ROOT)
for pkg in ('tools', 'terminal_backends'):
    mod(pkg + '.credential_files', to_agent_visible_cache_path=lambda p: p if ENV['TERMINAL_ENV'] == 'local' else p.replace(ROOT, OWN))
    mod(pkg + '.terminal_scope', terminal_env=lambda k, d='': ENV.get(k, d))
mod('pwd', getpwnam=lambda n: {'ag-shop': types.SimpleNamespace(pw_dir='/srv/agents/shop')}[n])
ns = {'__name__': 'aq'}
exec(compile(${JSON.stringify(added(read(c),MODULE))}, 'aq_own_copies.py', 'exec'), ns)
H = '/' + 'a' * 64 + '/img_1.png'
def said(text, role='user', **env):
    saved = dict(ENV); ENV.update(env); rows = [{'role': role, 'content': [{'type': 'text', 'text': text}, {'type': 'image_url'}]}]
    ns['name_own_copies'](rows); ns['name_own_copies'](rows); ENV.clear(); ENV.update(saved)
    return rows[0]['content'][0]['text']
note = 'Crop it\\n\\n[Image attached at: ' + ROOT + H + ']'
print(json.dumps({'note': note, 'own': said(note), 'local': said(note, TERMINAL_ENV='local'), 'far': said(note, TERMINAL_SSH_HOST='build.example.com'),
 'nouser': said(note, TERMINAL_SSH_USER='gone'), 'other': said(note.replace('/shop/', '/other/')) == note.replace('/shop/', '/other/'), 'agent': said(note, role='assistant') == note,
 'kept': [ns['is_kept_input'](p) for p in (ROOT + H, '/x/document_cache/native-inputs/a/b.png', '/x/cache/documents/a.pdf', '/x/skills/native-inputs/SKILL.md')]}))
`}));
  const line=h=>out.note+`\n[Image attached, your own copy for terminal and code (read only, save changes as a new file): ${h}/.hermes/cache/documents/native-inputs/${'a'.repeat(64)}/img_1.png]`;
  assert.equal(out.own,line('/srv/agents/shop'));assert.equal(out.local,out.note,'an agent that runs as the engine\'s user opens the original');
  assert.equal(out.far,line('~'));assert.equal(out.nouser,line('~'));assert.equal(out.other,true);assert.equal(out.agent,true);
  assert.deepEqual(out.kept,[true,true,false,false])});}

test('both copies give the picture the same rights and the same note',()=>{const [a,b]=COPIES.map(([c])=>added(read(c),MODULE).replaceAll('terminal_backends.','tools.'));assert.equal(a,b)});

// makes Linux users, so only on a throwaway machine: GitHub's test runner (CI), never on the box or somebody's computer
const root=process.platform==='linux'&&process.env.CI&&(process.getuid()===0?[]:spawnSync('sudo',['-n','true']).status===0&&['sudo','-n']);
test('real Linux users: an agent opens its own picture, and no other user does',{skip:!root&&'needs a throwaway Linux machine with root (CI)'},()=>{
 const [cmd,...args]=[...root,'bash',fileURLToPath(new URL('./own-copies-users.sh',import.meta.url)),mode(read(N))],r=spawnSync(cmd,args,{encoding:'utf8'});
 assert.equal(r.status,0,r.stdout+r.stderr);assert.match(r.stdout,/^\d\d checks, 0 failed$/m)});
