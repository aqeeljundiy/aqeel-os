"""What a browser tab holds, asked of the page itself before a tab is closed or sent to another address.

One text for both sides, so the rules cannot drift apart: the app (app/tab-limit.mjs reads PROBE out of this file) before it
closes a tab, and in_browser.py before a run reuses its own tab. The answer is {keep, vis, url}: keep is '' when nothing
speaks against closing, or why the tab stays (form, signin, checkout, upload, media, call, active, unsure). It only reads:
no value, name or text of a field ever leaves the page. In doubt it says keep.
"""

PROBE = r"""(()=>{
const url=String(location.href).slice(0,3000),vis=document.visibilityState==='visible',say=keep=>({keep,vis,url});
try{
const host=location.hostname.toLowerCase(),paths=(location.pathname+'/'+location.hash.replace(/^#!?/,'')).toLowerCase();
const title=String(document.title||'').replace(/^\u{1F434}\s*/u,'').trim();
// a call or meeting: closing the tab hangs up
if(/^meet\.google\.com$/.test(host)&&/^\/[a-z]{3}-/.test(location.pathname)||/(^|\.)zoom\.us$/.test(host)&&/^\/(wc|j)\//.test(paths)||/^teams\.(live|microsoft)\.com$/.test(host)&&/meet/.test(paths))return say('call');
// every document this page may look into: itself, its open shadow roots, frames of the same site
const roots=[],hid=[];let left=300000;
const walk=root=>{if(roots.length>200||left<0||roots.includes(root))return;roots.push(root);
 for(const el of root.querySelectorAll('*')){if(--left<0)return;if(el.shadowRoot)walk(el.shadowRoot);
  if(el.localName==='iframe'||el.localName==='frame'){let d=null;try{d=el.contentDocument}catch{}if(d)walk(d);else hid.push(el)}}};
walk(document);if(left<0)return say('unsure');
const all=q=>roots.flatMap(r=>[...r.querySelectorAll(q)]);
const shown=el=>{const r=el.getBoundingClientRect();return r.width>1&&r.height>1&&el.getClientRects().length>0&&(el.ownerDocument.defaultView||window).getComputedStyle(el).visibility!=='hidden'};
const words=el=>[el.name,el.id,el.placeholder,el.title,el.getAttribute('aria-label'),el.getAttribute('autocomplete')].join(' ').toLowerCase();
const active=new Set();for(const r of roots){const a=r.activeElement;if(a)active.add(a)}
const user=el=>{try{return el.matches(':user-valid,:user-invalid')}catch{return false}};   // a person's or an agent's keys went into it
const react=el=>Object.keys(el).some(k=>k.startsWith('__react'));
// 1) signing in, a code, a check that somebody is a person, paying: by what the page asks for
const inputs=all('input,textarea,select');
for(const el of inputs){const t=(el.type||'').toLowerCase();if(t==='hidden'||!shown(el))continue;const w=words(el);
 if(t==='password'||/one-time-code|\botp\b|one.?time|verification.?code|kode.?(verifikasi|otp)|\b2fa\b/.test(w))return say('signin');
 if(/\bcc-(number|csc|exp|name)|card.?number|\bcvv\b|\bcvc\b|nomor.?kartu/.test(w))return say('checkout')}
if(inputs.filter(el=>el.maxLength===1&&/^(text|tel|number)$/.test(el.type)&&shown(el)).length>3)return say('signin');
for(const f of hid){if(!shown(f))continue;const s=String(f.src||'').toLowerCase(),b=f.getBoundingClientRect();
 if(/recaptcha\/(api2|enterprise)|hcaptcha\.com|challenges\.cloudflare\.com|arkoselabs|funcaptcha|geetest/.test(s)&&!/size=invisible/.test(s)&&b.width>60&&b.height>40&&!f.closest('.grecaptcha-badge'))return say('signin');
 if(/js\.stripe\.com|checkout\.|paypal\.com|midtrans|xendit|adyen|braintree|\/payments?\//.test(s)&&b.height>20)return say('checkout')}
if(all('canvas[aria-label*="scan" i],canvas[aria-label*="qr" i],img[alt*="qr code" i]').some(shown))return say('signin');
// ... and by its address or the start of its title
if(/^(accounts|login|signin|sign-in|auth|sso|idp|passport)\./.test(host)||/(^|\/)(log-?in|sign-?in|sign-?up|sign_in|sign_up|register|masuk|daftar|auth|oauth2?|authorize|sso|saml2?|verify|verification|verifikasi|2fa|mfa|otp|two[-_]factor\w*|two[-_]step\w*|challenge|checkpoint|captcha|password|reset-password|forgot-password|recover|recovery)(\.\w+)?(\/|$)/.test(paths)||
 /^(sign in|log ?in|sign up|masuk|verify|verification|two-factor|enter (the |your )?code|just a moment|attention required|security check|captcha)\b/i.test(title))return say('signin');
if(/^(checkout|pay|payments?)\./.test(host)||/(^|\/)(checkouts?|payments?|pay|pembayaran|billing)(\.\w+)?(\/|$)/.test(paths)||/^(checkout|payment|pembayaran)\b/i.test(title))return say('checkout');
// 2) sending something: a file was chosen, or a bar that moves and says so
if(inputs.some(el=>el.type==='file'&&el.files&&el.files.length))return say('upload');
for(const el of all('progress,[role=progressbar]')){if(!shown(el))continue;let p=el,s='';for(let i=0;i<4&&p;i++,p=p.parentElement)s=(p.textContent||'').slice(0,400)+' '+(p.getAttribute('aria-label')||'');
 if(/upload|unggah|sending|mengirim|importing|publishing/i.test(s))return say('upload')}
// 3) playing or recording. Silent videos a feed plays by itself are decoration, unless they have controls
for(const m of all('video,audio')){const live=m.srcObject&&m.srcObject.getTracks&&m.srcObject.getTracks().some(t=>t.readyState==='live');if(live)return say('media');
 if(!m.paused&&!m.ended&&m.readyState>1&&(!(m.muted||m.volume===0)||m.controls))return say('media')}
if(document.pictureInPictureElement||document.fullscreenElement||navigator.mediaSession&&navigator.mediaSession.playbackState==='playing')return say('media');
// 4) typed into. Google's own editors save each key, and their name box always holds something
if(!(host==='docs.google.com'&&/^\/(spreadsheets|document|presentation)\//.test(paths))){
 for(const el of inputs){const t=(el.type||el.localName).toLowerCase();
  if(/^(hidden|submit|button|image|reset|file|range|color)$/.test(t)||el.disabled||!shown(el))continue;const w=words(el);
  // a search or filter box is typed into on nearly every page and is not a form somebody would miss
  if(t==='search'||el.getAttribute('role')==='searchbox'||/\bsearch|\bquery\b|\bfilter|\bcari\b|telusuri/.test(w)||el.closest('[role=search]'))continue;
  if(t==='checkbox'||t==='radio'){if(el.checked!==el.defaultChecked&&(el.form||user(el)))return say('form');continue}
  if(el.localName==='select'){const o=[...el.options],d=o.findIndex(x=>x.defaultSelected);if(el.selectedIndex!==(d<0?(el.multiple?-1:0):d)&&(el.form||user(el)))return say('form');continue}
  const v=String(el.value||'').trim();if(!v||el.readOnly)continue;
  if(user(el)||active.has(el))return say('form');
  if(/^\d{1,3}$/.test(v)&&/qty|quantity|jumlah|kuantitas|\bpage\b/.test(w))continue;
  if(el.value!==el.defaultValue)return say('form');
  // React copies what is typed into the default, so here typed and filled-in-before look the same: in doubt, keep
  if(react(el)&&!/^\d{1,3}$/.test(v))return say('form')}
 for(const el of all('[contenteditable]')){if(el.getAttribute('contenteditable')==='false'||!shown(el))continue;
  if(String(el.innerText||el.textContent||'').replace(/[\u200b-\u200d\ufeff\s]/g,''))return say('form')}
 // a field inside a frame of another site cannot be read; when the cursor is in that frame, it may hold text
 if(hid.some(f=>active.has(f)&&shown(f)))return say('form')}
// 5) somebody pressed or typed here a moment ago
if(navigator.userActivation&&navigator.userActivation.isActive)return say('active');
return say('')}catch{return say('unsure')}})()"""
