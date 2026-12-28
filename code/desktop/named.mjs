// The app under another name (28 Dec 2026: an install with its own name wanted its program to carry it, on a computer that already has
// the aqeelOS app of another install). build.config.json "name" makes it a program of its own: own app id, folder, settings, start
// menu entry, link (example-os://) and port for Code, so both run side by side. Without "name" nothing here is used.
import path from 'node:path';import {existsSync} from 'node:fs';
export const PORT=4331;   // Code's in a named app; the aqeelOS page allows this one besides 4321 (app/server.mjs), previews use the next one
export function named(cfg){if(!cfg.name)return null;const name=String(cfg.name).trim();
 if(!/^[A-Za-z0-9][A-Za-z0-9 ._-]{0,22}[A-Za-z0-9]$/.test(name)||/aqeelos/i.test(name))throw Error('build.config.json: name is 2 to 24 plain letters, digits and spaces, and not aqeelOS itself');
 const id=name.toLowerCase().replace(/[^a-z0-9]+/g,'-');if(!/^[a-z][a-z0-9-]+$/.test(id))throw Error('build.config.json: name starts with a letter');
 if(!cfg.appId)throw Error('build.config.json: an app with its own name needs its own appId, or it would replace the aqeelOS app');
 return {id,name,port:PORT}}
// electron-builder's settings for it: the ones in package.json with the name and icons changed
export function builderConfig(pkg,cfg,here){const n=named(cfg),b=structuredClone(pkg.build),icons=cfg.icons?path.resolve(here,cfg.icons):'',own=icons?['icon.ico','icon-512.png','icon-180.png'].filter(f=>existsSync(path.join(icons,f))):[];
 if(icons&&!own.length)throw Error('build.config.json: no icon.ico or icon-512.png in '+icons);
 Object.assign(b,{appId:cfg.appId,productName:n.name,extraMetadata:{name:n.id,productName:n.name,description:n.name+' on your computer'}});
 // in the file and not on the command line: a name with a space or an & would be cut there
 if(cfg.copyright)b.copyright=cfg.copyright;if(cfg.publisherName)b.win.signtoolOptions={...b.win.signtoolOptions,publisherName:cfg.publisherName};if(cfg.macIdentity)b.mac.identity=cfg.macIdentity;
 b.nsis.shortcutName=n.name;b.nsis.artifactName=n.id+'-setup-${version}.${ext}';b.mac.artifactName=n.id+'-${version}-${arch}.${ext}';b.dmg.title=n.name;
 for(const [k,v] of Object.entries(b.mac.extendInfo))b.mac.extendInfo[k]=v.replace(/aqeelOS/g,n.name);
 if(own.length){b.extraResources[0].filter=[...b.extraResources[0].filter,...own.map(f=>'!assets/'+f)];b.extraResources.push({from:icons,to:'code/assets',filter:own});
  if(own.includes('icon.ico'))b.win.icon=path.join(icons,'icon.ico');if(own.includes('icon-512.png'))b.mac.icon=path.join(icons,'icon-512.png')}
 return b}
