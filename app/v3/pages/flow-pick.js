// A word's value belongs to the picker until the server accepts it. A failed draft keeps the
// form, the person's input and their selection in place. Use Chat's menu (sheet on a phone).
import { menu } from './chat-ui.js';
import { esc, alone } from '../fmt.js';
import { icon } from '../icons.js';
import { logo } from './flow-picture.js';

const states = { connected: 'Connected', connect: 'Not connected', signin: 'Signed out', waiting: 'Waits for the first call', access: 'No access', off: 'Switched off', none: 'Not available' };
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
const named = o => o && typeof o === 'object' && 'value' in o ? o : { value: o, label: o };
// A person reads [Name], the flow keeps {start.name}. What has no name here stays as it is written.
const shown = (text, values) => (values || []).reduce((s, v) => s.replaceAll('{' + v.ref + '}', '[' + v.label + ']'), String(text ?? ''));
const kept = (text, values) => (values || []).reduce((s, v) => s.replaceAll('[' + v.label + ']', '{' + v.ref + '}'), text);
const cellText = (c, values) => { const v = values.find(v => c === '{' + v.ref + '}'); return v ? v.label : shown(c, values) || 'Empty'; };
const timeInput = (t, i) => `<div class="fl-time"><input class="input" type="time" value="${esc(t)}" required aria-label="Time ${i + 1}"><button class="icbtn" type="button" data-remove aria-label="Remove time ${i + 1}">${icon('x')}</button></div>`;

