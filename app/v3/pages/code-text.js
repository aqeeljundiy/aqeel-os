// Text of a project, for the Files and Changes tabs: colours for code, and what changed between two versions of a file,
// line by line (Myers). The diff is the same one the computer uses (code/diff.mjs), because "Undo This Change" sends the
// text of a change back and the computer checks that it still matches.
import { btn } from '../ui.js';
import { win, cancel, col, check } from './code-ui.js';
import { esc } from '../fmt.js';

// ---------- colours: keywords blue <u>, texts green <s>, comments grey <q>, as on the boards ----------
const RULES = {
  js: [['q', /\/\/[^\n]*|\/\*[\s\S]*?\*\//y], ['s', /`(?:\\[\s\S]|[^`\\])*`|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/y], ['u', /\b(?:const|let|var|function|return|if|else|for|while|do|switch|case|break|continue|new|class|extends|import|export|from|default|async|await|try|catch|finally|throw|typeof|instanceof|in|of|this|null|undefined|true|false|interface|type|enum|public|private|readonly)\b/y], ['', /[A-Za-z_$][\w$]*/y]],
  py: [['q', /#[^\n]*/y], ['s', /"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/y], ['u', /\b(?:def|class|return|if|elif|else|for|while|in|not|and|or|is|import|from|as|with|try|except|finally|raise|lambda|yield|pass|break|continue|global|None|True|False|async|await|self)\b/y], ['', /[A-Za-z_]\w*/y]],
  css: [['q', /\/\*[\s\S]*?\*\//y], ['s', /"[^"\n]*"|'[^'\n]*'|#[0-9a-fA-F]{3,8}\b/y], ['u', /@[\w-]+|[\w-]+(?=\s*:[^:{]*[;}])/y], ['', /[\w-]+/y]],
  html: [['q', /<!--[\s\S]*?-->/y], ['u', /<\/?[\w-]+|\/?>/y], ['s', /"[^"]*"|'[^'\n]*'(?=[\s/>])/y], ['', /[\w-]+/y]],
  json: [['u', /"(?:\\.|[^"\\])*"(?=\s*:)|\b(?:true|false|null)\b/y], ['s', /"(?:\\.|[^"\\])*"/y]],
  yml: [['q', /#[^\n]*/y], ['s', /"(?:\\.|[^"\\\n])*"|'[^'\n]*'/y], ['u', /^[ \t-]*[\w.-]+(?=\s*:)/my]],
  sh: [['q', /#[^\n]*/y], ['s', /"(?:\\.|[^"\\])*"|'[^']*'/y], ['u', /\b(?:if|then|else|elif|fi|for|in|do|done|while|case|esac|function|return|export|local|exit)\b/y], ['', /[\w-]+/y]],
  md: [['u', /^#{1,6} [^\n]*/my], ['s', /`[^`\n]+`/y], ['u', /\*\*[^*\n]+\*\*/y]],
};
const LANG = { js: 'js', mjs: 'js', cjs: 'js', jsx: 'js', ts: 'js', tsx: 'js', py: 'py', css: 'css', scss: 'css', less: 'css', html: 'html', htm: 'html', astro: 'html', vue: 'html', svelte: 'html', svg: 'html', xml: 'html', json: 'json', webmanifest: 'json', yml: 'yml', yaml: 'yml', toml: 'yml', env: 'yml', sh: 'sh', bash: 'sh', ps1: 'sh', dockerfile: 'sh', md: 'md' };
const langOf = name => LANG[String(name).split(/[./\\]/).pop().toLowerCase()] || '';
export function paint(text, name) {
  const rules = RULES[langOf(name)]; if (!rules || text.length > 200000) return esc(text);
  let out = '', i = 0, plain = '';
  while (i < text.length) {
    let hit = null; for (const [c, re] of rules) { re.lastIndex = i; const m = re.exec(text); if (m && m[0]) { hit = [c, m[0]]; break; } }
    if (!hit || !hit[0]) { const s = hit ? hit[1] : text[i]; plain += s; i += s.length; continue; }
    out += esc(plain) + `<${hit[0]}>${esc(hit[1])}</${hit[0]}>`; plain = ''; i += hit[1].length;
  }
  return out + esc(plain);
}

// ---------- what changed ----------
export function diffLines(before, after) {
  const a = String(before ?? '').split('\n'), b = String(after ?? '').split('\n');
  if (before == null) return b.map(text => ({ type: 'add', text })); if (after == null) return a.map(text => ({ type: 'del', text }));
  const n = a.length, m = b.length, max = n + m, v = new Map([[1, 0]]), trace = [];
  outer: for (let d = 0; d <= max; d++) {
    trace.push(new Map(v));
    for (let k = -d; k <= d; k += 2) {
      let x = (k === -d || (k !== d && (v.get(k - 1) ?? -1) < (v.get(k + 1) ?? -1))) ? (v.get(k + 1) ?? 0) : (v.get(k - 1) ?? 0) + 1, y = x - k;
      while (x < n && y < m && a[x] === b[y]) { x++; y++; } v.set(k, x); if (x >= n && y >= m) break outer;
    }
    if (d > 4000) return [...a.map(text => ({ type: 'del', text })), ...b.map(text => ({ type: 'add', text }))];
  }
  const out = []; let x = n, y = m;
  for (let d = trace.length - 1; d >= 0 && (x > 0 || y > 0); d--) {
    const vv = trace[d], k = x - y, prevK = (k === -d || (k !== d && (vv.get(k - 1) ?? -1) < (vv.get(k + 1) ?? -1))) ? k + 1 : k - 1, px = vv.get(prevK) ?? 0, py = px - prevK;
    while (x > px && y > py) { out.push({ type: 'same', text: a[x - 1] }); x--; y--; }
    if (d > 0) out.push(x === px ? { type: 'add', text: b[y - 1] } : { type: 'del', text: a[x - 1] }); x = px; y = py;
  }
  return out.reverse();
}
export const count = lines => [lines.filter(l => l.type === 'add').length, lines.filter(l => l.type === 'del').length];
// each run of added and removed lines gets a number, so one of them can be undone; the answer is how many there are
export function markBlocks(lines) { let b = -1, on = false; for (const l of lines) { if (l.type === 'same') { on = false; delete l.block; } else { if (!on) { b++; on = true; } l.block = b; } } return b + 1; }
export const blockText = (lines, i) => lines.filter(l => l.block === i).map(l => (l.type === 'add' ? '+' : '-') + l.text).join('\n');
// the changed lines with a few around them; the rest becomes {type: 'skip', count}
export function hunks(lines, context = 3) {
  let o = 1, n = 1; const rows = lines.map(l => ({ ...l, oldNo: l.type === 'add' ? null : o, no: l.type === 'del' ? o : n, side: l.type === 'del' ? 'old' : 'new', ...(l.type !== 'add' && o++, l.type !== 'del' && n++, {}) })), keep = rows.map(() => false), out = [];
  if (context === Infinity) return rows;
  rows.forEach((r, i) => { if (r.type !== 'same') for (let j = Math.max(0, i - context); j <= Math.min(rows.length - 1, i + context); j++) keep[j] = true; });
  let skipped = 0; rows.forEach((r, i) => { if (keep[i]) { if (skipped) { out.push({ type: 'skip', count: skipped }); skipped = 0; } out.push(r); } else skipped++; }); if (skipped && out.length) out.push({ type: 'skip', count: skipped });
  return out;
}

// Pair consecutive removals and additions without inventing coordinates for blank cells.
export function sideRows(rows) {
  const pairs = [];
  for (let i = 0; i < rows.length;) {
    const r = rows[i];
    if (r.type === 'skip') { pairs.push({ skip: r }); i++; continue; }
    if (r.type === 'same') { pairs.push({ old: { ...r, no: r.oldNo, side: 'old' }, new: r }); i++; continue; }
    const left = [], right = [];
    while (i < rows.length && ['del', 'add'].includes(rows[i].type)) {
      const item = rows[i++]; (item.type === 'del' ? left : right).push(item);
    }
    for (let j = 0; j < Math.max(left.length, right.length); j++) pairs.push({ old: left[j], new: right[j] });
  }
  return pairs;
}
export function linePoint(f, r, version, comment) {
  const old = r.side === 'old', path = old && f.from || f.path, revision = old ? f.oldRevision : f.revision;
  const label = `${path.split('/').pop()}, ${r.side} line ${r.no}`;
  return { path, side: r.side, line: r.no, version, revision, label, text: `${path} line ${r.no} · ${r.side} · “${r.text.trim().slice(0, 160)}” — ${comment}` };
}

// Older helpers can delete a picture without saving it. Probe with a read before offering a destructive action.
export async function checkedRevision(ctx, path) {
  const x = await ctx.api('/files?' + new URLSearchParams({ projectId: ctx.p.id, check: path }));
  if (x.safety !== 1 || x.revision === undefined) throw Error('Update Code on the project computer first. This version cannot verify the recovery copy.');
  return x.revision;
}

// Both places that go back (a chat and Versions) use the computer's exact list. A conflict always starts unchecked.
export function chooseRestore(A, plan, title, conversation, apply) {
  if (!plan?.token || !Array.isArray(plan.files)) return A.toast('Update Code on the project computer to review changes safely.', 'neg');
  const rows = plan.files;
  if (!conversation && !rows.length) return A.toast(plan.unlinked ? 'Use Versions to review these earlier changes.' : 'These files are already back.');
  const files = rows.map((f, i) => f.blocked ? `<p class="note">${esc(f.path)} · ${esc(f.reason)}. Kept as is.</p>`
    : check('f' + i, f.path, !f.conflict && f.selected !== false, f.conflict ? `Changed since then · ${f.action} anyway` : f.action)).join('');
  const note = plan.unlinked ? 'Some changes have no link to this chat. They stay as they are.' : rows.length ? 'Only checked files will change. Code saves a copy first.' : 'No files will change.';
  win({ title, text: note, body: col((conversation ? check('chat', 'Go back in this chat', true, 'Keep your draft and bring back the message and its files') : '') + files), acts: cancel + btn('Go Back', { kind: 'dark', attrs: 'data-go' }),
    wire(box, end, value) {
      for (const el of box.querySelectorAll('.cn-check .two > span')) { el.style.whiteSpace = 'normal'; el.style.overflowWrap = 'anywhere'; }
      box.querySelector('[data-go]').onclick = async e => {
        const paths = rows.filter((f, i) => !f.blocked && value('f' + i)).map(f => f.path), chat = !!value('chat');
        if (!chat && !paths.length) return A.toast('Choose the chat or a file to go back.', 'neg');
        const ok = await A.act(e.currentTarget, () => apply({ paths, token: plan.token, conversation: chat }));
        if (ok) end();
      };
    } });
}
