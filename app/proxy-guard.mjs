// The app's guards on what the engine sends back through proxy() in server.mjs (moved out of server.mjs, 9 Dec 2026).
// A file from the engine's file routes (an agent may have written it) is shown inline only when it is a picture, sound, video or
// PDF; everything else (html, svg, js, xml...) is a download of plain bytes, sandboxed (audit B-M3, 12 Nov 2026).
export function safeFileHeaders(out){const ct=String(out['content-type']||'').split(';')[0].trim().toLowerCase();
 const inline=/^(image\/(png|jpeg|gif|webp|avif|bmp|x-icon)|audio\/[\w.+-]+|video\/[\w.+-]+|application\/pdf|application\/json)$/.test(ct);
 if(!inline){if(!/^text\/plain$/.test(ct))out['content-type']='application/octet-stream';const cd=String(out['content-disposition']||'');out['content-disposition']=/^attachment/i.test(cd)?cd:'attachment'+(/filename/i.test(cd)?';'+cd.split(';').slice(1).join(';'):'')}
 if(!inline)out['content-security-policy']="sandbox; default-src 'none'";out['x-content-type-options']='nosniff';return out}
// A plain read the engine never starts to answer (a stuck credential pool read, a lock) held the Models page and a browser
// connection for ever (fixer issue iec034e51, Dec 2026). After ms without a reply head the browser gets 504 and the engine
// request is dropped, so the page's own catch lets it finish loading. Only plain GETs get one: streams and live runs do not.
export function headTimeout(res,up,send,ms=30000){const wait=setTimeout(()=>{if(!res.headersSent)send(res,504,{error:'The aqeelOS engine did not answer in time',detail:'timeout'});up.destroy()},ms);wait.unref?.();
 const stop=()=>clearTimeout(wait);up.on('response',stop);up.on('close',stop);up.on('error',stop);return wait}