export function pickWord(btn, A, pick, { commit, onClose }) {
  const { kind, title, value, note } = pick, opts = (pick.options || []).map(named);
  const many = kind === 'reads' || kind === 'people' || pick.multiple, numeric = kind === 'tokens' || kind === 'number';
  const min = pick.min ?? (kind === 'tokens' ? 500 : -Infinity), max = pick.max ?? (kind === 'tokens' ? 500000 : Infinity), step = pick.step || (kind === 'tokens' ? 500 : 1);
  const times = kind === 'time' && !opts.length, schedule = btn.dataset.key === 'at', find = opts.length && !(opts.length > 20 && pick.multiple) && (pick.find || opts.length > 7);
  const values = pick.values || [], row = kind === 'row', words = pick.words && !opts.length, days = opts.length > 20 && opts.every(o => String(o.label).length < 3 || o === opts.at(-1));
  const cells = row ? Array.from({ length: Math.max(value?.[0]?.length || 0, pick.columns?.length || 0, 1) }, (_, i) => value?.[0]?.[i] ?? '') : [];
  const plain = words ? [].concat(value).join(', ') : typeof value === 'string' ? shown(value, values) : value;
  const chosen = many && Array.isArray(value) ? [...value] : [], label = esc(title);
  const cell = (c, i) => { const own = !values.some(v => c === '{' + v.ref + '}') && c !== '', name = pick.columns?.[i] || 'Column ' + (i + 1);
    return `<div class="fl-cell"><button type="button" data-cell="${i}" aria-expanded="false"><small>${esc(name)}</small><span>${esc(cellText(c, values))}</span>${icon('down', 'fl-chev')}</button>
      <div class="fl-options" hidden>${[{ label: 'Empty', ref: '' }, ...values].map(v => `<button type="button" class="pop-item" data-put="${esc(v.ref)}" aria-pressed="${v.ref ? c === '{' + v.ref + '}' : c === ''}"><span>${esc(v.label)}</span>${v.example ? `<small>${esc(v.example)}</small>` : ''}${icon('check', 'fl-check')}</button>`).join('')}
      <input class="input" data-own aria-label="${esc('Own text for ' + name)}" placeholder="Or type your own text" value="${own ? esc(shown(c, values)) : ''}"></div></div>`; };
  const fields = row ? `<div class="fl-cells">${cells.map(cell).join('')}</div>` : opts.length ? `${find ? `<label class="search">${icon('search')}<input type="search" autofocus aria-label="Find an option" placeholder="Search"></label>` : ''}
    <div class="fl-options${days ? ' fl-days' : ''}">${opts.map((o, i) => {
      const on = many ? chosen.some(x => same(x, o.value)) : same(value, o.value);
      const lead = kind === 'app' ? logo(o.value, 24, o.label) : kind === 'agent' ? A.av(o.value, 24) : '';
      const sub = o.note || states[o.state] || '';
      return `<button type="button" class="pop-item" data-opt="${i}" aria-pressed="${on}"${o.disabled ? ' disabled' : ''}>${lead}<span>${esc(o.label ?? o.value)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}${icon('check', 'fl-check')}</button>`;
    }).join('')}<p class="cmd-empty" hidden>No matches</p></div>` :
    numeric ? `<div class="fl-stepper"><button class="btn" type="button" data-delta="-1" aria-label="${esc(step)} less">−</button><input type="number" class="num" aria-label="${label}" inputmode="${Number.isInteger(step) && min >= 0 ? 'numeric' : 'decimal'}" autofocus required value="${esc(value)}" step="any" ${Number.isFinite(min) ? `min="${min}"` : ''} ${Number.isFinite(max) ? `max="${max}"` : ''}><button class="btn" type="button" data-delta="1" aria-label="${esc(step)} more">+</button></div>` :
    times ? `<div class="fl-times">${[].concat(value?.at ?? value ?? '').map(timeInput).join('') || timeInput('', 0)}</div><button type="button" data-add class="btn btn-ghost">${icon('plus')}Add Time</button>` :
    many ? `<p class="fl-note">Choose from the values available at this step in chat</p>` :
    kind === 'text' ? `<textarea class="input" autofocus rows="5" aria-label="${label}" maxlength="${esc(pick.max || 4000)}" required>${esc(plain)}</textarea>` :
    `<input class="input" autofocus aria-label="${label}" value="${esc(plain)}" required>`;
  const insert = values.length && !row && !opts.length ? `<div class="fl-insert" role="group" aria-label="Add a value">${values.slice(0, 12).map((v, i) => `<button type="button" data-value="${i}" title="${esc(v.example || v.label)}">${icon('plus')}${esc(v.label)}</button>`).join('')}</div>` : '';
  const apply = opts.length ? many : !many;
  const html = `<form novalidate><div class="fl-pick-h"><h3>${label}</h3><button class="icbtn" type="button" data-close aria-label="Close">${icon('x')}</button></div>
    ${fields}${insert}${words ? '<p class="fl-note">Put a comma between words</p>' : ''}${note ? `<p class="fl-note">${esc(alone(note))}</p>` : ''}<p class="fl-error" role="alert"></p>
    ${apply ? '<button class="btn btn-dark fl-apply" type="submit">Use This</button>' : ''}</form>`;
  let cleanup;
  return menu(btn, html, (el, close) => {
    const form = el.querySelector('form'), error = form.querySelector('.fl-error'), input = form.querySelector('input,textarea');
    const items = [...form.querySelectorAll('[data-opt]')], search = form.querySelector('[type=search]');
    const clock = form.querySelector('.fl-times'), add = form.querySelector('[data-add]');
    if (add) add.hidden = !schedule;
    const vv = window.visualViewport;
    function size() {
      if (el.classList.contains('as-sheet') && vv) {
        el.style.bottom = Math.max(0, innerHeight - vv.offsetTop - vv.height) + 'px';
        el.style.maxHeight = Math.max(120, vv.height - 16) + 'px';
      }
    }
    size(); vv?.addEventListener('resize', size); vv?.addEventListener('scroll', size);
    cleanup = () => { vv?.removeEventListener('resize', size); vv?.removeEventListener('scroll', size); };
    const controls = () => [...form.querySelectorAll('button,input,textarea')].filter(b => !b.disabled && b.getClientRects().length);
    const options = () => items.filter(b => !b.hidden && !b.disabled);
    if (items.length && !search) (items.find(b => b.getAttribute('aria-pressed') === 'true') || options()[0])?.setAttribute('autofocus', '');
    search?.addEventListener('input', () => {
      for (const b of items) b.hidden = !b.textContent.toLowerCase().includes(search.value.toLowerCase().trim());
      form.querySelector('.cmd-empty').hidden = items.some(b => !b.hidden);
    });
    form.addEventListener('keydown', e => {
      const a = controls();
      if (e.key === 'Tab' && e.target === (e.shiftKey ? a[0] : a.at(-1))) { e.preventDefault(); (e.shiftKey ? a.at(-1) : a[0])?.focus(); }
      if (items.length && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
        e.preventDefault(); const list = options(), i = list.indexOf(e.target), d = e.key === 'ArrowUp' ? -1 : 1;
        list[i === -1 ? (d > 0 ? 0 : list.length - 1) : (i + d + list.length) % list.length]?.focus();
      }
      if (e.target === search && e.key === 'Enter' && !e.isComposing) { e.preventDefault(); options()[0]?.click(); }
      if (e.target.dataset.own != null && e.key === 'Enter' && !e.isComposing) { e.preventDefault(); openCell(e.target.closest('.fl-cell'), false); return; }
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
    });
    function update() {
      if (clock) {
        const rows = [...clock.children]; add.disabled = rows.length >= 24;
        rows.forEach((r, i) => { r.firstElementChild.setAttribute('aria-label', 'Time ' + (i + 1)); r.lastElementChild.hidden = !schedule || rows.length === 1; r.lastElementChild.setAttribute('aria-label', 'Remove time ' + (i + 1)); });
      }
      for (const b of form.querySelectorAll('[data-delta]')) b.disabled = +b.dataset.delta < 0 ? input.valueAsNumber <= min : input.valueAsNumber >= max;
    }
    update(); form.addEventListener('input', update);
    function openCell(box, on) {
      for (const c of form.querySelectorAll('.fl-cell')) { const yes = on && c === box; c.lastElementChild.hidden = !yes; c.firstElementChild.ariaExpanded = String(yes); }
      // the menu got longer after it found its place
      if (!el.classList.contains('as-sheet') && el.getBoundingClientRect().bottom > innerHeight - 8) Object.assign(el.style, { bottom: 'auto', top: Math.max(8, innerHeight - 8 - el.offsetHeight) + 'px' });
      (on ? box.querySelector('[aria-pressed=true]') || box.querySelector('[data-own]') : box.firstElementChild).focus();
    }
    function setCell(box, next) {
      cells[+box.firstElementChild.dataset.cell] = next; box.querySelector('button > span').textContent = cellText(next, values);
      for (const o of box.querySelectorAll('[data-put]')) o.ariaPressed = String(next === (o.dataset.put ? '{' + o.dataset.put + '}' : ''));
    }
    form.addEventListener('input', e => { if (e.target.dataset.own != null) setCell(e.target.closest('.fl-cell'), kept(e.target.value, values)); });
    async function put(next) {
      if (form.ariaBusy === 'true') return;
      error.textContent = '';
      if (same(next, value) && !pick.gap) { close(); return; }
      form.ariaBusy = 'true';
      try { await commit(next); if (el.isConnected) close(); }
      catch (err) { error.textContent = err.message; error.scrollIntoView({ block: 'nearest' }); }
      finally { form.ariaBusy = 'false'; }
    }
    form.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b || form.ariaBusy === 'true') return;
      if (b.hasAttribute('data-close')) return close();
      if (b.dataset.cell) return openCell(b.parentElement, b.ariaExpanded !== 'true');
      if (b.dataset.put != null) { const box = b.closest('.fl-cell'); box.querySelector('[data-own]').value = ''; setCell(box, b.dataset.put ? '{' + b.dataset.put + '}' : ''); return openCell(box, false); }
      if (b.dataset.value) { input.setRangeText('[' + values[+b.dataset.value].label + ']', input.selectionStart, input.selectionEnd, 'end'); input.focus(); return; }
      if (b.hasAttribute('data-opt')) {
        const v = opts[+b.dataset.opt].value;
        if (!many) return put(v);
        const i = chosen.findIndex(x => same(x, v));
        if (i < 0) chosen.push(v); else chosen.splice(i, 1);
        b.setAttribute('aria-pressed', String(i < 0));
      } else if (b.dataset.delta) {
        input.value = Math.max(min, Math.min(max, Number((Number(input.value) + step * +b.dataset.delta).toPrecision(12))));
      } else if (b === add) {
        clock.insertAdjacentHTML('beforeend', timeInput('', clock.children.length)); clock.lastElementChild.firstElementChild.focus();
      } else if (b.hasAttribute('data-remove')) { b.parentElement.remove(); clock.lastElementChild.firstElementChild.focus(); }
      update();
    });
    form.addEventListener('submit', e => {
      e.preventDefault(); if (!apply) return;
      if (many) {
        if (kind !== 'reads' && !chosen.length) { error.textContent = kind === 'people' ? 'Choose at least one person' : 'Choose at least one day'; return; }
        return put(pick.multiple ? opts.map(o => o.value).filter(v => chosen.some(x => same(x, v))) : chosen);
      }
      if (row) {
        const last = cells.findLastIndex(c => c !== '');
        if (last < 0) { error.textContent = 'Choose what goes in at least one column'; return; }
        return put([cells.slice(0, Math.max(last + 1, value?.[0]?.length || 0))]);
      }
      const invalid = form.querySelector(':invalid');
      if (invalid || (!clock && !input.value.trim())) {
        error.textContent = invalid?.validationMessage || 'Enter a value'; (invalid || input).focus(); return;
      }
      if (clock) {
        const values = [...clock.querySelectorAll('input')].map(x => x.value);
        return put(schedule ? [...new Set(values)].sort() : values.length === 1 ? values[0] : values);
      }
      if (words) {
        const list = input.value.split(',').map(x => x.trim()).filter(Boolean);
        if (!list.length) { error.textContent = 'Enter a value'; input.focus(); return; }
        return put(list.length === 1 && !Array.isArray(value) ? list[0] : list);
      }
      return put(numeric ? input.valueAsNumber : kept(input.value, values));
    });
  }, { width: 336, cls: 'fl-pick', label: title, onClose() { cleanup?.(); onClose(); } });
}
