import test from 'node:test';
import assert from 'node:assert/strict';
import {redact} from './redact.mjs';
const sample='EXAMPLE'.repeat(5)+'1';
test('redaction removes credentials but preserves ordinary text and code',()=>{
 for(const x of ['sk-ant-','sk-proj-','ghp_','github_pat_','xoxb-','glpat-','aqc_','AIza','hf_','npm_','Bearer ','PASSWORD=','auth_token: ','"apiKey": "','secret=','clientSecret=','accessToken=']){
  const clean=redact('Rose '+x+sample);
  assert.doesNotMatch(clean,/EXAMPLE/);assert.equal(redact(clean),clean);assert.match(clean,/Rose/);
 }
 for(const x of ['password="two EXAMPLE words"','postgres://demo:EXAMPLE@example.com/x','https://example.com/?access_token=EXAMPLE&ok=yes','https://example.com/#token=EXAMPLE','-----BEGIN OPENSSH PRIVATE KEY-----\nEXAMPLE\n-----END OPENSSH PRIVATE KEY-----','-----BEGIN PRIVATE KEY-----\nEXAMPLE'])assert.doesNotMatch(redact(x),/EXAMPLE/);
 for(const x of ['Reset the password before Friday','The secret to good bread','A bearer of good news','commit '+ 'a'.repeat(40),'sha256: '+ 'b'.repeat(64),'12345678-1234-4123-8123-123456789012','if (token === other) return true','const password = process.env.PASSWORD','const secret = $VALUE','const token = next()','function check(token) { return !!token }','https://example.com/project?a=b#readme'])assert.equal(redact(x),x);
});
test('Git diagnostics keep the cause and discard every remote parameter',()=>{
 assert.equal(redact('failed https://test:EXAMPLE@example.com/repo?name=EXAMPLE#top\nline 2',{git:true}),'failed https://example.com/repo\nline 2');
});
test('reads preserve code, sentences, and private key line numbers',async()=>{
 const {mask}=await import('./redact.mjs');
 for(const text of ['Change your password: click this link','function check(token: string) {}','password: z.string()','const token = readCookie(req);','const secret = process.env.X','const token = testFixture;']){
  assert.equal(redact(text),text);assert.deepEqual(mask(text,{sure:true}),{text,hidden:false})}
 const text='-----BEGIN PRIVATE KEY-----\r\nEXAMPLE\r\n-----END PRIVATE KEY-----\nlast';
 assert.equal(mask(text,{sure:true}).text,'[hidden key]\r\n[hidden key]\r\n[hidden key]\nlast');
 const source='const password = "EXAMPLE012345";';
 assert.equal(redact(source,{sure:true}),source);assert.equal(mask(source,{review:true}).text,'const password = "[hidden]";');
 assert.equal(mask('password=EXAMPLE').hidden,true);assert.equal(mask('[hidden]').hidden,false)
});
test('authorization headers are hidden in both code and diagnostic text',()=>{
 for(const scheme of ['Basic','Bearer'])for(const sure of [true,false]){
  const header='Authorization: '+scheme+' ',fake=Buffer.from('example:fixture').toString('base64');
  assert.equal(redact(header+fake,{sure}),header+'[hidden]')}
});
test('source and logs preserve ordinary headers, environment names, public key types and example links',()=>{
 for(const sure of [true,false]){
  for(const text of ['Open Basic Information','Basic authentication','basic functionality','bearer certificates','Bearer YOUR_KEY','Bearer <key>','/^Bearer aqc_/.test(header)','npm_config_ignore_scripts','sk-ssh-ed25519'+'@openssh.com','sk-ecdsa-sha2-nistp256'+'@openssh.com','https://example.com/?code=200&key=up','https://localhost/?state=...&code=...','postgres://user:password@localhost/db','postgres://postgres:postgres@example.com/db']){
   assert.equal(redact(text,{sure}),text)}
  const token='EXAMPLE0123456789';
  for(const text of ['Basic '+Buffer.from('example:fixture').toString('base64'),'Bearer '+token,'https://example.com/?code='+token,'https://example.com/?key='+token,'postgres://user:password'+'@database.invalid/db'])assert.match(redact(text,{sure}),/hidden/)
 }
});
test('an explicit authorization value is sensitive even when short or entirely alphabetic',()=>{
 for(const options of [{sure:true},{review:true},{}]){
  for(const v of ['cloud123','lettersonly','abcdef','123456','abc-5+','=test?']){
   for(const p of ['Authorization: Bearer ','authorization: Token ','"Authorization": "Bearer ','Authorization: '])assert.equal(redact(p+v,options),p+'[hidden]')}
  for(const v of ['<my token>','$MY_TOKEN','${token}','{token}','YOUR_ACCESS_TOKEN','xxxxxx','abc12']){
   const line='Authorization: Bearer '+v;assert.equal(redact(line,options),line)}
  assert.equal(redact('a Bearer certificate',options),'a Bearer certificate')
 }
});
test('both shipped filters distinguish HTTP client expressions from literal headers',async()=>{
 const copies=[await import('./redact.mjs'),await import('../app/redact.mjs')];
 const clients=['type Headers = { Authorization: string };','const headers = { Authorization: requestToken };',
  'export const headers = { Authorization: getToken() };','const req = {\n Authorization: session.auth.token,\n};',
  'fetch(url, { headers: { Authorization: await getToken() } })','axios.get(url, {headers: {Authorization: token.current}})',
  'const headers = { Authorization: process.env.API_KEY }','const defaults = { "Authorization": auth?.value }',
  'interface Options {\n Authorization: string\n}','const options = { Authorization: `Bearer ${session.token}` }',
  'const headers = {Authorization: "Bearer " + secret}',"headers = {'Authorization': request_token}",
  'const init = {Authorization: (await auth()).accessToken}','const headers = {Authorization: makeAuth(user, pass)}',
  'const client = {Authorization: this.authHeader()}','Authorization: requestToken','Authorization: getToken()'];
 for(const {mask} of copies)for(const options of [{review:true},{sure:true}]){
  for(const code of clients)assert.equal(mask(code,{...options,file:'client.ts'}).text,code,code);
  for(const line of ['Authorization: exampleonly','Authorization: Bearer cloud123','Authorization: Basic YTpi','Authorization: Api-Key demovalue123','Authorization: Token token="localfixture"','{"Authorization":"literal"}']){
   const m=mask(line,{...options,file:'client.http'});assert.ok(m.hidden,line);assert.doesNotMatch(m.text,/exampleonly|cloud123|YTpi|demovalue123|localfixture|literal/)}
 }
});
test('secret test keys, data scalars and request blocks are hidden in both shipped copies',async()=>{
 for(const {mask} of [await import('./redact.mjs'),await import('../app/redact.mjs')])for(const options of [{review:true},{sure:true}]){
  const value='orchardorchard123';
  for(const prefix of ['sk_test_','rk_test_','sk_live_','rk_live_'])assert.ok(mask(prefix+value,options).hidden,prefix);
  for(const file of ['config.yaml','values.yml','dev.ini','setup.toml','site.properties','site.env','.env.local']){
   for(const key of ['password: ','client_secret = ','AUTH_TOKEN=']){
    const out=mask(key+value,{...options,file});assert.ok(out.hidden,file);assert.ok(!out.text.includes(value))}
   for(const plain of ['password: short','token: ${CONFIG_TOKEN12}','token=123456789012','secret=onlylettershere'])assert.equal(mask(plain,{...options,file}).text,plain)
  }
  for(const header of [value,'Bearer '+value,'Basic YTpi']){
   const request='request = """GET / HTTP/1.1\nAuthorization: '+header+'\n"""';
   assert.ok(mask(request,{...options,file:'script.py'}).hidden,header)}
  for(const code of ['const token = requestToken1234','Authorization: requestToken1234','let password = makePassword123()'])assert.ok(!mask(code,{...options,file:'client.ts'}).hidden)
 }
});
test('structured literals in data stay hidden in AI reads and Review, with lines intact',async()=>{
 for(const {mask} of [await import('./redact.mjs'),await import('../app/redact.mjs')])for(const options of [{sure:true},{review:true}]){
  const value='orchardorchard123';
  for(const [file,line] of [
   ['config.json','{"password":"'+value+'"}'],['compose.yml','DB_PASSWORD: ${DB_PASSWORD:-'+value+'}'],
   ['settings.ini','token="${TOKEN:-'+value+'}"'],['data.yml','password: !!str '+value],
   ['data.yaml','password: !tag "'+value+'"'],['values.yaml','password: |-\n    '+value+'\n'],
   ['values.yaml','token: >+ # folded\r\n\r\n  '+value+'\r\nnext: public'],
   ['values.yml','secret: !!str |\n  '+value+'\nshort: yes']]){
   const values=new Set(),out=mask(line,{...options,file,values});
   assert.ok(out.hidden,line);assert.ok(!out.text.includes(value),line);assert.ok(values.has(value),line);
   assert.equal(out.text.split('\n').length,line.split('\n').length)
  }
  for(const line of ['password: Enter your password','password: |\n  Enter your password','password: ${DB_PASSWORD}','token: ${NAME:-123456789012}','password: !!str short','password: ${NAME:-onlyletters}']){
   assert.equal(mask(line,{...options,file:'values.yaml'}).text,line)}
  for(const [file,line] of [['en.json','{"password":"Use at least 8 characters"}'],['en.ts','const password = "Use at least 8 characters"']])assert.ok(!mask(line,{...options,file}).hidden,line);
  const source='const token = process.env.SECRET123456';
  assert.equal(mask(source,{...options,file:'app.ts'}).text,source)
 }
});
