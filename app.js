(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);

  // ---- per-device storage (localStorage survives app restarts) ----
  const ls = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } },
  };

  // ---- language ----
  let lang = ls.get('kp-lang', 'mr');
  if (!I18N[lang]) lang = 'mr';
  const L = () => I18N[lang];
  const t = (key, vars) => {
    let s = L()[key];
    if (s === undefined) s = I18N.mr[key] ?? key;
    if (vars) for (const k in vars) s = s.split('{' + k + '}').join(vars[k]);
    return s;
  };
  const PN = (p) => L().planets[p];
  const PS = (p) => L().planetsShort[p];
  const SIGN = (i) => L().signs[i];
  const NAK = (i) => L().naks[i];
  const WD = (i) => L().weekdays[i];
  const esc = (s) => String(s).replace(/[<>&"]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[ch]));

  const dms = (deg) => {
    let s = Math.round(deg * 3600);
    const d = Math.floor(s / 3600); s -= d * 3600;
    const m = Math.floor(s / 60); s -= m * 60;
    return `${d}°${String(m).padStart(2, '0')}′${String(s).padStart(2, '0')}″`;
  };
  const fmtDate = (d) => d.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Kolkata' });
  // Event times as in the Panchang app: 12-hour clock with सकाळी / दुपारी /
  // रात्री (सुबह / दोपहर / रात in Hindi) and Devanagari digits; AM / PM in English
  const DAYPARTS = {
    mr: [[0, 'रात्री'], [3, 'पहाटे'], [6, 'सकाळी'], [12, 'दुपारी'], [16, 'सायंकाळी'], [20, 'रात्री']],
    hi: [[0, 'रात'], [3, 'तड़के'], [6, 'सुबह'], [12, 'दोपहर'], [16, 'शाम'], [20, 'रात']],
  };
  const num = (x) => (DAYPARTS[lang] ? String(x).replace(/[0-9]/g, (ch) => '०१२३४५६७८९'[ch]) : String(x));
  const atTz = (d, tz) => new Date(d.getTime() + tz * 3600000);
  const hm = (d, tz) => {
    const l = atTz(d, tz), h = l.getUTCHours(), hhmm = num(`${p2(h % 12 || 12)}:${p2(l.getUTCMinutes())}`);
    if (!DAYPARTS[lang]) return `${hhmm}\u00a0${h < 12 ? 'AM' : 'PM'}`;
    let word = DAYPARTS[lang][0][1];
    for (const [from, w] of DAYPARTS[lang]) if (h >= from) word = w;
    return `${word}\u00a0${hhmm}`; // no line break inside one time
  };
  const dmy = (d, tz) => { const l = atTz(d, tz); return num(`${p2(l.getUTCDate())}-${p2(l.getUTCMonth() + 1)}-${l.getUTCFullYear()}`); };
  const winText = (w, tz) => `${hm(w.start, tz)} – ${hm(w.end, tz)}`;
  const istTime = (d) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
  // civil weekday, plus the Vedic vaar when the time is before sunrise
  const vaarText = (c) => (c.vaar.weekday === c.weekday ? WD(c.weekday)
    : t('beforeSunrise', { civil: WD(c.weekday), vaar: WD(c.vaar.weekday) }));
  const hs = (arr) => (arr && arr.length ? arr.join(', ') : '—');
  const pl = (arr) => (arr && arr.length ? arr.map(PN).join(', ') : '—');
  const p2 = (x) => String(x).padStart(2, '0');

  const store = {
    get() { try { return JSON.parse(ls.get('kp-saved', '[]')); } catch (e) { return []; } },
    set(v) { ls.set('kp-saved', JSON.stringify(v)); },
  };

  // ---- date/time boxes: our own centred label over the native picker ----
  // Safari draws its date/time text in its own spot (off-centre). We show the
  // value in a label we control; the real input sits on top, invisible, so a
  // tap still opens the phone's native picker.
  const DT_ICON = {
    date: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3.5 10h17M8 3v4M16 3v4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    time: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 7.5V12l3 2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  };
  const valueDesc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  const showDT = (inp) => {
    const v = valueDesc.get.call(inp);
    if (!v) return '—';
    return inp.type === 'date' ? v.split('-').reverse().join('/') : v;
  };
  function enhanceDT(root) {
    (root || document).querySelectorAll('input[type=date]:not([data-dt]), input[type=time]:not([data-dt])').forEach((inp) => {
      inp.dataset.dt = '1';
      const box = document.createElement('span');
      box.className = 'dt';
      const lab = document.createElement('span');
      lab.className = 'dt-val';
      inp.parentNode.insertBefore(box, inp);
      box.appendChild(lab);
      box.insertAdjacentHTML('beforeend', DT_ICON[inp.type]);
      box.appendChild(inp);
      const upd = () => { lab.textContent = showDT(inp); };
      Object.defineProperty(inp, 'value', {
        configurable: true,
        get() { return valueDesc.get.call(this); },
        set(v) { valueDesc.set.call(this, v); upd(); },
      });
      inp.addEventListener('input', upd);
      inp.addEventListener('change', upd);
      // desktop browsers open the picker only from their own icon
      if (!isTouch) inp.addEventListener('click', () => { try { inp.showPicker(); } catch (e) { /* ignore */ } });
      upd();
    });
  }

  // ---- form setup ----
  const citySel = $('f-city');
  const cityCol = () => ({ mr: 0, hi: 1, en: 2 }[lang] ?? 2);
  function fillCities() {
    const keep = citySel.value;
    citySel.innerHTML = '';
    CITIES.forEach((c, i) => citySel.add(new Option(c[cityCol()], i)));
    citySel.add(new Option(t('otherPlace'), 'custom'));
    if (keep) citySel.value = keep;
  }
  function applyCity() {
    const v = citySel.value;
    if (v !== 'custom') { $('f-lat').value = CITIES[v][3]; $('f-lon').value = CITIES[v][4]; }
  }
  citySel.addEventListener('change', applyCity);
  ['f-lat', 'f-lon'].forEach((id) => $(id).addEventListener('input', () => { citySel.value = 'custom'; }));

  function setNow() {
    const n = new Date();
    const ist = new Date(n.getTime() + (5.5 * 60 + n.getTimezoneOffset()) * 60000);
    $('f-date').value = `${ist.getFullYear()}-${p2(ist.getMonth() + 1)}-${p2(ist.getDate())}`;
    $('f-time').value = `${p2(ist.getHours())}:${p2(ist.getMinutes())}:${p2(ist.getSeconds())}`;
    $('f-tz').value = 5.5;
  }
  $('btnNow').addEventListener('click', setNow);

  // ---- mode: birth chart / horary (prashna) ----
  let mode = 'birth';
  function modeLabels() {
    const h = mode === 'horary';
    document.querySelectorAll('.seg button[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
    $('formTitle').textContent = t(h ? 'horaryTitle' : 'birthTitle');
    $('horaryHelp').hidden = !h;
    $('lblNum').hidden = !h;
    $('subTableBox').hidden = !h;
    $('lblName').querySelector('span').textContent = t(h ? 'question' : 'name');
    $('f-name').placeholder = t(h ? 'questionPh' : 'namePh');
    $('lblDate').textContent = t(h ? 'judgDate' : 'birthDate');
    $('lblTime').textContent = t(h ? 'judgTime' : 'birthTime');
    $('saved').hidden = h;
    $('btnSubmit').textContent = t(h ? 'btnHorary' : 'btnChart');
  }
  // Each mode (birth / horary) keeps its own filled-in values; switching
  // back and forth restores them instead of clearing the form.
  const FORM_IDS = ['f-name', 'f-num', 'f-date', 'f-time', 'f-city', 'f-lat', 'f-lon', 'f-tz', 'f-node', 'f-ayan'];
  const formState = {};
  function saveFormState(m) {
    const st = {};
    FORM_IDS.forEach((id) => { st[id] = $(id).value; });
    st.outer = $('f-outer').checked;
    formState[m] = st;
  }
  function restoreFormState(m) {
    const st = formState[m];
    if (!st) return false;
    FORM_IDS.forEach((id) => { $(id).value = st[id]; });
    $('f-outer').checked = st.outer;
    return true;
  }
  function setMode(m) {
    if (m === mode) return;
    saveFormState(mode);
    const prev = formState[mode];
    mode = m;
    modeLabels();
    if (!restoreFormState(m)) {
      // first visit to this mode: keep place and options, start fresh otherwise
      $('f-name').value = '';
      if (m === 'horary') { setNow(); $('f-num').value = ''; }
      else if (prev) { /* birth after horary first time: keep place */ }
    }
    // show only this mode's own result (or nothing until it is computed)
    if (results[m]) compute(results[m].o, { noScroll: true });
    else { current = null; $('result').hidden = true; }
    if (m === 'horary' && !$('f-num').value) $('f-num').focus();
  }
  document.querySelectorAll('.seg button[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));

  function readForm() {
    const [y, m, d] = $('f-date').value.split('-').map(Number);
    const tm = $('f-time').value.split(':').map(Number);
    return {
      horary: mode === 'horary' ? Number($('f-num').value) : null,
      name: $('f-name').value.trim(),
      year: y, month: m, day: d, hour: tm[0], minute: tm[1], second: tm[2] || 0,
      tz: parseFloat($('f-tz').value), lat: parseFloat($('f-lat').value), lon: parseFloat($('f-lon').value),
      node: $('f-node').value, city: citySel.value,
      ayan: $('f-ayan').value, outer: $('f-outer').checked,
    };
  }
  function fillForm(o) {
    if (mode !== 'birth') setMode('birth');
    $('f-name').value = o.name || '';
    $('f-date').value = `${o.year}-${p2(o.month)}-${p2(o.day)}`;
    $('f-time').value = `${p2(o.hour)}:${p2(o.minute)}:${p2(o.second || 0)}`;
    $('f-tz').value = o.tz; $('f-node').value = o.node || 'mean';
    $('f-ayan').value = o.ayan || 'kp'; $('f-outer').checked = !!o.outer;
    citySel.value = o.city ?? 'custom'; $('f-lat').value = o.lat; $('f-lon').value = o.lon;
  }

  // ---- saved list ----
  function renderSaved() {
    const list = store.get();
    const box = $('saved');
    box.innerHTML = (list.length ? `<h3>${t('saved')}</h3><div class="chips"></div>` : '') + `
      <div class="btns small-btns">
        ${list.length ? `<button type="button" id="btnBackup">⬇ ${t('backupBtn')}</button>` : ''}
        <button type="button" id="btnRestore">⬆ ${t('restoreBtn')}</button>
        <input type="file" id="restoreFile" accept=".json,application/json" hidden>
      </div>
      <p class="mini" id="savedMsg">${list.length ? t('backupHelp') : ''}</p>`;
    if ($('btnBackup')) $('btnBackup').addEventListener('click', backupSaved);
    $('btnRestore').addEventListener('click', () => $('restoreFile').click());
    $('restoreFile').addEventListener('change', restoreSaved);
    const chips = box.querySelector('.chips');
    list.forEach((o, i) => {
      const b = document.createElement('button');
      b.className = 'chip';
      b.innerHTML = `${esc(o.name || t('noName'))} <span class="x" title="${t('remove')}">✕</span>`;
      b.addEventListener('click', (e) => {
        if (e.target.classList.contains('x')) { list.splice(i, 1); store.set(list); renderSaved(); return; }
        fillForm(o); compute(o);
      });
      chips.appendChild(b);
    });
  }

  // ---- share a file (native share sheet in the app, download in a browser) ----
  const b64utf8 = (str) => btoa(unescape(encodeURIComponent(str)));
  async function shareFile(name, base64, mime) {
    const cap = window.Capacitor;
    if (cap && cap.isNativePlatform && cap.isNativePlatform() && cap.Plugins && cap.Plugins.Filesystem && cap.Plugins.Share) {
      const w = await cap.Plugins.Filesystem.writeFile({ path: name, data: base64, directory: 'CACHE' });
      try { await cap.Plugins.Share.share({ title: name, files: [w.uri] }); } catch (e) {
        if (!/cancel/i.test(String(e && e.message))) throw e;
      }
      return;
    }
    // browsers / iPhone: the system share sheet when it can take files
    const bin = atob(base64), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const file = new File([bytes], name, { type: mime });
    if (navigator.canShare && navigator.share && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); return; } catch (e) {
        if (e && e.name === 'AbortError') return;          // user closed the sheet
        if (e && e.name === 'NotAllowedError') {            // tap expired while preparing
          const err = new Error('tap'); err.needTap = file; throw err;
        }
        throw e;
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  // Safari allows sharing only right after a tap: offer a second tap
  function offerTapToShare(el, file) {
    el.innerHTML = `<button type="button" class="primary tapshare">↗ ${t('tapToShare')}</button>`;
    el.querySelector('button').addEventListener('click', async () => {
      try { await navigator.share({ files: [file], title: file.name }); el.textContent = ''; } catch (e) {
        if (!e || e.name !== 'AbortError') el.textContent = t('shareFail', { e: (e && e.message) || e });
      }
    });
  }
  const stamp = () => { const d = new Date(); return `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}`; };

  async function backupSaved() {
    const list = store.get();
    const data = JSON.stringify({ app: 'kp-jyotish', format: 1, exported: new Date().toISOString(), saved: list }, null, 1);
    try {
      await shareFile(`kp-kundli-backup-${stamp()}.json`, b64utf8(data), 'application/json');
      $('savedMsg').textContent = t('backupDone', { n: list.length });
    } catch (e) {
      if (e && e.needTap) offerTapToShare($('savedMsg'), e.needTap);
      else $('savedMsg').textContent = t('shareFail', { e: e.message || e });
    }
  }
  function restoreSaved(ev) {
    const f = ev.target.files && ev.target.files[0];
    if (!f) return;
    const rd = new FileReader();
    rd.onload = () => {
      let obj;
      try { obj = JSON.parse(rd.result); } catch (e) { obj = null; }
      const ok = obj && obj.app === 'kp-jyotish' && Array.isArray(obj.saved)
        && obj.saved.every((x) => x && typeof x.year === 'number' && typeof x.lat === 'number' && typeof x.lon === 'number');
      if (!ok) { $('savedMsg').textContent = t('restoreBad'); return; }
      const cur = store.get();
      const names = new Set(cur.map((x) => x.name));
      const add = obj.saved.filter((x) => x.name && !names.has(x.name));
      store.set(cur.concat(add).slice(0, 100));
      renderSaved();
      $('savedMsg').textContent = t('restoreDone', { n: add.length });
    };
    rd.readAsText(f);
  }
  function save(o) {
    if (!o.name) return;
    const list = store.get().filter((x) => x.name !== o.name);
    list.unshift(o); store.set(list.slice(0, 100)); renderSaved();
  }

  // ---- 249 sub table (horary) ----
  function renderSubTable() {
    const rows = KP.horarySegments().map((g) => `<tr class="click" data-n="${g.no}"><td><b>${g.no}</b></td><td>${SIGN(g.sign)}</td>
      <td>${dms(g.start - g.sign * 30)} – ${dms(g.end - g.sign * 30)}</td><td>${PS(g.starLord)}</td><td class="sl">${PS(g.subLord)}</td></tr>`).join('');
    $('subTable').innerHTML = `<table><thead><tr><th>${t('hNo')}</th><th>${t('hSign')}</th><th>${t('hFromTo')}</th><th>${t('hStarLord')}</th><th>${t('hSub')}</th></tr></thead><tbody>${rows}</tbody></table>`;
  }
  $('subTable').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-n]');
    if (!tr) return;
    $('f-num').value = tr.dataset.n;
    $('subTableBox').open = false;
    $('f-num').scrollIntoView({ behavior: 'smooth', block: 'center' });
  });

  // ---- tabs ----
  document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('on', x === b));
    document.querySelectorAll('.tab').forEach((tb) => { tb.hidden = tb.id !== 'tab-' + b.dataset.tab; });
  }));

  // ---- render ----
  let current = null;
  const results = { birth: null, horary: null }; // last result of each mode
  // birth-only tabs: hidden for a prashna chart
  const BIRTH_ONLY_TABS = ['transit', 'rectify'];
  function showTabsFor(horary) {
    let active = document.querySelector('.tabs button.on');
    document.querySelectorAll('.tabs button').forEach((b) => { b.hidden = horary && BIRTH_ONLY_TABS.includes(b.dataset.tab); });
    if (!active || active.hidden) active = document.querySelector('.tabs button[data-tab=chart]');
    document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('on', x === active));
    document.querySelectorAll('.tab').forEach((tb) => { tb.hidden = tb.id !== 'tab-' + active.dataset.tab; });
  }
  function compute(o, opts) {
    const c = KP.chart(o);
    current = { o, c };
    results[c.horary ? 'horary' : 'birth'] = { o };
    const Mo = c.planets.Mo, Lg = c.cusps[1];
    const when = `${p2(o.day)}/${p2(o.month)}/${o.year}, ${p2(o.hour)}:${p2(o.minute)} — ${vaarText(c)}`;
    if (c.horary) {
      const g = c.horary;
      const rp = KP.rulingPlanets(Object.assign({}, o, { horary: null }));
      const rpList = Array.from(new Set([rp.lagna.sign, rp.lagna.star, rp.lagna.sub,
        rp.moon.sign, rp.moon.star, rp.moon.sub, rp.dayLord]));
      $('summary').innerHTML = `
        <h2>${t('horaryHead', { n: g.no })}</h2>
        ${o.name ? `<p class="q">“${esc(o.name)}”</p>` : ''}
        <p>${when}</p>
        <div class="chips">
          <span class="chip">${t('lagna')}: ${SIGN(Lg.sign)} ${dms(Lg.signDeg)}</span>
          <span class="chip">${t('signLord')}: ${PN(g.signLord)}</span>
          <span class="chip">${t('starLord')}: ${PN(g.starLord)}</span>
          <span class="chip">${t('sub')}: <b>${PN(g.subLord)}</b></span>
        </div>
        <p class="help">${t('horaryRange', { n: g.no, sign: SIGN(g.sign), a: dms(g.start - g.sign * 30), b: dms(g.end - g.sign * 30) })}</p>
        <h3>${t('rpAtJudg')}</h3>
        <div class="chips">${rpList.map((p) => `<span class="chip">${PN(p)}</span>`).join('')}</div>
        ${panchangHtml(c)}`;
    } else {
      $('summary').innerHTML = `
        <h2>${esc(o.name || t('chartDefault'))}</h2>
        <p>${when}</p>
        <div class="chips">
          <span class="chip">${t('lagna')}: ${SIGN(Lg.sign)} ${dms(Lg.signDeg)}</span>
          <span class="chip">${t('moonSign')}: ${SIGN(Mo.sign)}</span>
          <span class="chip">${t('nakshatra')}: ${NAK(Mo.nak)} (${Mo.pada})</span>
          <span class="chip">${t('ayanamsa')}: ${dms(c.ayanamsa)}</span>
        </div>
        ${panchangHtml(c)}`;
    }
    $('shareBar').innerHTML = `<button type="button" class="primary" id="btnShare">↗ ${t('pdfBtn')}</button>
      <p class="mini" id="shareMsg"></p>`;
    $('btnShare').addEventListener('click', () => sharePdf(o, c));
    schedulePdf(o, c);
    renderChart(c); renderGrah(c); renderBhav(c); renderKarak(c); renderDasha(c); renderRuling(o);
    renderEvents(c, o);
    if (!c.horary) { renderTransit(c); renderRectify(o, c); }
    else { $('tab-transit').innerHTML = ''; $('tab-rectify').innerHTML = ''; }
    showTabsFor(!!c.horary);
    $('result').hidden = false;
    if (!(opts && opts.noScroll)) $('summary').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // ---- Kundli chart (SVG) ----
  const retroMark = () => `(${L().retro})`;
  const plLabel = (c, p) => {
    const x = c.planets[p];
    const r = x.retro && p !== 'Ra' && p !== 'Ke';
    return { t: `${PS(p)}${r ? retroMark() : ''} ${Math.floor(x.signDeg)}°`, r };
  };
  const lagLabel = (c) => `${L().lagnaMark} ${Math.floor(c.cusps[1].signDeg)}°${p2(Math.floor((c.cusps[1].signDeg % 1) * 60))}′`;

  function stack(cx, cy, items) {
    const lh = 15, y0 = cy - ((items.length - 1) * lh) / 2;
    return items.map((it, i) =>
      `<text x="${cx}" y="${(y0 + i * lh).toFixed(1)}" class="${it.cls}" text-anchor="middle" dominant-baseline="middle">${it.t}</text>`).join('');
  }

  function northSVG(c) {
    // North Indian (Maharashtrian) diamond; houses fixed, sign numbers move.
    // Planets are placed by their KP (Placidus) house.
    const centre = { 1: [200, 92], 2: [100, 38], 3: [36, 100], 4: [100, 200], 5: [36, 300], 6: [100, 362],
      7: [200, 308], 8: [300, 362], 9: [364, 300], 10: [300, 200], 11: [364, 100], 12: [300, 38] };
    const signPos = { 1: [200, 178], 2: [100, 84], 3: [84, 100], 4: [178, 200], 5: [84, 300], 6: [100, 316],
      7: [200, 222], 8: [300, 316], 9: [316, 300], 10: [222, 200], 11: [316, 100], 12: [300, 84] };
    let s = `<svg class="kundli" viewBox="-4 -4 408 408" role="img" aria-label="${t('northAria')}">`;
    s += '<polygon class="lag" points="100,100 200,0 300,100 200,200"/>';
    s += '<rect class="frame" x="0" y="0" width="400" height="400"/>';
    s += '<line class="line" x1="0" y1="0" x2="400" y2="400"/><line class="line" x1="400" y1="0" x2="0" y2="400"/>';
    s += '<polygon class="line" points="200,0 400,200 200,400 0,200"/>';
    for (let h = 1; h <= 12; h++) {
      const [sx, sy] = signPos[h];
      s += `<text x="${sx}" y="${sy}" class="sn" text-anchor="middle" dominant-baseline="middle">${c.cusps[h].sign + 1}</text>`;
      const items = [];
      if (h === 1) items.push({ t: lagLabel(c), cls: 'lg' });
      c.bodies.filter((p) => c.planets[p].house === h).forEach((p) => {
        const l = plLabel(c, p); items.push({ t: l.t, cls: 'pl' + (l.r ? ' r' : '') });
      });
      s += stack(centre[h][0], centre[h][1], items);
    }
    return s + '</svg>';
  }

  function southSVG(c) {
    // South Indian: signs fixed (Pisces top-left), planets placed by sign.
    const cell = 100;
    const pos = [[1, 0], [2, 0], [3, 0], [3, 1], [3, 2], [3, 3], [2, 3], [1, 3], [0, 3], [0, 2], [0, 1], [0, 0]]; // Aries..Pisces
    const lagSign = c.cusps[1].sign;
    let s = `<svg class="kundli" viewBox="-4 -4 408 408" role="img" aria-label="${t('southAria')}">`;
    const [lx, ly] = pos[lagSign];
    s += `<rect class="lag" x="${lx * cell}" y="${ly * cell}" width="${cell}" height="${cell}"/>`;
    for (let i = 0; i < 12; i++) {
      const [gx, gy] = pos[i];
      s += `<rect class="line" x="${gx * cell}" y="${gy * cell}" width="${cell}" height="${cell}"/>`;
      s += `<text x="${gx * cell + 6}" y="${gy * cell + 14}" class="sn">${SIGN(i)}</text>`;
      const items = [];
      if (i === lagSign) items.push({ t: lagLabel(c), cls: 'lg' });
      c.bodies.filter((p) => c.planets[p].sign === i).forEach((p) => {
        const l = plLabel(c, p); items.push({ t: l.t, cls: 'pl' + (l.r ? ' r' : '') });
      });
      s += stack(gx * cell + 50, gy * cell + 58, items);
    }
    s += '<rect class="frame" x="0" y="0" width="400" height="400"/>';
    s += '<rect class="line" x="100" y="100" width="200" height="200"/>';
    const title = c.horary ? t('horaryNo', { n: c.horary.no }) : t('rashiChart');
    s += `<text x="200" y="200" class="ctr" text-anchor="middle" dominant-baseline="middle">${title}</text>`;
    return s + '</svg>';
  }

  // ---- chart as a PNG image ----
  const IMG = { kumkum: '#b3122a', ink: '#2a1614', muted: '#76605b', tint: '#fde6e4', retro: '#1f5fbf', line: '#efdcd6' };
  const FONT = '"KP Sans", "Noto Sans Devanagari", "Kohinoor Devanagari", system-ui, sans-serif';
  function chartSvgForImage(c) {
    const style = ls.get('kp-chart-style', 'north');
    let svg = style === 'north' ? northSVG(c) : southSVG(c);
    const css = `<style>text{font-family:${FONT}}.frame{fill:none;stroke:${IMG.kumkum};stroke-width:2}.line{stroke:${IMG.kumkum};stroke-width:1.2;fill:none}
      .lag{fill:${IMG.tint}}.sn{fill:${IMG.muted};font-size:13px;font-weight:600}.pl{fill:${IMG.ink};font-size:12.5px;font-weight:600}
      .pl.r{fill:${IMG.retro}}.lg{fill:${IMG.kumkum};font-size:12.5px;font-weight:700}.ctr{fill:${IMG.muted};font-size:13px}</style>`;
    svg = svg.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="864" height="864" ').replace(/(<svg[^>]*>)/, `$1${css}`);
    return svg;
  }
  function loadImg(src) {
    return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('image')); im.src = src; });
  }
  async function shareChart(o, c, msgEl) {
    const msg = msgEl || $('shareMsg');
    msg.textContent = t('sharing');
    try {
      if (document.fonts && document.fonts.load) {
        await Promise.all(['400 28px "KP Sans"', '700 28px "KP Sans"'].map((f) => document.fonts.load(f, 'कA')));
      }
      const W = 1080, rowsN = c.bodies.length;
      const H = 300 + 864 + 70 + rowsN * 46 + 110;
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      const g = cv.getContext('2d');
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
      g.fillStyle = IMG.kumkum; g.fillRect(0, 0, W, 120);
      g.fillStyle = '#ffffff'; g.font = `700 46px ${FONT}`; g.textBaseline = 'middle';
      g.fillText(t('appTitle'), 48, 62);
      const Lg = c.cusps[1], Mo = c.planets.Mo;
      g.fillStyle = IMG.ink; g.font = `700 42px ${FONT}`;
      g.fillText(c.horary ? t('horaryHead', { n: c.horary.no }) : (o.name || t('chartDefault')), 48, 172);
      g.font = `400 30px ${FONT}`; g.fillStyle = IMG.muted;
      const cityName = o.city !== 'custom' && CITIES[o.city] ? CITIES[o.city][cityCol()] : `${o.lat.toFixed(2)}, ${o.lon.toFixed(2)}`;
      g.fillText(`${p2(o.day)}/${p2(o.month)}/${o.year}  ${p2(o.hour)}:${p2(o.minute)}  ·  ${t('imgPlace')}: ${cityName}`, 48, 220);
      g.fillStyle = IMG.ink;
      g.fillText(`${t('lagna')}: ${SIGN(Lg.sign)} ${dms(Lg.signDeg)}   ${t('moonSign')}: ${SIGN(Mo.sign)}   ${NAK(Mo.nak)}-${Mo.pada}`, 48, 264);
      const svgUrl = URL.createObjectURL(new Blob([chartSvgForImage(c)], { type: 'image/svg+xml' }));
      const im = await loadImg(svgUrl);
      g.drawImage(im, (W - 864) / 2, 300, 864, 864);
      URL.revokeObjectURL(svgUrl);
      let y = 300 + 864 + 50;
      g.font = `600 26px ${FONT}`; g.fillStyle = IMG.muted;
      const cols = [48, 250, 430, 640, 800, 930];
      [t('hPlanet'), t('hSign'), t('hDeg'), t('hNak'), t('hStarLord'), t('hSub')].forEach((h, i) => g.fillText(h, cols[i], y));
      y += 14;
      for (const p of c.bodies) {
        const x = c.planets[p];
        y += 46;
        g.strokeStyle = IMG.line; g.beginPath(); g.moveTo(48, y - 24); g.lineTo(W - 48, y - 24); g.stroke();
        g.font = `600 28px ${FONT}`; g.fillStyle = x.retro && p !== 'Ra' && p !== 'Ke' ? IMG.retro : IMG.ink;
        g.fillText(PN(p) + (x.retro && p !== 'Ra' && p !== 'Ke' ? ' ' + retroMark() : ''), cols[0], y);
        g.font = `400 28px ${FONT}`; g.fillStyle = IMG.ink;
        g.fillText(SIGN(x.sign), cols[1], y); g.fillText(dms(x.signDeg), cols[2], y);
        g.font = `400 23px ${FONT}`; g.fillText(NAK(x.nak), cols[3], y, 150);
        g.font = `400 28px ${FONT}`; g.fillText(PS(x.starLord), cols[4], y);
        g.font = `700 28px ${FONT}`; g.fillStyle = IMG.kumkum; g.fillText(PS(x.subLord), cols[5], y);
      }
      g.font = `400 24px ${FONT}`; g.fillStyle = IMG.muted;
      g.fillText(t('imgFooter'), 48, H - 50);
      const b64 = cv.toDataURL('image/png').split(',')[1];
      const nm = (c.horary ? `prashna-${c.horary.no}` : (o.name || 'kundli')).replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '-');
      await shareFile(`${nm}-${stamp()}.png`, b64, 'image/png');
      msg.textContent = '';
    } catch (e) {
      if (e && e.needTap) offerTapToShare(msg, e.needTap);
      else msg.textContent = t('shareFail', { e: e.message || e });
    }
  }

  function renderChart(c) {
    const style = ls.get('kp-chart-style', 'north');
    const box = $('tab-chart');
    box.innerHTML = `
      <div class="seg small">
        <button type="button" data-style="north" class="${style === 'north' ? 'on' : ''}">${t('north')}</button>
        <button type="button" data-style="south" class="${style === 'south' ? 'on' : ''}">${t('south')}</button>
      </div>
      ${style === 'north' ? northSVG(c) : southSVG(c)}
      <p class="help" style="margin-top:10px">${t(style === 'north' ? 'northHelp' : 'southHelp')} ${t('chartKey')}</p>`;
    box.querySelectorAll('[data-style]').forEach((b) => b.addEventListener('click', () => {
      ls.set('kp-chart-style', b.dataset.style); renderChart(c);
      if (current) schedulePdf(current.o, c);   // the PDF shows the chosen chart style
    }));
  }

  function lordCells(x) {
    return `<td>${PS(x.signLord)}</td><td>${PS(x.starLord)}</td><td class="sl">${PS(x.subLord)}</td><td>${PS(x.subSubLord)}</td>`;
  }
  const lordHead = () => `<th>${t('hSignLord')}</th><th>${t('hStarLord')}</th><th>${t('hSub')}</th><th>${t('hSubSub')}</th>`;

  function renderGrah(c) {
    const rows = c.bodies.map((p) => {
      const x = c.planets[p];
      const r = x.retro && p !== 'Ra' && p !== 'Ke' ? ` <span class="retro">${retroMark()}</span>` : '';
      return `<tr><td><b>${PN(p)}</b>${r}</td><td>${SIGN(x.sign)}<span class="sub2 deg">${dms(x.signDeg)}</span></td>
        <td>${NAK(x.nak)}-${x.pada}</td>${lordCells(x)}<td>${x.house}</td></tr>`;
    }).join('') + (() => {
      const f = c.fortuna;
      return `<tr><td><b>⊕ ${t('fortuna')}</b></td><td>${SIGN(f.sign)}<span class="sub2 deg">${dms(f.signDeg)}</span></td>
        <td>${NAK(f.nak)}-${f.pada}</td>${lordCells(f)}<td>${f.house}</td></tr>`;
    })();
    const aspRows = c.aspects.map((a) => {
      const cls = a.type === 60 || a.type === 120 ? 'asp-good' : a.type === 90 || a.type === 180 ? 'asp-bad' : '';
      return `<tr><td><b>${PN(a.a)}</b> – <b>${PN(a.b)}</b></td><td class="${cls}">${L().aspectNames[a.type]}</td><td>${a.orb.toFixed(1)}°</td></tr>`;
    }).join('');
    $('tab-grah').innerHTML = `<h2>${t('grahTitle')}</h2>
      <p class="help">${t('grahHelp')}</p>
      <div class="scroll"><table class="dense"><thead><tr><th>${t('hPlanet')}</th><th>${t('hSign')} / ${t('hDeg')}</th><th>${t('hNak')}</th>${lordHead()}<th>${t('hHouse')}</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
      <h3>${t('aspectsTitle')}</h3>
      <p class="help">${t('aspectsHelp')}</p>
      ${aspRows ? `<div class="scroll"><table><tbody>${aspRows}</tbody></table></div>` : `<p class="help">${t('noAspects')}</p>`}`;
  }

  function renderBhav(c) {
    let rows = '';
    for (let h = 1; h <= 12; h++) {
      const x = c.cusps[h];
      rows += `<tr><td><b>${h}</b></td><td>${SIGN(x.sign)}<span class="sub2 deg">${dms(x.signDeg)}</span></td><td>${NAK(x.nak)}</td>${lordCells(x)}</tr>`;
    }
    $('tab-bhav').innerHTML = `<h2>${t('bhavTitle')}</h2>
      <p class="help">${t('bhavHelp')}</p>
      <div class="scroll"><table class="dense"><thead><tr><th>${t('hHouse')}</th><th>${t('hSign')} / ${t('hDeg')}</th><th>${t('hNak')}</th>${lordHead()}</tr></thead>
      <tbody>${rows}</tbody></table></div>`;
  }

  function renderKarak(c) {
    let hrows = '';
    for (let h = 1; h <= 12; h++) {
      const x = c.houses[h];
      hrows += `<tr><td><b>${h}</b></td><td>${pl(x.L1)}</td><td>${pl(x.L2)}</td><td>${pl(x.L3)}</td><td>${pl(x.L4)}</td></tr>`;
    }
    const prows = c.bodies.map((p) => {
      const s = c.sig[p];
      let extra = '';
      if (s.E) {
        const parts = [t('nodeAgent', { p: PN(s.agentOf) })];
        if (s.conj.length) parts.push(`${t('nodeConj')}: ${pl(s.conj)}`);
        if (s.aspectedBy.length) parts.push(`${t('nodeAsp')}: ${pl(s.aspectedBy)}`);
        extra = `<br><span class="mini">${parts.join(' · ')} → ${t('nodeHouses')}: <b>${hs(s.E)}</b></span>`;
      }
      const st = c.strength[p];
      const mark = st ? [st.selfStar ? t('selfStar') : '', st.emptyStar ? t('emptyStar') : ''].filter(Boolean).join(', ') : '';
      return `<tr><td><b>${PN(p)}</b>${mark ? ' <span class="star">★</span>' : ''}</td><td>${hs(s.A)}</td><td>${hs(s.B)}</td><td>${hs(s.C)}</td><td>${hs(s.D)}${extra}</td><td class="mini">${mark || '—'}</td></tr>`;
    }).join('');
    const lv = [1, 2, 3, 4].map((n) => `<th>${t('level', { n })}</th>`).join('');
    $('tab-karak').innerHTML = `<h2>${t('karakTitle')}</h2>
      <p class="help">${t('karakHelp')}</p>
      <div class="scroll"><table class="wrap"><thead><tr><th>${t('hHouse')}</th>${lv}</tr></thead>
      <tbody>${hrows}</tbody></table></div>
      <h3>${t('planetSigTitle')}</h3>
      <p class="help">${t('planetSigHelp')}</p>
      <div class="scroll"><table class="wrap"><thead><tr><th>${t('hPlanet')}</th><th>A</th><th>B</th><th>C</th><th>D</th><th>${t('strength')}</th></tr></thead>
      <tbody>${prows}</tbody></table></div>
      <p class="help" style="margin-top:8px">★ ${t('strengthHelp')}</p>
      <h3>${t('subTitle')}</h3>
      <p class="help">${t('subHelp')}</p>
      <div class="scroll"><table class="wrap"><thead><tr><th>${t('hPlanet')}</th><th>${t('viaStarL')}</th><th>${t('viaSubL')}</th></tr></thead>
      <tbody>${KP.PLANETS.map((p) => {
        const x = c.planets[p];
        return `<tr><td><b>${PN(p)}</b></td><td>${PS(x.starLord)}: ${hs(KP.housesSignified(c, x.starLord))}</td><td class="sl">${PS(x.subLord)}: ${hs(KP.housesSignified(c, x.subLord))}</td></tr>`;
      }).join('')}</tbody></table></div>`;
  }

  function renderDasha(c) {
    const now = new Date();
    const dsh = c.dasha;
    const y = Math.floor(dsh.balanceYears), mo = Math.floor((dsh.balanceYears - y) * 12),
      dd = Math.round(((dsh.balanceYears - y) * 12 - mo) * 30.4375);
    const isNow = (x) => x.start <= now && now < x.end;
    const md = dsh.periods.map((m) => {
      const ad = m.antar.map((a) => {
        const pr = a.praty.map((p) => `<tr class="${isNow(p) ? 'now' : ''}"><td>&nbsp;&nbsp;↳ ${PN(p.lord)}</td><td>${fmtDate(p.start)}</td><td>${fmtDate(p.end)}</td></tr>`).join('');
        return `<tr class="${isNow(a) ? 'now' : ''}"><td><b>${PN(m.lord)}-${PN(a.lord)}</b></td><td>${fmtDate(a.start)}</td><td>${fmtDate(a.end)}</td></tr>${isNow(a) ? pr : ''}`;
      }).join('');
      return `<details class="md ${isNow(m) ? 'now' : ''}" ${isNow(m) ? 'open' : ''}>
        <summary><span>${t('mahadasha', { p: PN(m.lord) })}</span><span>${fmtDate(m.start)} → ${fmtDate(m.end)}</span></summary>
        <div class="scroll"><table><thead><tr><th>${t('antardasha')}</th><th>${t('start')}</th><th>${t('end')}</th></tr></thead><tbody>${ad}</tbody></table></div>
      </details>`;
    }).join('');
    // today's sookshma (parts of current pratyantar) and prana (parts of current sookshma)
    let fine = '';
    const curMd = dsh.periods.find(isNow), curAd = curMd && curMd.antar.find(isNow), curPd = curAd && curAd.praty.find(isNow);
    if (curPd) {
      const sk = KP.subPeriods(curPd), curSk = sk.find(isNow);
      const pr = curSk ? KP.subPeriods(curSk) : [];
      const fmtDT = (d) => `${fmtDate(d).slice(0, 5)} ${istTime(d)}`;
      const tbl = (list) => `<div class="scroll"><table><tbody>${list.map((x) => `<tr class="${isNow(x) ? 'now' : ''}"><td><b>${PN(x.lord)}</b></td><td>${fmtDT(x.start)}</td><td>${fmtDT(x.end)}</td></tr>`).join('')}</tbody></table></div>`;
      fine = `<div class="box"><h3>${t('sookshmaTitle')}</h3>
        <p class="help">${t('currentPd', { md: PN(curMd.lord), ad: PN(curAd.lord), pd: PN(curPd.lord) })}. ${t('sookshmaHelp')}</p>
        <h3>${t('sookshma')}</h3>${tbl(sk)}
        ${pr.length ? `<h3>${t('prana')} (${PN(curSk.lord)})</h3>${tbl(pr)}` : ''}</div>`;
    }
    $('tab-dasha').innerHTML = `<h2>${t('dashaTitle')}</h2>
      <p class="help">${t('dashaHelp', { p: PN(dsh.balanceLord), y, m: mo, d: dd })}</p>${fine}${md}`;
  }

  function renderRuling(birth) {
    const box = $('tab-ruling');
    box.innerHTML = `<h2>${t('rulingTitle')}</h2>
      <p class="help">${t('rulingHelp')}</p>
      <button id="btnRP" class="primary">${t('btnRP')}</button><div id="rpOut"></div>`;
    $('btnRP').addEventListener('click', () => {
      const n = new Date();
      const ist = new Date(n.getTime() + (5.5 * 60 + n.getTimezoneOffset()) * 60000);
      const rp = KP.rulingPlanets({
        year: ist.getFullYear(), month: ist.getMonth() + 1, day: ist.getDate(),
        hour: ist.getHours(), minute: ist.getMinutes(), second: ist.getSeconds(),
        tz: 5.5, lat: birth.lat, lon: birth.lon, node: birth.node, ayan: birth.ayan,
      });
      const uniq = Array.from(new Set([rp.lagna.sign, rp.lagna.star, rp.lagna.sub, rp.moon.sign, rp.moon.star, rp.moon.sub, rp.dayLord]));
      const row = (k, p) => `<tr><td>${k}</td><td><b>${PN(p)}</b></td></tr>`;
      $('rpOut').innerHTML = `<p class="help" style="margin-top:10px">${t('time')}: ${ist.toLocaleTimeString('en-GB')}</p>
        <div class="scroll"><table><tbody>
        ${row(t('rpLagnaSign'), rp.lagna.sign)}${row(t('rpLagnaStar'), rp.lagna.star)}${row(t('rpLagnaSub'), rp.lagna.sub)}
        ${row(t('rpMoonSign'), rp.moon.sign)}${row(t('rpMoonStar'), rp.moon.star)}${row(t('rpMoonSub'), rp.moon.sub)}
        ${row(t('rpDay') + (rp.sunrise ? ` <small class="nw">(${t('sunrise')} ${istTime(rp.sunrise)})</small>` : ''), rp.dayLord)}
        </tbody></table></div>
        <div class="chips">${uniq.map((p) => `<span class="chip">${PN(p)}</span>`).join('')}</div>`;
    });
  }

  // ---- panchang (summary) ----
  function panchangHtml(c) {
    const pc = c.panchang;
    const tName = L().tithis[pc.tithi === 30 ? 15 : pc.tithi === 15 ? 14 : (pc.tithi - 1) % 15];
    const f = c.fortuna;
    return `<dl class="panch">
      <dt>${t('tithi')}</dt><dd>${L().paksha[pc.paksha]} ${t('pakshaWord')} ${tName}</dd>
      <dt>${t('yoga')}</dt><dd>${L().yogas[pc.yoga]}</dd>
      <dt>${t('karana')}</dt><dd>${L().karanas[pc.karana]}</dd>
      <dt>${t('fortuna')}</dt><dd>${SIGN(f.sign)} ${dms(f.signDeg)} (${t('hHouse')} ${f.house})</dd>
    </dl>`;
  }

  // ---- events: promise + timing ----
  let matter = ls.get('kp-matter', 'marriage');
  let lastPeriods = [];
  const hchips = (list, m) => list.map((h) => `<span class="hchip ${m.fav.includes(h) ? 'fav' : m.neg.includes(h) ? 'neg' : ''}">${h}</span>`).join('');
  function renderEvents(c, o) {
    const box = $('tab-events');
    const keys = Object.keys(KP.MATTERS);
    if (!KP.MATTERS[matter]) matter = 'marriage';
    const rows = keys.map((k) => {
      const m = KP.MATTERS[k], pr = KP.promise(c, m);
      return `<tr class="click ${k === matter ? 'sel' : ''}" data-m="${k}"><td class="nw"><b>${L().matters[k]}</b>
        <span class="sub2">${t('hCusp')} ${m.cusp} · ${t('hCsl')} ${PN(pr.csl)}</span></td>
        <td class="nw r"><span class="badge v-${pr.verdict}">${L().verdicts[pr.verdict]}</span></td></tr>`;
    }).join('');
    const m = KP.MATTERS[matter], pr = KP.promise(c, m);
    const YEARS = 15, N = 10;
    lastPeriods = [];
    let timingHtml;
    if (!c.dasha) timingHtml = '';
    else if (pr.verdict === 'no') timingHtml = `<p class="help">${t('noPromise')}</p>`;
    else {
      const tm = KP.timing(c, m, new Date(), YEARS, N);
      lastPeriods = tm.periods;
      timingHtml = `<p class="help">${t('timingHelp', { n: N })}</p>
        <p><b>${t('eventSigs')}:</b> ${tm.sigs.length ? pl(tm.sigs) : '—'}</p>
        ${tm.periods.length ? `<div class="scroll"><table><thead><tr><th>${t('period')}</th><th>${t('start')}</th><th>${t('end')}</th></tr></thead><tbody>
          ${tm.periods.map((p, i) => `<tr class="click ${i === 0 ? 'sel' : ''}" data-pi="${i}"><td><b>${PS(p.md)}-${PS(p.ad)}-${PS(p.pd)}</b></td><td>${fmtDate(p.start)}</td><td>${fmtDate(p.end)}</td></tr>`).join('')}
        </tbody></table></div><p class="mini">${t('totalPeriods', { n: tm.total })}</p>
        <h3>${t('daysTitle')}</h3><p class="help">${t('daysHelp')}</p><div id="daysOut"></div>` : `<p class="help">${t('noTiming')}</p>`}`;
    }
    // each planet for this matter: star lord (what) and sub lord (whether)
    const pa = KP.PLANETS.map((p) => KP.planetForMatter(c, p, m));
    const paHtml = `<h3>${t('matterPlanets')}</h3><p class="mini">${t('favHouses')} / ${t('negHouses')}</p>
      <div class="scroll"><table class="wrap pa"><thead><tr><th>${t('hPlanet')} / ${t('hResult')}</th><th>${t('viaStarL')}</th><th>${t('viaSubL')}</th></tr></thead><tbody>
      ${pa.map((a) => `<tr><td><b>${PN(a.p)}</b><br><span class="badge r-${a.result}">${L().results[a.result]}</span></td><td>${PS(a.starLord)}: ${hchips(a.fStar.concat(a.nStar).sort((x, y) => x - y), m) || '—'}</td><td>${PS(a.subLord)}: ${hchips(a.fSub.concat(a.nSub).sort((x, y) => x - y), m) || '—'}</td></tr>`).join('')}
      </tbody></table></div>`;
    // horary: confirm with the ruling planets at judgment time
    let horHtml = '';
    if (c.horary && o) {
      const rp = KP.rulingPlanets(Object.assign({}, o, { horary: null }));
      const hc = KP.horaryCheck(c, m, rp);
      const ans = pr.verdict === 'no' ? 'no' : hc.common.length ? 'yes' : 'maybe';
      horHtml = `<div class="box"><h3>${t('horaryCheckTitle')}</h3><p class="help">${t('horaryCheckHelp')}</p>
        <p class="mini">${t('rpAtJudg')}: ${pl(hc.rp)}</p>
        <p class="mini">${t('eventSigs')}: ${pl(hc.sigs)}</p>
        <p><b>${t('commonPlanets')}:</b> ${pl(hc.common)}</p>
        <p><b>${t('answer')}:</b> <span class="badge v-${ans === 'yes' ? 'yes' : ans === 'no' ? 'no' : 'weak'}">${L().answers[ans]}</span></p></div>`;
      if (ans !== 'no') {
        const tz = c.opts.tz, lt = KP.lagnaTimes(c, hc.common.length ? hc.common : hc.sigs, c.date, 48, 8);
        horHtml += `<div class="box"><h3>${t('timeTitle')}</h3><p class="help">${t('timeHelp')}</p>
          <p class="mini">${t('fruitful')}: ${pl(lt.set)}</p>
          ${lt.best ? `<p><b>${t('bestTime')}:</b> <span class="badge v-yes">${dmy(lt.best.start, tz)} ${WD(new Date(lt.best.start.getTime() + tz * 3600000).getUTCDay())}, ${winText(lt.best, tz)}</span></p>
          <div class="scroll"><table><thead><tr><th>${t('hTime')}</th><th>${t('hLagnaLords')}</th><th></th></tr></thead><tbody>
          ${lt.windows.map((w) => `<tr${w === lt.best ? ' class="sel"' : ''}><td><b>${dmy(w.start, tz)}</b><br>${winText(w, tz)}</td><td>${PS(w.sign)}-${PS(w.star)}-${PS(w.sub)}</td><td><span class="badge v-${w.score === 3 ? 'yes' : 'weak'}">${w.score}/3</span></td></tr>`).join('')}
          </tbody></table></div>` : `<p class="help">${t('noTimes')}</p>`}
          <p class="mini">${t('timeLong')}</p></div>`;
      }
    }
    box.innerHTML = `<h2>${t('eventsTitle')}</h2>
      <p class="help">${t('eventsHelp')}</p>
      <div class="scroll"><table class="fit"><thead><tr><th>${t('hMatter')}</th><th class="r">${t('hVerdict')}</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
      <div class="box">
        <h3>${L().matters[matter]} — <span class="badge v-${pr.verdict}">${L().verdicts[pr.verdict]}</span></h3>
        <p>${t('cslLine', { h: m.cusp, csl: PN(pr.csl), star: PN(pr.star) })}</p>
        <p class="mini">${t('favHouses')}: ${hchips(m.fav, m)} &nbsp; ${t('negHouses')}: ${hchips(m.neg, m)}</p>
        <p><b>${t('viaStar', { star: PN(pr.star) })}:</b><br>${hchips(pr.viaStar, m) || '—'}</p>
        <p class="mini">${t('cslOwn', { csl: PN(pr.csl) })}: ${hchips(pr.own, m) || '—'}</p>
        ${horHtml}
        ${paHtml}
        ${c.dasha ? `<h3>${t('timingTitle', { y: YEARS })}</h3>${timingHtml}` : ''}
      </div>`;
    const showDays = (i) => {
      const per = lastPeriods[i];
      if (!per || !$('daysOut')) return;
      box.querySelectorAll('tr[data-pi]').forEach((tr) => tr.classList.toggle('sel', Number(tr.dataset.pi) === i));
      const days = KP.eventDays(c, per, 400, 8);
      const tz = c.opts.tz;
      const dayTime = (d) => { // best lagna window on that local day for the period's lords
        const loc = new Date(d.date.getTime() + tz * 3600000);
        const mid = new Date(Date.UTC(loc.getUTCFullYear(), loc.getUTCMonth(), loc.getUTCDate()) - tz * 3600000);
        const lt = KP.lagnaTimes(c, [per.md, per.ad, per.pd], mid, 24, 50, true);
        return lt.best ? `${hm(lt.best.start, tz)}<span class="sub2">– ${hm(lt.best.end, tz)}</span>` : '—';
      };
      $('daysOut').innerHTML = `<p class="mini">${t('daysFor', { p: `${PN(per.md)}-${PN(per.ad)}-${PN(per.pd)}` })}</p>` + (days.length
        ? `<div class="scroll"><table><tbody>${days.map((d) => `<tr><td><b>${fmtDate(d.date)}</b><span class="sub2">${WD(new Date(d.date.getTime() + c.opts.tz * 3600000).getUTCDay())}</span></td>
            <td><b>${dayTime(d)}</b></td><td><span class="badge v-${d.score >= 4 ? 'yes' : 'weak'}">${t('scoreOf', { n: d.score })}</span><span class="sub2">☉ ${PS(d.sun.starLord)} · ☽ ${PS(d.moon.starLord)}/${PS(d.moon.subLord)}</span></td></tr>`).join('')}</tbody></table></div>`
        : `<p class="help">${t('noDays')}</p>`);
    };
    box.querySelectorAll('tr[data-pi]').forEach((tr) => tr.addEventListener('click', () => showDays(Number(tr.dataset.pi))));
    if (lastPeriods.length && pr.verdict !== 'no') showDays(0);
    box.querySelectorAll('tr[data-m]').forEach((tr) => tr.addEventListener('click', () => {
      matter = tr.dataset.m; ls.set('kp-matter', matter); renderEvents(c, o);
      box.querySelector('.box').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }));
  }

  // ---- transit ----
  function nowParts() {
    const n = new Date();
    const ist = new Date(n.getTime() + (5.5 * 60 + n.getTimezoneOffset()) * 60000);
    return { ist, o: { year: ist.getFullYear(), month: ist.getMonth() + 1, day: ist.getDate(),
      hour: ist.getHours(), minute: ist.getMinutes(), second: ist.getSeconds(), tz: 5.5 } };
  }
  function renderTransit(c, when) {
    const box = $('tab-transit');
    const now = when || new Date();
    const tc = KP.chartAtDate({ tz: c.opts.tz, lat: c.opts.lat, lon: c.opts.lon, node: c.opts.node, ayan: c.opts.ayan, outer: c.opts.outer }, now, { light: true });
    const loc = new Date(now.getTime() + c.opts.tz * 3600000);
    const dVal = loc.toISOString().slice(0, 10), tVal = loc.toISOString().slice(11, 16);
    const isNow = (x) => x.start <= now && now < x.end;
    const lordsNow = new Set();
    if (c.dasha) {
      const md = c.dasha.periods.find(isNow), ad = md && md.antar.find(isNow), pd = ad && ad.praty.find(isNow);
      [md, ad, pd].forEach((x) => x && lordsNow.add(x.lord));
    }
    const rows = tc.bodies.map((p) => {
      const x = tc.planets[p];
      const r = x.retro && p !== 'Ra' && p !== 'Ke' ? ` <span class="retro">${retroMark()}</span>` : '';
      return `<tr class="${lordsNow.has(p) ? 'now' : ''}"><td><b>${PN(p)}</b>${r}</td><td>${SIGN(x.sign)}</td><td>${dms(x.signDeg)}</td>
        <td>${PS(x.starLord)}</td><td class="sl">${PS(x.subLord)}</td><td><b>${c.houseOf(x.lon)}</b></td></tr>`;
    }).join('');
    box.innerHTML = `<h2>${t('transitTitle')}</h2>
      <p class="help">${t('transitHelp')}</p>
      <div class="row">
        <label><span>${t('transitDate')}</span><input type="date" id="trDate" value="${dVal}"></label>
        <label><span>${t('transitTime')}</span><input type="time" id="trTime" value="${tVal}"></label>
      </div>
      <div class="btns"><button type="button" class="primary" id="btnTrShow">${t('btnShow')}</button><button type="button" id="btnTrNow">${t('btnNowShort')}</button></div>
      <p class="mini">${t('asOf', { t: `${fmtDate(now)} ${loc.toISOString().slice(11, 19)}` })}</p>
      <div class="scroll"><table class="dense"><thead><tr><th>${t('hPlanet')}</th><th>${t('hSign')} / ${t('hDeg')}</th><th>${t('hStarLord')}</th><th>${t('hSub')}</th><th>${t('natalHouse')}</th></tr></thead>
      <tbody>${rows}</tbody></table></div>`;
    enhanceDT(box);
    $('btnTrNow').addEventListener('click', () => renderTransit(c));
    $('btnTrShow').addEventListener('click', () => {
      const [y, mo, d] = $('trDate').value.split('-').map(Number);
      const [hh, mm] = ($('trTime').value || '12:00').split(':').map(Number);
      if (!y) return;
      renderTransit(c, new Date(Date.UTC(y, mo - 1, d, hh, mm) - c.opts.tz * 3600000));
    });
  }

  // ---- birth-time rectification ----
  function renderRectify(o, c) {
    const box = $('tab-rectify');
    if (c.horary) { box.innerHTML = `<h2>${t('rectifyTitle')}</h2><p class="help">${t('rectifyHoraryNote')}</p>`; return; }
    const opts = [15, 30, 60, 120].map((n) => `<option value="${n}" ${n === 30 ? 'selected' : ''}>${t('minutes', { n })}</option>`).join('');
    box.innerHTML = `<h2>${t('rectifyTitle')}</h2>
      <p class="help">${t('rectifyHelp')}</p>
      <label><span>${t('rectifyWindow')}</span><select id="rWin">${opts}</select></label>
      <div class="btns"><button type="button" class="primary" id="btnRect">${t('rectifyBtn')}</button></div>
      <div id="rectOut"></div>
      <div class="box">
        <h3>${t('rectEventTitle')}</h3>
        <p class="help">${t('rectEventHelp')}</p>
        <label><span>${t('hMatter')}</span><select id="reMatter">${Object.keys(KP.MATTERS).map((k) => `<option value="${k}">${L().matters[k]}</option>`).join('')}</select></label>
        <div class="row">
          <label><span>${t('eventDate')}</span><input type="date" id="reDate"></label>
          <label><span>${t('rectifyWindow')}</span><select id="reWin">${[15, 30, 60].map((n) => `<option value="${n}" ${n === 30 ? 'selected' : ''}>${t('minutes', { n })}</option>`).join('')}</select></label>
        </div>
        <div class="btns"><button type="button" class="primary" id="btnRectEv">${t('rectEventBtn')}</button></div>
        <div id="rectEvOut"></div>
      </div>`;
    enhanceDT(box);
    $('btnRectEv').addEventListener('click', () => {
      const v = $('reDate').value;
      if (!v) { $('rectEvOut').innerHTML = `<p class="help">${t('errInput')}</p>`; return; }
      const [y, mo, d] = v.split('-').map(Number);
      const evDate = new Date(Date.UTC(y, mo - 1, d, 12) - o.tz * 3600000);
      const r = KP.rectifyByEvent(o, $('reMatter').value, evDate, Number($('reWin').value), 1);
      const local = (dt) => new Date(dt.getTime() + o.tz * 3600000).toISOString().slice(11, 16);
      $('rectEvOut').innerHTML = `<div class="scroll"><table class="fit"><thead><tr><th>${t('hTime')}</th><th>${t('hVerdict')}</th><th class="r">${t('hDashaThen')}</th></tr></thead><tbody>
        ${r.ranges.map((x) => `<tr><td class="nw">${x.score === r.best ? '<span class="star">★</span> ' : ''}${local(x.start)}${x.end > x.start ? '–' + local(x.end) : ''}
            <span class="sub2">${t('hOffset')}: ${x.offsetMin > 0 ? '+' : ''}${x.offsetMin.toFixed(0)}</span></td>
          <td class="nw"><span class="badge v-${x.verdict}">${L().verdicts[x.verdict]}</span></td>
          <td class="nw r">${x.lordsRun.map((l) => (l ? PS(l) : '?')).join('-')}<span class="sub2">${t('hMatch')} ${x.match}/3</span></td></tr>`).join('')}
      </tbody></table></div>`;
    });
    $('btnRect').addEventListener('click', () => {
      const { o: no } = nowParts();
      const rp = KP.rulingPlanets(Object.assign(no, { lat: o.lat, lon: o.lon, node: o.node, ayan: o.ayan }));
      const r = KP.rectify(o, rp, Number($('rWin').value), 10);
      const local = (d) => new Date(d.getTime() + o.tz * 3600000).toISOString().slice(11, 19);
      const rows = r.ranges.slice(0, 8).map((x) => `<tr><td class="nw">${x.full ? '<span class="star">★</span> ' : ''}${local(x.start)}${x.end > x.start ? '–' + local(x.end) : ''}
          <span class="sub2">${t('hOffset')}: ${x.offsetMin > 0 ? '+' : ''}${x.offsetMin.toFixed(1)}</span></td>
        <td class="nw r">${PS(x.asc.signLord)} / ${PS(x.asc.starLord)} / <b>${PS(x.asc.subLord)}</b></td></tr>`).join('');
      $('rectOut').innerHTML = `<p style="margin-top:10px"><b>${t('rectifyRp')}:</b> ${pl(r.rp)}</p>
        ${rows ? `<div class="scroll"><table class="fit"><thead><tr><th>${t('hTime')}</th><th class="r">${t('hAscLords')}</th></tr></thead><tbody>${rows}</tbody></table></div>`
          : `<p class="help">${t('rectifyNone')}</p>`}`;
    });
  }

  $('birthForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const o = readForm();
    if ([o.year, o.lat, o.lon, o.tz].some((v) => Number.isNaN(v))) { alert(t('errInput')); return; }
    if (mode === 'horary') {
      if (!Number.isInteger(o.horary) || o.horary < 1 || o.horary > 249) { alert(t('errNumber')); return; }
      compute(o); return;
    }
    save(o); compute(o);
  });

  // ---- Full kundali as an A4 PDF ------------------------------------------
  // Each page is drawn on a canvas (150 dpi A4) by a tiny layout engine that
  // never splits a row, keeps a heading with its first rows, and repeats
  // table headers on new pages. Pages are stored as JPEG images in a
  // hand-written PDF (no library needed, works offline).
  function pdfFromJpegs(jpegs, pxW, pxH) {
    const enc = new TextEncoder(), parts = [], offs = [];
    let len = 0;
    const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
    const PW = 595.28, PH = 841.89, n = jpegs.length, total = 3 + 3 * n;
    const obj = (id, body) => { offs[id] = len; push(`${id} 0 obj\n`); body(); push('\nendobj\n'); };
    push('%PDF-1.4\n%âãÏÓ\n');
    obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
    obj(2, () => push(`<< /Type /Pages /Count ${n} /Kids [${jpegs.map((_, i) => `${3 + 3 * i} 0 R`).join(' ')}] >>`));
    jpegs.forEach((jp, i) => {
      const id = 3 + 3 * i, cs = `q ${PW} 0 0 ${PH} 0 0 cm /Im${i} Do Q`;
      obj(id, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /XObject << /Im${i} ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`));
      obj(id + 1, () => push(`<< /Length ${cs.length} >>\nstream\n${cs}\nendstream`));
      obj(id + 2, () => {
        push(`<< /Type /XObject /Subtype /Image /Width ${pxW} /Height ${pxH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jp.length} >>\nstream\n`);
        push(jp); push('\nendstream');
      });
    });
    const xref = len;
    push(`xref\n0 ${total}\n0000000000 65535 f \n`);
    for (let i = 1; i < total; i++) push(`${String(offs[i]).padStart(10, '0')} 00000 n \n`);
    push(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    const out = new Uint8Array(len);
    let k = 0;
    for (const b of parts) { out.set(b, k); k += b.length; }
    return out;
  }
  const b64FromBytes = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const bytesFromDataUrl = (d) => { const b = atob(d.split(',')[1]); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };

  async function buildPdfPages(o, c) {
    if (document.fonts && document.fonts.load) {
      await Promise.all(['400 24px "KP Sans"', '700 24px "KP Sans"'].map((f) => document.fonts.load(f, 'कA')));
    }
    const W = 1240, H = 1754, M = 76, TOP = 128, BOTTOM = H - 96;
    const C = { ink: '#2a1614', muted: '#76605b', kum: '#b3122a', tint: '#fde6e4', line: '#ead9d4', alt: '#fcf7f5', retro: '#1f5fbf', good: '#1d7a4a', warn: '#a35d00' };
    const F = (wt, px) => `${wt} ${px}px ${FONT}`;
    const pages = [];
    let g, y;
    const titleRight = c.horary ? t('horaryHead', { n: c.horary.no }) : (o.name || t('chartDefault'));
    function newPage() {
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      g = cv.getContext('2d'); g.textBaseline = 'middle';
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
      g.fillStyle = C.kum; g.fillRect(0, 0, W, 84);
      g.fillStyle = '#ffffff'; g.font = F(700, 34); g.textAlign = 'left'; g.fillText(t('appTitle'), M, 44);
      g.font = F(400, 26); g.textAlign = 'right'; g.fillText(titleRight, W - M, 44, W / 2); g.textAlign = 'left';
      pages.push(cv); y = TOP;
    }
    const ensure = (h) => { if (y + h > BOTTOM) newPage(); };
    function wrapLines(text, maxW, font) {
      g.font = font;
      const words = String(text).split(' '), lines = [];
      let cur = '';
      for (const w of words) {
        const tryS = cur ? cur + ' ' + w : w;
        if (g.measureText(tryS).width <= maxW || !cur) cur = tryS; else { lines.push(cur); cur = w; }
      }
      if (cur) lines.push(cur);
      return lines.length ? lines : [''];
    }
    // Headings and intro lines wait in `pending` and are drawn together with
    // the next table/block, so a heading never sits alone at a page bottom.
    let pending = [];
    function flush(needAfter) {
      const ph = pending.reduce((a, b) => a + b.h, 0);
      ensure(ph + needAfter);
      pending.forEach((b) => { b.draw(); y += b.h; });
      pending = [];
    }
    function heading(text) {
      pending.push({ h: 64, draw: () => {
        g.font = F(700, 30); g.fillStyle = C.kum; g.fillText(text, M, y + 20);
        g.fillRect(M, y + 44, W - 2 * M, 3);
      } });
    }
    function para(text, font, color) {
      const lines = wrapLines(text, W - 2 * M, font || F(400, 22));
      pending.push({ h: lines.length * 32 + 12, draw: () => {
        g.font = font || F(400, 22); g.fillStyle = color || C.muted;
        lines.forEach((ln, i) => g.fillText(ln, M, y + 16 + i * 32));
      } });
    }
    // cols: [{ h, w (share of width), align }]; rows: arrays of cells
    // (string or { t, color, bold, bg })
    function table(cols, rows) {
      const tw = W - 2 * M, sum = cols.reduce((a, b) => a + b.w, 0);
      const ws = cols.map((x) => (x.w / sum) * tw);
      const xs = ws.reduce((acc, w, i) => { acc.push(i ? acc[i - 1] + ws[i - 1] : M); return acc; }, []);
      const PAD = 12, LH = 31, HEADH = 48;
      const drawHead = () => {
        g.fillStyle = C.tint; g.fillRect(M, y, tw, HEADH);
        g.font = F(700, 21); g.fillStyle = C.muted;
        cols.forEach((col, i) => g.fillText(col.h, xs[i] + PAD, y + HEADH / 2, ws[i] - 2 * PAD));
        y += HEADH;
      };
      // measure every row first, so a table that fits on one page is never split
      const prepared = rows.map((r) => {
        const cells = r.map((cell) => (typeof cell === 'object' && cell !== null ? cell : { t: cell }));
        const lines = cells.map((cell, i) => wrapLines(cell.t, ws[i] - 2 * PAD, F(cell.bold ? 700 : 400, 22)));
        return { cells, lines, rh: Math.max(...lines.map((l) => l.length)) * LH + 18 };
      });
      const totalH = HEADH + prepared.reduce((a, r) => a + r.rh, 0);
      if (totalH + pending.reduce((a, b) => a + b.h, 0) <= BOTTOM - TOP) flush(totalH); else flush(HEADH + prepared[0].rh);
      drawHead();
      prepared.forEach(({ cells, lines, rh }, ri) => {
        if (y + rh > BOTTOM) { newPage(); drawHead(); }
        g.fillStyle = cells.some((x) => x.bg) ? cells.find((x) => x.bg).bg : (ri % 2 ? C.alt : '#ffffff');
        g.fillRect(M, y, tw, rh);
        cells.forEach((cell, i) => {
          g.font = F(cell.bold ? 700 : 400, 22); g.fillStyle = cell.color || C.ink;
          lines[i].forEach((ln, li) => g.fillText(ln, xs[i] + PAD, y + 9 + LH / 2 + li * LH));
        });
        g.fillStyle = C.line; g.fillRect(M, y + rh - 1, tw, 1);
        y += rh;
      });
      y += 26;
    }
    function keyValues(pairs) {
      const colW = (W - 2 * M) / 2, LH = 36;
      const rowsN = Math.ceil(pairs.length / 2);
      flush(rowsN * LH + 10);
      pairs.forEach(([k, v], i) => {
        const cx = M + (i % 2) * colW, cy = y + Math.floor(i / 2) * LH + LH / 2;
        g.font = F(400, 21); g.fillStyle = C.muted; g.fillText(k, cx, cy, 190);
        g.font = F(700, 23); g.fillStyle = C.ink; g.fillText(v, cx + 200, cy, colW - 210);
      });
      y += rowsN * LH + 16;
    }

    newPage();
    // --- details
    const Lg = c.cusps[1], Mo = c.planets.Mo, pc = c.panchang;
    const tName = L().tithis[pc.tithi === 30 ? 15 : pc.tithi === 15 ? 14 : (pc.tithi - 1) % 15];
    const cityName = o.city !== 'custom' && CITIES[o.city] ? CITIES[o.city][cityCol()] : '';
    g.font = F(700, 40); g.fillStyle = C.ink;
    g.fillText(c.horary ? t('horaryHead', { n: c.horary.no }) : (o.name || t('chartDefault')), M, y + 22, W - 2 * M);
    y += 56;
    if (c.horary && o.name) para('“' + o.name + '”', F(400, 24), C.ink);
    const ayanLabel = { kp: t('ayanKp'), kpnew: t('ayanKpNew'), lahiri: t('ayanLahiri'), raman: t('ayanRaman') }[c.opts.ayan] || 'KP';
    keyValues([
      [c.horary ? t('judgDate') : t('birthDate'), `${p2(o.day)}/${p2(o.month)}/${o.year}`],
      [c.horary ? t('judgTime') : t('birthTime'), `${p2(o.hour)}:${p2(o.minute)}:${p2(o.second || 0)}`],
      [t('place'), cityName || '—'],
      [t('lat') + ' / ' + t('lon').split(' ')[0], `${o.lat.toFixed(4)}, ${o.lon.toFixed(4)}`],
      [t('lagna'), `${SIGN(Lg.sign)} ${dms(Lg.signDeg)}`],
      [t('moonSign'), SIGN(Mo.sign)],
      [t('nakshatra'), `${NAK(Mo.nak)} (${Mo.pada})`],
      [t('ayanamsa'), `${dms(c.ayanamsa)} · ${ayanLabel}`],
      [t('tithi'), `${L().paksha[pc.paksha]} ${tName}`],
      [t('yoga') + ' / ' + t('karana'), `${L().yogas[pc.yoga]} / ${L().karanas[pc.karana]}`],
      [t('vaarLabel'), WD(c.vaar ? c.vaar.weekday : c.weekday)],
      [t('fortuna'), `${SIGN(c.fortuna.sign)} ${dms(c.fortuna.signDeg)}`],
    ]);
    if (c.horary) {
      const gseg = c.horary;
      para(t('horaryRange', { n: gseg.no, sign: SIGN(gseg.sign), a: dms(gseg.start - gseg.sign * 30), b: dms(gseg.end - gseg.sign * 30) }));
    }
    // --- chart
    const svgUrl = URL.createObjectURL(new Blob([chartSvgForImage(c)], { type: 'image/svg+xml' }));
    const im = await loadImg(svgUrl);
    URL.revokeObjectURL(svgUrl);
    const CH = 660;
    flush(CH + 20);
    g.drawImage(im, (W - CH) / 2, y, CH, CH);
    y += CH + 24;
    // --- planets
    heading(t('grahTitle'));
    const retroOf = (p) => c.planets[p].retro && p !== 'Ra' && p !== 'Ke';
    table([{ h: t('hPlanet'), w: 1.5 }, { h: t('hSign'), w: 1.3 }, { h: t('hDeg'), w: 1.4 }, { h: t('hNak'), w: 2.2 },
      { h: t('hSignLord'), w: 1 }, { h: t('hStarLord'), w: 1 }, { h: t('hSub'), w: 0.9 }, { h: t('hSubSub'), w: 1 }, { h: t('hHouse'), w: 0.8 }],
    c.bodies.map((p) => { const x = c.planets[p]; return [
      { t: PN(p) + (retroOf(p) ? ' ' + retroMark() : ''), bold: true, color: retroOf(p) ? C.retro : C.ink },
      SIGN(x.sign), dms(x.signDeg), `${NAK(x.nak)}-${x.pada}`, PS(x.signLord), PS(x.starLord),
      { t: PS(x.subLord), bold: true, color: C.kum }, PS(x.subSubLord), String(x.house)]; }));
    // --- cusps
    heading(t('bhavTitle'));
    table([{ h: t('hHouse'), w: 0.8 }, { h: t('hSign'), w: 1.4 }, { h: t('hDeg'), w: 1.5 }, { h: t('hNak'), w: 2.3 },
      { h: t('hSignLord'), w: 1 }, { h: t('hStarLord'), w: 1 }, { h: t('hSub'), w: 0.9 }, { h: t('hSubSub'), w: 1 }],
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((h) => { const x = c.cusps[h]; return [
      { t: String(h), bold: true }, SIGN(x.sign), dms(x.signDeg), NAK(x.nak), PS(x.signLord), PS(x.starLord),
      { t: PS(x.subLord), bold: true, color: C.kum }, PS(x.subSubLord)]; }));
    // --- house significators
    heading(t('karakTitle'));
    table([{ h: t('hHouse'), w: 0.7 }, { h: t('level', { n: 1 }), w: 2 }, { h: t('level', { n: 2 }), w: 2 }, { h: t('level', { n: 3 }), w: 2 }, { h: t('level', { n: 4 }), w: 2 }],
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((h) => { const x = c.houses[h]; return [{ t: String(h), bold: true }, pl(x.L1), pl(x.L2), pl(x.L3), pl(x.L4)]; }));
    // --- planet significations
    heading(t('planetSigTitle'));
    table([{ h: t('hPlanet'), w: 1.4 }, { h: 'A', w: 0.8 }, { h: 'B', w: 0.8 }, { h: 'C', w: 1.2 }, { h: 'D', w: 1.2 }, { h: t('viaStarL'), w: 2 }, { h: t('viaSubL'), w: 2 }],
      KP.PLANETS.map((p) => { const s = c.sig[p], x = c.planets[p]; return [{ t: PN(p), bold: true }, hs(s.A), hs(s.B), hs(s.C), hs(s.E ? s.D.concat(s.E) : s.D),
        `${PS(x.starLord)}: ${hs(KP.housesSignified(c, x.starLord))}`, { t: `${PS(x.subLord)}: ${hs(KP.housesSignified(c, x.subLord))}`, color: C.kum }]; }));
    // --- events
    heading(t('eventsTitle'));
    table([{ h: t('hMatter'), w: 2.6 }, { h: t('hCusp'), w: 0.7 }, { h: t('hCsl'), w: 1 }, { h: t('favHouses'), w: 1.4 }, { h: t('hVerdict'), w: 2.2 }],
      Object.keys(KP.MATTERS).map((k) => { const m = KP.MATTERS[k], pr = KP.promise(c, m);
        const col = { yes: C.good, obstacles: C.warn, weak: C.warn, no: C.kum }[pr.verdict];
        return [{ t: L().matters[k], bold: true }, String(m.cusp), PS(pr.csl), hs(pr.fav), { t: L().verdicts[pr.verdict], color: col, bold: true }]; }));
    // --- prashna only: answer check with the ruling planets at judgment time
    if (c.horary) {
      const rp = KP.rulingPlanets(Object.assign({}, o, { horary: null }));
      heading(t('horaryCheckTitle'));
      para(t('horaryCheckHelp').replace(/<[^>]+>/g, ''));
      let rpAll = [];
      const rows = Object.keys(KP.MATTERS).map((k) => {
        const m = KP.MATTERS[k], pr = KP.promise(c, m), hc = KP.horaryCheck(c, m, rp);
        rpAll = hc.rp;
        const ans = pr.verdict === 'no' ? 'no' : hc.common.length ? 'yes' : 'maybe';
        const col = { yes: C.good, maybe: C.warn, no: C.kum }[ans];
        return [{ t: L().matters[k], bold: true }, pl(hc.common), { t: L().answers[ans], color: col, bold: true }];
      });
      para(`${t('rpAtJudg')}: ${pl(rpAll)}`);
      table([{ h: t('hMatter'), w: 2.6 }, { h: t('commonPlanets'), w: 3 }, { h: t('answer'), w: 1.6 }], rows);
      // hour of the event for the matter chosen on the events tab
      const mk = KP.MATTERS[matter] ? matter : 'marriage', m = KP.MATTERS[mk];
      const hc = KP.horaryCheck(c, m, rp);
      if (KP.promise(c, m).verdict !== 'no') {
        const tz = c.opts.tz, lt = KP.lagnaTimes(c, hc.common.length ? hc.common : hc.sigs, c.date, 48, 8);
        heading(`${t('timeTitle')} — ${L().matters[mk]}`);
        para(t('timeHelp'));
        para(`${t('fruitful')}: ${pl(lt.set)}`);
        if (lt.best) {
          para(`${t('bestTime')}: ${dmy(lt.best.start, tz)} ${WD(new Date(lt.best.start.getTime() + tz * 3600000).getUTCDay())}, ${winText(lt.best, tz)}`);
          table([{ h: t('hTime'), w: 2.6 }, { h: t('hLagnaLords'), w: 3 }, { h: '', w: 1 }],
            lt.windows.map((w) => [{ t: `${dmy(w.start, tz)}, ${winText(w, tz)}`, bold: true, color: w === lt.best ? C.good : C.ink }, `${PS(w.sign)}-${PS(w.star)}-${PS(w.sub)}`, `${w.score}/3`]));
        } else para(t('noTimes'));
      }
    }
    // --- dasha
    if (c.dasha) {
      const now = new Date(), isNow = (x) => x.start <= now && now < x.end;
      heading(t('dashaTitle'));
      const dsh = c.dasha, yy = Math.floor(dsh.balanceYears), mo = Math.floor((dsh.balanceYears - yy) * 12), dd = Math.round(((dsh.balanceYears - yy) * 12 - mo) * 30.4375);
      para(t('dashaHelp', { p: PN(dsh.balanceLord), y: yy, m: mo, d: dd }).replace(/<[^>]+>/g, ''));
      const row = (x, label) => { const cur = isNow(x); return [{ t: label, bold: true, color: cur ? C.kum : C.ink }, fmtDate(x.start), fmtDate(x.end)].map((cell) => (cur && typeof cell === 'object' ? Object.assign(cell, { bg: C.tint }) : cur ? { t: cell, bg: C.tint } : cell)); };
      table([{ h: t('mahadasha', { p: '' }).trim() || t('dashaTitle'), w: 2 }, { h: t('start'), w: 1.5 }, { h: t('end'), w: 1.5 }], dsh.periods.map((m) => row(m, PN(m.lord))));
      const md = dsh.periods.find(isNow) || dsh.periods[0];
      table([{ h: t('antardasha') + ' — ' + PN(md.lord), w: 2 }, { h: t('start'), w: 1.5 }, { h: t('end'), w: 1.5 }], md.antar.map((a) => row(a, `${PN(md.lord)}-${PN(a.lord)}`)));
      const ad = md.antar.find(isNow);
      if (ad) table([{ h: `${t('pratyantar')} — ${PN(md.lord)}-${PN(ad.lord)}`, w: 2 }, { h: t('start'), w: 1.5 }, { h: t('end'), w: 1.5 }],
        ad.praty.map((x) => row(x, `${PN(md.lord)}-${PN(ad.lord)}-${PN(x.lord)}`)));
    }
    // --- note
    heading(t('aboutDisclaimerTitle'));
    para(t('aboutDisclaimer'));
    flush(0);
    // footers
    const made = new Date();
    pages.forEach((cv, i) => {
      const gg = cv.getContext('2d'); gg.textBaseline = 'middle';
      gg.fillStyle = '#ead9d4'; gg.fillRect(M, H - 70, W - 2 * M, 1);
      gg.font = F(400, 19); gg.fillStyle = C.muted; gg.textAlign = 'left';
      gg.fillText(`${t('appTitle')} · KP · Placidus · ${fmtDate(made)}`, M, H - 44);
      gg.textAlign = 'right'; gg.fillText(t('pdfPage', { i: i + 1, n: pages.length }), W - M, H - 44); gg.textAlign = 'left';
    });
    return pages;
  }

  // Safari lets a page open the share sheet only within about a second of a
  // tap. Building the PDF can take longer on a phone, so it is built in the
  // background as soon as a chart is shown; the share button then shares the
  // ready file straight away.
  let pdfReady = null, pdfBuilding = null, pdfTimer = null;
  const pdfKey = (o) => JSON.stringify([o, lang, ls.get('kp-chart-style', 'north'), matter]);
  async function makePdf(o, c) {
    const key = pdfKey(o);
    if (pdfReady && pdfReady.key === key) return pdfReady;
    if (pdfBuilding && pdfBuilding.key === key) return pdfBuilding.p;
    const p = (async () => {
      const pages = await buildPdfPages(o, c);
      const jpegs = pages.map((cv) => bytesFromDataUrl(cv.toDataURL('image/jpeg', 0.9)));
      const pdf = pdfFromJpegs(jpegs, pages[0].width, pages[0].height);
      const nm = (c.horary ? `prashna-${c.horary.no}` : (o.name || 'kundli')).replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '-');
      const name = `${nm}-${stamp()}.pdf`;
      const r = { key, name, bytes: pdf, file: new File([pdf], name, { type: 'application/pdf' }) };
      if (pdfKey(o) === key) pdfReady = r;
      return r;
    })();
    pdfBuilding = { key, p };
    try { return await p; } finally { if (pdfBuilding && pdfBuilding.key === key) pdfBuilding = null; }
  }
  function schedulePdf(o, c) {
    clearTimeout(pdfTimer);
    pdfTimer = setTimeout(() => { makePdf(o, c).catch(() => {}); }, 600);
  }
  async function sharePdf(o, c, msgEl) {
    const msg = msgEl || $('shareMsg');
    const key = pdfKey(o);
    const cap = window.Capacitor;
    const native = cap && cap.isNativePlatform && cap.isNativePlatform();
    try {
      if (!native && pdfReady && pdfReady.key === key && navigator.canShare && navigator.share
          && navigator.canShare({ files: [pdfReady.file] })) {
        // ready file: call share immediately, inside the tap
        msg.textContent = '';
        try { await navigator.share({ files: [pdfReady.file], title: pdfReady.name }); } catch (e) {
          if (e && e.name === 'AbortError') return;
          if (e && e.name === 'NotAllowedError') { offerTapToShare(msg, pdfReady.file); return; }
          throw e;
        }
        return;
      }
      msg.textContent = t('pdfMaking');
      const r = await makePdf(o, c);
      await shareFile(r.name, b64FromBytes(r.bytes), 'application/pdf');
      msg.textContent = '';
    } catch (e) {
      if (e && e.needTap) offerTapToShare(msg, e.needTap);
      else msg.textContent = t('shareFail', { e: (e && e.message) || e });
    }
  }
  window.__kpBuildPdfPages = buildPdfPages; // used by tests only

  // ---- About / references ----
  const APP_VERSION = '3.4';
  const list = (arr) => `<ul>${arr.map((x) => `<li>${x}</li>`).join('')}</ul>`;
  function renderAbout() {
    const box = $('about');
    box.innerHTML = `<h2><span>${t('aboutTitle')}</span>
        <button type="button" class="closebtn" id="btnAboutClose">${t('close')} ✕</button></h2>
      <p class="ver">${t('appTitle')} · ${t('version', { v: APP_VERSION })}</p>
      <p>${t('aboutIntro')}</p>
      <h3>${t('aboutCalcTitle')}</h3>${list(L().aboutCalc)}
      <h3>${t('aboutRulesTitle')}</h3>${list(L().aboutRules)}
      <h3>${t('aboutBooksTitle')}</h3>${list(L().aboutBooks)}
      <p class="help">${t('aboutBooksNote')}</p>
      <h3>${t('aboutPrivacyTitle')}</h3><p>${t('aboutPrivacy')}</p>
      <p><a href="privacy.html#${lang}" class="policylink">${t('aboutPolicy')} →</a></p>
      <h3>${t('aboutDisclaimerTitle')}</h3><p>${t('aboutDisclaimer')}</p>
      <h3>${t('aboutCreditsTitle')}</h3>${list(L().aboutCredits)}`;
    $('btnAboutClose').addEventListener('click', () => { box.hidden = true; });
  }
  function openAbout() {
    renderAbout();
    $('about').hidden = false;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  $('btnAbout').addEventListener('click', () => { if ($('about').hidden) openAbout(); else $('about').hidden = true; });
  $('btnAbout2').addEventListener('click', openAbout);

  // ---- apply language everywhere ----
  function applyLang() {
    document.documentElement.lang = L().htmlLang;
    document.title = t('appTitle');
    document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
    document.querySelectorAll('[data-i18n-ph]').forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
    fillCities();
    modeLabels();
    renderSaved();
    renderSubTable();
    $('btnAbout').setAttribute('aria-label', t('aboutTitle'));
    if (!$('about').hidden) renderAbout();
    if (current) {
      // keep the open tab, redraw its contents in the new language
      compute(current.o, { noScroll: true });
    }
  }

  const langSel = $('lang');
  LANGS.forEach(([code, label]) => langSel.add(new Option(label, code)));
  langSel.value = lang;
  langSel.addEventListener('change', () => {
    lang = I18N[langSel.value] ? langSel.value : 'mr';
    ls.set('kp-lang', lang);
    applyLang();
  });

  // block pinch-zoom on older iPhones (Safari's own gesture events)
  ['gesturestart', 'gesturechange', 'gestureend'].forEach((ev) => document.addEventListener(ev, (e) => e.preventDefault(), { passive: false }));

  // offline support for the web/iPhone version (the Android app has its files built in)
  const isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  if (!isNative && 'serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').then((reg) => {
        // iPhone home-screen apps often resume without reloading: check for a new version then too
        document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
      }).catch(() => {});
    });
    // A new version took over: reload to show it, but never while a chart is on screen
    // (then reload the next time the app is opened from the background).
    const hadController = !!navigator.serviceWorker.controller;
    let pendingReload = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) return; // first install, files are already current
      if ($('result').hidden) location.reload(); else pendingReload = true;
    });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && pendingReload) location.reload(); });
  }

  enhanceDT(document);
  applyLang();
  applyCity();
  if (!$('f-date').value) setNow();
})();
