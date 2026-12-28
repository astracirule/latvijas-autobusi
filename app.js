{
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let lang = 'lv';
const t = (k, ...a) => { const v = I18N[lang][k] ?? I18N.lv[k]; return typeof v === 'function' ? v(...a) : v; };
const fmtCache = {};
const NF = (o = {}) => { const k = lang + JSON.stringify(o); return fmtCache[k] || (fmtCache[k] = new Intl.NumberFormat(t('locale'), o)); };
const num = v => NF().format(v);
const dec = (v, d) => NF({ minimumFractionDigits: d, maximumFractionDigits: d }).format(v);
const perKm = v => lang === 'en' ? `€${v}/km` : `${v} €/km`;
const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('lvbus.' + k)) ?? d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('lvbus.' + k, JSON.stringify(v)); } catch (e) {} } };

let N, ST, E, START, places, curView = 'plan', lastPlan = null, selJ = 0, reachRes = null;
const sel = { from: null, to: null };

const hm = m => hmDay(m);
function hmDay(m) {
  const d = Math.floor(m / 1440), x = ((m % 1440) + 1440) % 1440;
  return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}` + (d > 0 ? `<span class="pl" title="${t('nextDay', d)}">+${d}</span>` : d < 0 ? `<span class="pl" title="${t('prevDay')}">−${-d}</span>` : '');
}
const dur = m => (m >= 60 ? `${Math.floor(m / 60)}\u00a0h` + (m % 60 ? '\u00a0' : '') : '') + (m % 60 || m < 60 ? `${m % 60}\u00a0min` : '');
const eur = c => NF({ style: 'currency', currency: 'EUR' }).format(c / 100);
// maršruta numurs; vilcieniem (route_type 2) bez numura — "Vilciens"
const rNum = R => R[0] || (R[3] === 2 ? t('train') : '');
const rChip = R => `<span class="chip${R[3] === 2 ? ' tr' : ''}">${esc(rNum(R))}</span>`;
const isTrain = L => L.type === 'ride' && N.routes[E.trips[L.trip].r][3] === 2;
const TR_ICON = '<svg aria-hidden="true" viewBox="0 0 16 16" width="13" height="13"><path fill="currentColor" d="M4 1h8a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2l1.5 2.5h-1.7L10.6 12H5.4l-1.2 2.5H2.5L4 12a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2zm0 2v3h8V3zm1 5.2a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2zm6 0a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2z"/></svg>';
function jPrice(j) {
  let sum = 0, unknown = 0; const names = [];
  for (const L of j.legs) if (L.type === 'ride') { const c = E.legPrice(L.trip, L.k1, L.k2); if (c == null) { unknown++; names.push(rNum(N.routes[E.trips[L.trip].r])); } else sum += c; }
  return { sum, unknown, names };
}
function priceText(p) {
  if (!E.hasFares()) return t('priceLoading');
  if (p.unknown && !p.sum) return t('priceNA');
  return eur(p.sum) + (p.unknown ? `<small>${t('plusTicket', p.names.map(esc).join(', '))}</small>` : '');
}
const dayDate = d => new Date(START.getFullYear(), START.getMonth(), START.getDate() + d);
const dLabel = d => { const x = dayDate(d); return t('dLabel', t('WD')[x.getDay()], x.getDate(), t('MON')[x.getMonth()]); };
const isoLocal = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;

// ---------- ielāde ar progresu ----------
// Publicētajā lapā build_site.py ieliek window.ASSETS: datu faili ar versiju nosaukumā (kešojami gadu).
// Ja lapa atvērta pāri publicēšanai un vecā versija vairs nav pieejama, ielādē parasto ceļu. Lokāli ASSETS nav.
const ASSETS = window.ASSETS || {};
const fetchAsset = p => ASSETS[p] ? fetch(ASSETS[p]).then(r => r.ok ? r : fetch(p), () => fetch(p)) : fetch(p);
async function getJSON(url, label) {
  const r = await fetchAsset(url);
  if (!r.ok) throw new Error(url + ' ' + r.status);
  const rd = r.body.getReader(), parts = [];
  let got = 0;
  for (;;) {
    const { done, value } = await rd.read();
    if (done) break;
    parts.push(value); got += value.length;
    $('#ltext').textContent = `${label}: ${(got / 1048576).toFixed(1)} MB`;
    const pc = Math.round(Math.min(95, got / 17000));
    $('#lbar').style.width = pc + '%'; $('#lprog').setAttribute('aria-valuenow', pc);
  }
  const b = new Uint8Array(got);
  let o = 0;
  for (const p of parts) { b.set(p, o); o += p.length; }
  return JSON.parse(new TextDecoder().decode(b));
}

// ---------- vietu meklēšana ----------
function buildPlaces() {
  places = N.places.map((p, i) => (r => ({ id: i, n: p.n, h: p.h, s: p.s, w: E.placeWk[i], rail: r, k: norm(p.n), kx: r ? norm(p.n + ' stacija station') : null }))(p.s.some(s => E.isRail[s])));
  // autoostām pievieno "un apkārtne" grupu — visas pieturas 2 km rādiusā (ērti pārsēšanās meklēšanai)
  const extra = [];
  for (const p of places) if (/\bS?AO$/.test(p.n)) {
    const a = p.s[0], s = [];
    for (let i = 0; i < E.nS; i++) if (Math.abs(E.lat[a] - E.lat[i]) < .02 && E.dist(a, i) <= 2000) s.push(i); // 0,02° ≈ 2,2 km: tālos izlaiž bez attāluma rēķina
    if (s.length > p.s.length) extra.push({ id: places.length + extra.length, base: p.n, ext: true, a, s, w: s.reduce((t, i) => t + E.wk[i], 0), k: norm(p.n + ' un apkartne and surroundings') });
  }
  places.push(...extra);
  // pilsētas nosaukums nominatīvā (kā kartē: "Cēsis") atrod tās autoostu/centru, lai nav jāzina "Cēsu AO"
  for (const [cn, la, lo] of CITIES) {
    const cx = (lo - 24.1) * KX, cy = -(la - 56.9) * KY, dkm = p => Math.hypot(SXl(p.s[0]) - cx, SYl(p.s[0]) - cy);
    const near = places.filter(p => Math.abs(SYl(p.s[0]) - cy) < 5 && dkm(p) < 5);
    const best = near.find(p => p.ext) || near.find(p => /\bS?AO$/.test(p.n)) || near.sort((a, b) => b.w - a.w)[0];
    if (best) best.ak = norm(cn);
  }
  relabel();
}
const SXl = s => (E.lon[s] - 24.1) * KX, SYl = s => -(E.lat[s] - 56.9) * KY;
function relabel() { for (const p of places) if (p.ext) { p.n = p.base + t('surround'); p.h = t('surroundHint', p.s.length); } }
function search(q) {
  q = norm(q.trim());
  if (!q) return [];
  const r = [];
  for (const p of places) {
    // stacijas atrod arī ar vārdu "stacija" ("Sigulda stacija"), bet precīza nosaukuma sakritība paliek pirmā
    const k = p.kx || p.k;
    let sc = p.k === q || p.ak === q ? 0 : k.startsWith(q) || p.ak?.startsWith(q) ? 1 : k.includes(' ' + q) || k.includes('(' + q) ? 2 : k.includes(q) ? 3 : 9;
    if (sc < 9) r.push([sc, -p.w, p]);
  }
  r.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return r.slice(0, 12).map(x => x[2]);
}
function setupAC(id) {
  const inp = $('#' + id), list = $('#' + id + '-l');
  let items = [], act = -1;
  const close = () => { list.hidden = true; inp.setAttribute('aria-expanded', 'false'); };
  const render = () => {
    const none = !items.length && inp.value.trim().length >= 2;
    // vienāda nosaukuma vietām (piem., četri „Ērgļi”) pievieno tuvāko pilsētu, lai tās var atšķirt
    const dup = new Set(items.map(p => p.n).filter((n, i, a) => a.indexOf(n) !== i));
    list.innerHTML = none ? `<li class="none" role="option" aria-disabled="true" aria-selected="false">${t('acNone', esc(inp.value.trim()))}</li>`
      : items.map((p, i) => `<li role="option" id="${id}-o${i}" aria-selected="${i === act}" data-i="${i}"><span>${p.rail ? `<span class="stn">${TR_ICON}</span>` : ''}${esc(p.n)}</span><small>${p.rail ? `<b class="stl">${t('station')}</b><br>` : ''}${dup.has(p.n) ? nearCity(p) + '<br>' : ''}${esc(p.h)}<br>${t('depsWeek', num(p.w))}${t('aoNote') && /\bS?AO\b/.test(p.n) ? '<br>' + t('aoNote') : ''}</small></li>`).join('');
    list.hidden = !items.length && !none; inp.setAttribute('aria-expanded', String(!list.hidden));
    if (act >= 0) inp.setAttribute('aria-activedescendant', `${id}-o${act}`);
  };
  const pick = p => { if (!p) return; sel[id] = p; fieldErr(id, null); inp.value = p.n; close(); if (id === 'from' && curView === 'reach') runReach(); else if (id === 'from' && curView === 'live') liveFrom(); };
  inp.addEventListener('input', () => { sel[id] = null; fieldErr(id, null); items = search(inp.value); act = items.length ? 0 : -1; render(); markStale(); });
  inp.addEventListener('keydown', e => {
    if (list.hidden) return;
    if (e.key === 'ArrowDown') { act = Math.min(items.length - 1, act + 1); render(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { act = Math.max(0, act - 1); render(); e.preventDefault(); }
    else if (e.key === 'Enter' && act >= 0) { pick(items[act]); e.preventDefault(); }
    else if (e.key === 'Escape') close();
  });
  list.addEventListener('mousedown', e => { const li = e.target.closest('li'); if (li) { e.preventDefault(); pick(items[+li.dataset.i]); } });
  inp.addEventListener('blur', () => setTimeout(close, 120));
}
function nearCity(p) {
  let b = null, bd = 1e9;
  for (const c of CITIES) { const d = Math.hypot(SXl(p.s[0]) - (c[2] - 24.1) * KX, SYl(p.s[0]) + (c[1] - 56.9) * KY); if (d < bd) { bd = d; b = c; } }
  return t('nearCity', Math.round(bd), b[0]);
}
const resolve = id => sel[id] || (search($('#' + id).value)[0] ?? null);
// kļūda pie konkrētā lauka (nevis tikai zem formas): aria-invalid + aria-describedby
function fieldErr(id, msg) {
  const inp = $('#' + id);
  if (!inp) return;
  let el = $('#' + id + '-err');
  if (!msg) { inp.removeAttribute('aria-invalid'); inp.removeAttribute('aria-describedby'); el?.remove(); return; }
  if (!el) { el = document.createElement('p'); el.className = 'ferr'; el.id = id + '-err'; inp.after(el); }
  el.textContent = msg; inp.setAttribute('aria-invalid', 'true'); inp.setAttribute('aria-describedby', el.id);
}
// mainīti meklēšanas lauki: vecie rezultāti vairs neatbilst formai
function markStale() {
  const out = $('#out');
  if (curView !== 'plan' || !lastPlan || !out.querySelector('.res, .callout') || out.querySelector('.stalen')) return;
  out.classList.add('stale');
  out.insertAdjacentHTML('afterbegin', `<p class="stalen"><span>${t('staleNote')}</span><button type="button" class="btn sm" id="rerun">${t('staleBtn')}</button></p>`);
  $('#rerun').onclick = () => $('#planform').requestSubmit();
}
function setPlace(id, p) { sel[id] = p; $('#' + id).value = p ? p.n : ''; }

// ---------- vaicājums ----------
function query() {
  const dv = $('#date').value, tv = $('#time').value || '00:00';
  const [y, m, d] = dv.split('-').map(Number);
  const day = Math.round((new Date(y, m - 1, d) - START) / 864e5);
  dtNote();
  const [hh, mm] = tv.split(':').map(Number);
  return { day, mode: tmode(), t0: hh * 60 + mm, tA: hh * 60 + mm, minChange: +$('#chg').value, radius: +$('#walk').value };
}
const viaMode = () => (v => v === 'rail' || v === 'bus' ? v : undefined)(document.querySelector('input[name=via]:checked')?.value);
const tmode = () => document.querySelector('input[name=tm]:checked')?.value === 'arr' ? 'arr' : 'dep';
// izvēlētais datums un laiks latviski un 24 h formātā (pārlūka lauki rāda savas lokāles formātu)
function dtNote() {
  optSum();
  const el = $('#dtnote'), dv = $('#date').value, tv = $('#time').value;
  if (!el || !START) return;
  if (!dv) { el.textContent = ''; return; }
  const [y, m, d] = dv.split('-').map(Number);
  el.textContent = t('dtNote', new Date(y, m - 1, d), tv || '00:00');
}
// "Opcijas" virsraksts: kas paslēpts zem tā, īsi ("Izbraukt pēc 12:17 · šodien · Ar vilcienu")
function optSum() {
  const el = $('#optsum'), dv = $('#date').value, tv = $('#time').value || '00:00';
  if (!el) return;
  let day = '';
  if (dv) { const [y, m, d] = dv.split('-').map(Number); day = START && dv === isoLocal(dayDate(rigaNow().day)) ? t('today') : t('shortDate', new Date(y, m - 1, d)); }
  const reach = curView === 'reach', v = viaMode();
  el.textContent = [reach ? tv : `${t(tmode() === 'arr' ? 'modeArr' : 'modeDep')} ${tv}`, day, !reach && v ? t(v === 'rail' ? 'viaRail' : 'viaBus') : ''].filter(Boolean).join(' · ');
}
// "Ierasties līdz" ar laiku "tagad" vienmēr dotu "visi aizbraukuši": šodienai piedāvā ierašanos ~3 h vēlāk
function arrDefault() {
  if (tmode() !== 'arr' || !START) return;
  const n = rigaNow(), q = query();
  if (q.day !== n.day || q.tA > n.m + 60) return;
  const m = Math.min(23 * 60 + 55, Math.ceil((n.m + 180) / 30) * 30);
  arrAuto = { from: $('#time').value, to: hhmm(m) };
  $('#time').value = arrAuto.to; dtNote();
}
// atpakaļ uz "Izbraukt pēc": ja laiku iestatīja lapa (nevis lietotājs), atjauno iepriekšējo izbraukšanas laiku
let arrAuto = null;
function depRestore() {
  if (tmode() === 'dep' && arrAuto && $('#time').value === arrAuto.to) { $('#time').value = arrAuto.from; dtNote(); }
  if (tmode() === 'dep') arrAuto = null;
}
function setTimeLabel() { const l = $('#ltime'); l.dataset.t = tmode() === 'arr' ? 'lTimeArr' : 'lTimeDep'; l.textContent = t(l.dataset.t); }
function saveForm() {
  store.set('form', { from: sel.from && [sel.from.n, sel.from.h], to: sel.to && [sel.to.n, sel.to.h], walk: $('#walk').value, chg: $('#chg').value, hrs: $('#hrs').value, tm: tmode(), via: viaMode() || 'all' });
}
// pārdēvētas vietas (build_data.py RAIL_RENAME), lai saglabātie iecienītie maršruti un forma nepazūd
const RENAMED = { 'Rīga': 'Rīgas pasažieru stacija' };
function findSaved(v) { if (v && RENAMED[v[0]] && !places.some(p => p.n === v[0])) v = [RENAMED[v[0]], v[1]]; return v && (places.find(p => p.n === v[0] && p.h === v[1]) || places.find(p => p.n === v[0]) || places.find(p => p.ext && v[0].startsWith(p.base + ' '))); }

const plain = h => String(h).replace(/<[^>]+>/g, '');
function status(msg) { const el = $('#status'); el.textContent = ''; setTimeout(() => { el.textContent = plain(msg); }, 60); }
// ja lietotājs ierakstīja tekstu, bet neizvēlējās no saraksta, paziņo, kāda vieta izmantota
function autoNotes(ids, chosen) {
  return ids.map((id, i) => { const typed = $('#' + id).value.trim(); return !sel[id] && chosen[i] && typed && norm(typed) !== norm(chosen[i].n) ? t('autoPicked', esc(typed), esc(chosen[i].n)) : null; }).filter(Boolean);
}
// nodzēsts vai nepilns datums: ziņojums pie lauka (tas var būt aizvērtajās "Opcijās"), rezultātus notīra
function noDate(q) {
  fieldErr('date', null);
  if (!Number.isNaN(q.day)) return false;
  $('#date').closest('details')?.setAttribute('open', '');
  fieldErr('date', t('pickDate')); status(t('pickDate'));
  $('#out').innerHTML = ''; $('#out').classList.remove('stale'); lastPlan = null; drawMap();
  return true;
}
// tā pati vieta abos laukos, arī autoosta un tās "… un apkārtne"
const samePlace = (A, B) => A.id === B.id || (A.ext && B.s.includes(A.a)) || (B.ext && A.s.includes(B.a));
// variantu kārtība: 'time' (pēc laika), 'fast' (ātrākie), 'walk' (mazāk ejot)
let jSort = 'time';
let booted = false;
function runPlan() {
  if (booted) linkOn = true;
  const A = resolve('from'), B = resolve('to'), q = { ...query(), via: viaMode() }, out = $('#out');
  const notes = autoNotes(['from', 'to'], [A, B]);
  if (!A || !B) {
    fieldErr('from', A ? null : t('pickStart')); fieldErr('to', B ? null : t('pickDest'));
    out.innerHTML = ''; out.classList.remove('stale'); lastPlan = null; drawMap();
    status(t(A ? 'pickDest' : B ? 'pickStart' : 'pickBoth')); $('#' + (A ? 'to' : 'from')).focus();
    return false;
  }
  setPlace('from', A); setPlace('to', B); fieldErr('from', null); fieldErr('to', null); saveForm();
  if (noDate(q)) return false;
  if (samePlace(A, B)) {
    fieldErr('to', t('samePlace')); status(t('samePlace'));
    out.innerHTML = ''; out.classList.remove('stale'); lastPlan = null; drawMap();
    return false;
  }
  if (q.day < 0 || q.day >= N.days) { out.innerHTML = `<p class="msg">${t('range', dayDate(1), dayDate(N.days - 1))}</p>`; status(t('range', dayDate(1), dayDate(N.days - 1))); return; }
  const js = planJs(q, A, B), i = js.findIndex(j => !isGone(q, j));
  lastPlan = { A, B, q, js, notes }; selJ = q.mode === 'arr' ? js.length - 1 : Math.max(0, i); jSort = 'time';
  if (linkV) openLinked(linkV);
  renderPlan();
}
// pēdējais meklējums paliek atmiņā: init() to izrēķina pirms lapas parādīšanas, runPlan() tikai uzzīmē
let planMem = {};
function planJs(q, A, B) {
  const key = JSON.stringify([q, A.id, B.id]);
  if (planMem.key !== key) planMem = { key, js: hubLegs((q.mode === 'arr' ? E.planArr : E.plan)({ ...q, ...ends(A, B) }, 5), A, B, q) };
  return [...planMem.js];
}
const isGone = (q, j) => (n => q.day * 1440 + j.dep < n.day * 1440 + n.m)(rigaNow());
// 'earlier' — pirms parādītajiem (meklē kā "ierasties līdz"), 'later' — pēc tiem (kā "izbraukt pēc"). Turpina parādīto
// meklējumu (lastPlan), nevis formu: tajā pa šo laiku var būt cits galamērķis, datums vai iestatījumi.
function moreTrips(dir) { const n = extendTrips(dir); renderPlan(); return n; }
function extendTrips(dir) {
  const { A, B, q, js } = lastPlan, back = dir === 'earlier';
  const add = planJs(back ? { ...q, mode: 'arr', tA: Math.min(...js.map(j => j.arr)) - 1 } : { ...q, mode: 'dep', t0: Math.max(...js.map(j => j.dep)) + 1 }, A, B)
    .filter(j => !js.some(o => (o.dep === j.dep && o.arr === j.arr) || rideKey(o) === rideKey(j)));
  if (back) { js.unshift(...add); if (selJ >= 0) selJ += add.length; } else js.push(...add);
  return add.length;
}

// "… un apkārtne": dzinējs sāk no jebkuras pieturas 2 km rādiusā bez kājāmgājiena, tāpēc izvēlas vēlāko iekāpšanu
// (piem., Torņakalnā 18:27, nevis Rīgas stacijā 18:20 pie SAO). Ja to pašu reisu var noķert vairākās apkārtnes
// pieturās, iekāpj/izkāpj autoostai tuvākajā, nepārkāpjot meklēšanas laiku.
// sākuma/galamērķa pieturas; "… un apkārtne" vietām arī autoosta, no kuras dzinējs skaita gājienu (engine.js setHubs)
const ends = (A, B) => ({ origins: A.s, oHub: A.ext ? A.a : undefined, ...(B ? { targets: B.s, tHub: B.ext ? B.a : undefined } : {}) });
const rideKey = j => j.legs.filter(L => L.type === 'ride').map(L => L.trip + ':' + L.off).join(',');
function hubLegs(js, A, B, q) {
  const arr = q.mode === 'arr';
  for (const j of js) {
    const L0 = j.legs[0], Ln = j.legs[j.legs.length - 1];
    if (A.ext && L0.type === 'ride') {
      const T = E.trips[L0.trip], off = L0.off * 1440, inA = new Set(A.s);
      let bk = L0.k1;
      for (let k = 0; k < L0.k2; k++) if (inA.has(T.s[k]) && (arr || T.dep[k] + off >= q.t0) && E.dist(A.a, T.s[k]) < E.dist(A.a, T.s[bk])) bk = k;
      if (bk !== L0.k1) { L0.k1 = bk; L0.from = T.s[bk]; L0.dep = T.dep[bk] + off; j.dep = L0.dep; }
    }
    if (B.ext && Ln.type === 'ride') {
      const T = E.trips[Ln.trip], off = Ln.off * 1440, inB = new Set(B.s);
      let bk = Ln.k2;
      for (let k = Ln.k1 + 1; k < T.s.length; k++) if (inB.has(T.s[k]) && (!arr || T.arr[k] + off <= q.tA) && E.dist(B.a, T.s[k]) < E.dist(B.a, T.s[bk])) bk = k;
      if (bk !== Ln.k2) { Ln.k2 = bk; Ln.to = T.s[bk]; Ln.arr = T.arr[bk] + off; j.arr = Ln.arr; }
    }
  }
  return js.filter((j, i) => js.findIndex(o => rideKey(o) === rideKey(j)) === i).sort((a, b) => (a.sk ?? a.dep) - (b.sk ?? b.dep));
}
// Tiešie vilcieni no A uz B izvēlētajā dienā, ja neviens parādītais variants nav ar vilcienu: darbdienās vilciens var
// būt viens (Rīga–Liepāja 18:20), un starp 5 autobusu variantiem tas paslīd garām. Stacijas — A/B pieturās vai
// kājāmgājiena attālumā no tām; vairākām piemērotām — tuvākā autoostai/vietas centram.
let railS = null;
const railStops = () => railS ||= [...new Set(E.trips.flatMap(T => N.routes[T.r][3] === 2 ? [...T.s] : []))];
const walkMin = d => d ? Math.max(1, Math.ceil(d * 1.25 / 75)) : 0;
function trainAlts(A, B, q, js) {
  if (q.via === 'bus' || js.some(j => j.legs.some(isTrain))) return [];
  const near = P => {
    const h = P.ext ? P.a : P.s[0], m = new Map();
    for (const r of railStops()) { let d = Infinity; for (const s of P.s) { d = Math.min(d, s === r ? 0 : E.dist(s, r)); if (!d) break; } if (d <= E.stationR(q.radius)) m.set(r, { h: E.dist(h, r), w: walkMin(P.ext ? E.dist(P.a, r) : d) }); }
    return m;
  };
  const a = near(A), b = near(B), out = [];
  if (!a.size || !b.size) return out;
  for (const T of E.trips) {
    if (N.routes[T.r][3] !== 2 || !E.masks[T.m][q.day]) continue;
    let k1 = -1, k2 = -1;
    for (let k = 0; k < T.s.length; k++) {
      const s = T.s[k];
      if (k1 >= 0 && b.has(s)) { if (k2 < 0 || b.get(s).h < b.get(T.s[k2]).h) k2 = k; }
      else if (k2 < 0 && a.has(s) && (k1 < 0 || a.get(s).h <= a.get(T.s[k1]).h)) k1 = k;
    }
    if (k2 < 0) continue;
    const x = { dep: T.dep[k1], arr: T.arr[k2], from: T.s[k1], to: T.s[k2], wa: a.get(T.s[k1]).w, wb: b.get(T.s[k2]).w };
    if (x.dep >= 1440 || (q.mode === 'arr' ? x.arr + x.wb > q.tA : x.dep - x.wa < q.t0)) continue;
    if (!out.some(o => o.dep === x.dep && o.arr === x.arr)) out.push(x);
  }
  return out.sort((p, r) => p.dep - r.dep);
}

// pārsēšanās pāri pusnaktij (vai garāk par 6 h): jāpavada nakts pārsēšanās vietā
// nakts: gaidīšana ≥ 2 h, kas šķērso pusnakti vai pārklāj laiku 00:00–05:00; vai jebkura ≥ 6 h
const nightX = (a, b) => { const w = b.dep - a.arr, d = Math.floor(a.arr / 1440); return w >= 360 || (w >= 120 && (Math.floor(b.dep / 1440) !== d || a.arr % 1440 < 300)); };
const jNight = j => { let p = null; for (const L of j.legs) if (L.type === 'ride') { if (p && nightX(p, L)) return N.stops.name[L.from]; p = L; } return null; };
// "… un apkārtne": ja brauciens sākas/beidzas citā pieturā, parāda, cik tālu tā ir no autoostas
// stacijas nosaukums ar vilciena ikonu (ekrāna lasītājam — vārds "stacija")
const stName = s => E.isRail[s] ? `<span class="stn" role="img" aria-label="${esc(t('station'))}">${TR_ICON}</span>${esc(N.stops.name[s])}` : esc(N.stops.name[s]);
const hubNote = (P, s) => { if (!P?.ext || P.a == null || s === P.a) return ''; const m = E.dist(P.a, s); return m < 150 ? '' : `<div class="info hub">${t('hubDist', distTxt(m), esc(P.base))}</div>`; };
// prev — iepriekšējais brauciens; walk — gājiens tieši pirms šī posma (gaidīšanu skaita no tā beigām, ne no izkāpšanas)
function legHTML(L, prev, hub = '', walk = null, d0 = 0) {
  const hm = m => hmDay(m - d0); // d0 — kartītes dienas sākums, no kura skaita "+1"
  if (L.type === 'walk') {
    return `<li class="leg"><span class="tm">${hm(L.dep)}</span><span class="rail w"><i style="border-color:var(--walk)"></i></span><div class="bd"><div class="st">${stName(L.from)}</div>${hub}<div class="info">${t('walkLeg', num(L.m), esc(N.stops.name[L.to]), L.w, E.isRail[L.to])}</div></div></li>`;
  }
  const T = E.trips[L.trip], R = N.routes[T.r], off = L.off * 1440;
  const here = walk && prev ? walk.arr : prev?.arr, wait = prev ? L.dep - here : 0;
  const mid = [];
  for (let k = L.k1 + 1; k < L.k2; k++) mid.push(`<li>${hm(T.arr[k] + off)} ${esc(N.stops.name[T.s[k]])}</li>`);
  return `<li class="leg"><span class="tm">${hm(L.dep)}</span><span class="rail${R[3] === 2 ? ' tr' : ''}"><i></i></span><div class="bd">
    <div class="st">${stName(L.from)}</div>${hub}
    ${prev && wait > 0 ? `<div class="info${wait >= 180 ? ' longw' : ''}">${t('transferWait', dur(wait), hm(here), nightX(prev, L))}</div>` : ''}
    <div class="info">${rChip(R)} ${esc(R[1])} · ${esc(N.agencies[R[2]])}</div>
    <div class="info nowl" data-trip="${L.trip}" data-sd="${lastPlan.q.day + L.off}" data-k2="${L.k2}" hidden></div>
    <div class="info roadw" data-trip="${L.trip}" data-k1="${L.k1}" data-k2="${L.k2}" data-at="${lastPlan.q.day * 1440 + L.dep}" hidden></div>
    ${E.hasFares() ? `<div class="info">${t('ticket')}${(c => c != null ? `<b class="price">${eur(c)}</b>` : /^K/.test(R[0]) ? t('commercial') : t('legNoPrice'))(E.legPrice(L.trip, L.k1, L.k2))}</div>` : ''}
    ${mid.length ? `<details><summary>${t('stopsDur', L.k2 - L.k1 - 1, dur(L.arr - L.dep))}</summary><ol>${mid.join('')}</ol></details>` : `<div class="info">${t('nonstop', dur(L.arr - L.dep))}</div>`}
  </div></li>`;
}
// nākamā diena (sākot ar d0), kurā no A uz B tiešām var aizbraukt; t = pirmā brauciena izbraukšana tajā dienā
function nextRunDay(A, B, q, d0) {
  for (const x of E.serviceDays(B.s, d0, 14)) {
    if (!x.trips) continue;
    const j = E.plan({ ...q, noAlt: true, day: x.day, t0: 0, ...ends(A, B) }, 1)[0];
    if (j && j.dep < 1440) return { day: x.day, t: j.dep };
  }
  return null;
}
// dienas (no d0, n pēc kārtas), kurās no A uz B tiešām var aizbraukt, ar pirmā brauciena laiku. Reisi caur galamērķi
// vien neko nesaka: uz Ogri tādi ir katru dienu, no Vērenes ne. "Ierasties līdz" poga meklē līdz 23:55, tāpēc jāpaspēj līdz tam.
// Viena diena prasa ap 0,1 s, tāpēc starp dienām atlaiž pārlūku; alive() — vai rezultāts vēl vajadzīgs (null, ja ne).
async function runDays(A, B, q, d0, alive, n = 14) {
  const now = rigaNow(), res = [];
  for (const x of E.serviceDays(B.s, d0, n)) {
    await new Promise(r => setTimeout(r));
    if (!alive()) return null;
    if (!x.trips || x.day < now.day) continue;
    const qd = { ...q, noAlt: true, day: x.day, mode: 'dep', t0: x.day === now.day ? Math.ceil(now.m) : 0 };
    const j = hubLegs(E.plan({ ...qd, ...ends(A, B) }, 1), A, B, qd)[0];
    if (j && j.dep < 1440 && (q.mode !== 'arr' || j.arr <= 1435)) res.push({ day: x.day, t: j.dep });
  }
  return res;
}
const hhmm = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
function goDay(day, tm) { $('#date').value = isoLocal(dayDate(day)); if (tm != null) $('#time').value = hhmm(tm); dtNote(); lastPlan = null; runPlan(); focusOut(); }
function renderPlan() {
  // tā paša meklējuma pārzīmēšana (kārtība, vēl varianti, cenas, valoda) nenoņem brīdinājumu, ka forma ir mainīta
  const was = cardsBefore(), stale = lastPlan === cardMem.plan && $('#out').classList.contains('stale');
  paintPlan(); cardsAfter(was);
  if (stale) markStale();
}
function paintPlan() {
  const { A, B, q, js } = lastPlan, out = $('#out');
  const noteHTML = (lastPlan.notes || []).map(n => `<p class="msg">${n}</p>`).join('');
  if (!js.length) {
    const now0 = rigaNow();
    // šodienu nepiedāvā, ja šodien no A uz B vairs nevar aizbraukt
    const arrM = q.mode === 'arr', msg = (a, b) => arrM ? t('noConnArr', a, b, hm(q.tA), dLabel(q.day), q.day > 0) : t('noConn', a, b, hm(q.t0), dLabel(q.day));
    // "ierasties līdz": piedāvā agrāko iespējamo ierašanos pēc norādītā laika
    const nx = arrM ? E.plan({ ...q, noAlt: true, t0: q.tA, ...ends(A, B) }, 1)[0] : null;
    const nxDay = nx ? q.day + Math.floor(nx.arr / 1440) : 0, nxOk = nx && nxDay < N.days;
    const sug = nxOk ? t('earliestArr', hm(nx.arr % 1440), dLabel(nxDay)) : '';
    status(`${t('noConnTitle')}. ${msg(A.n, B.n)} ${sug}${q.via ? ' ' + t('viaNone') : ''}`);
    out.innerHTML = noteHTML + `<div class="panel callout" role="group" aria-labelledby="nct"><p class="ct" id="nct">${t('noConnTitle')}</p><p class="meta">${msg(esc(A.n), esc(B.n))}</p>${q.via ? `<p>${t('viaNone')}</p>` : ''}
      ${nxOk ? `<p>${sug}</p><button type="button" class="btn sm" id="nxgo">${t('showThis')}</button> ` : ''}${favBtnHTML(true)}</div>
      <div id="rdays" class="panel" style="margin-top:14px"><p class="meta" style="margin:0">${t('daysWait')}</p></div>`;
    if (nxOk) $('#nxgo').onclick = () => { const m = nx.arr % 1440; $('#date').value = isoLocal(dayDate(nxDay)); $('#time').value = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; lastPlan = null; runPlan(); $('#out .jbtn')?.focus(); };
    const box = $('#rdays');
    runDays(A, B, q, Math.max(0, q.day), () => box.isConnected).then(sd => {
      if (!sd) return;
      box.innerHTML = sd.length ? `<h2 class="h3">${t('whenRuns', esc(A.n), esc(B.n))}</h2><p class="meta">${t('whenRunsP')}</p><div class="chips">${sd.map(x => `<button class="btn ghost sm" data-day="${x.day}">${dLabel(x.day)} · ${t('fromTm', hm(x.t))}</button>`).join('')}</div>`
        : `<p style="margin:0">${t('noneIn14')}</p>`;
      box.querySelectorAll('[data-day]').forEach(b => b.onclick = () => { const d = +b.dataset.day; $('#date').value = isoLocal(dayDate(d)); $('#time').value = q.mode === 'arr' ? '23:55' : d === now0.day ? hhmm(Math.ceil(now0.m)) : '00:00'; lastPlan = null; runPlan(); focusOut(); });
    });
    bindFavBtn(); renderFavs(); drawMap(); return;
  }
  const arr = q.mode === 'arr', dDay = j => Math.floor(j.dep / 1440), hd = arr ? 0 : Math.max(0, Math.min(...js.map(dDay))), hdD = dLabel(q.day + hd) + (arr ? ` · ${t('arrBy', hm(q.tA))}` : ''), hdV = t('variants', js.length, esc(A.n), esc(B.n)) + (q.via ? ' ' + t(q.via === 'rail' ? 'viaRailH' : 'viaBusH') : '');
  const gone = js.map(j => isGone(q, j)), allGone = gone.every(Boolean);
  const nxt = allGone ? nextRunDay(A, B, q, q.day + 1) : null;
  // visos variantos jāpavada nakts pārsēšanās vietā: piedāvā sākt nākamajā rītā
  const nights = js.map(jNight), allNight = !allGone && nights.every(Boolean), nm = allNight && nextRunDay(A, B, q, q.day + 1);
  const noteHTML2 = allGone ? `<div class="msg gonebox"><p>${t('allGone')}${nxt ? '' : ' ' + t('allGoneLast')}</p>${nxt ? `<button type="button" class="btn sm" id="tmrw">${t('allGoneBtn', nxt.day === q.day + 1, t('dLoc', dayDate(nxt.day)))}</button>` : ''}</div>`
    : allNight ? `<div class="msg gonebox"><p>${t('nightAll', esc(nights[0]))}</p>${nm ? `<button type="button" class="btn sm" id="tmrw">${t('nightBtn', t('dLoc', dayDate(nm.day)))}</button>` : ''}</div>` : '';
  // izvēlētajā dienā vairs nekā nav: virsrakstā ir diena, kad tiešām brauc, un paskaidrojums
  const dayNote = hd ? t('nextDays', t('dLoc', dayDate(q.day)), hhmm(q.t0)) : '';
  status(`${hdD} · ${hdV}${dayNote ? '. ' + dayNote : ''}${allGone ? '. ' + t('allGone') : ''}`);
  // "ierasties līdz": vēlākā izbraukšana (labākais variants) augšā; agrākie zem tā
  const dj = j => j.arr - j.dep, wk = j => j.legs.reduce((s, L) => s + (L.type === 'walk' ? L.w : 0), 0);
  const byTime = arr ? [...js.keys()].reverse() : [...js.keys()], keys = [...js.keys()];
  // jau aizbraukušie: "Pirmais / Ātrākais / Mazāk ejot" tos neizceļ, un pēc ātruma vai iešanas kārtotā sarakstā tie ir beigās
  const late = (a, b) => allGone ? 0 : gone[a] - gone[b], live = allGone ? keys : keys.filter(i => !gone[i]);
  const ord = jSort === 'fast' ? keys.sort((a, b) => late(a, b) || dj(js[a]) - dj(js[b]) || js[a].dep - js[b].dep)
    : jSort === 'walk' ? keys.sort((a, b) => late(a, b) || wk(js[a]) - wk(js[b]) || dj(js[a]) - dj(js[b])) : byTime;
  const seps = jSort === 'time' && js.some(j => dDay(j) !== hd);
  // salīdzināšana: "Pirmais / Ātrākais / Mazāk ejot" pārkārto sarakstu; kopīga laika ass rāda, kad katrs variants atiet un pienāk
  const many = js.length > 1, best = f => live.reduce((b, i) => f(js[i]) < f(js[b]) ? i : b, live[0]);
  const iT = byTime.find(i => live.includes(i)), iF = best(dj), iW = best(j => wk(j) * 1e4 + dj(j)), wW = wk(js[iW]);
  const sortHTML = many ? `<div class="jsort" role="group" aria-label="${t('sortLbl')}">
    <button type="button" data-s="time" aria-pressed="${jSort === 'time'}"><small>${t(arr ? 'pickLast' : 'pickFirst')}</small><b>${hm(js[iT].dep - hd * 1440)}</b></button>
    <button type="button" data-s="fast" aria-pressed="${jSort === 'fast'}"><small>${t('pickFast')}</small><b>${dur(dj(js[iF]))}</b></button>
    <button type="button" data-s="walk" aria-pressed="${jSort === 'walk'}"><small>${t('pickWalk')}</small><b>${wW ? t('walkChip', wW) : t('noWalk')}</b></button></div>` : '';
  const T0 = Math.min(...js.map(j => j.dep)), span = Math.max(1, Math.max(...js.map(j => j.arr)) - T0), pc = m => (m / span * 100).toFixed(2) + '%';
  const axis = j => many ? `<span class="jax" aria-hidden="true">${j.legs.map(L => `<i${L.type === 'walk' ? ' class="w"' : ''} style="left:${pc(L.dep - T0)};width:${pc(L.arr - L.dep)}"></i>`).join('')}</span>` : '';
  const step = span <= 300 ? 60 : span <= 600 ? 120 : span <= 960 ? 180 : 360, ticks = [];
  for (let m = Math.ceil(T0 / step) * step; m <= T0 + span; m += step) { const x = (m - T0) / span; if (x > .04 && x < .96) ticks.push(`<span style="left:${pc(m - T0)}">${hhmm(m)}</span>`); }
  const tickHTML = many ? `<div class="jtk" aria-hidden="true">${ticks.join('')}</div>` : '';
  const UP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>', DN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
  const eB = `<button type="button" class="elbtn" id="earlier">${arr ? DN : UP}${t('earlier')}</button>`, lB = `<button type="button" class="elbtn" id="later">${arr ? UP : DN}${t('more')}</button>`;
  out.classList.remove('stale');
  out.innerHTML = noteHTML + noteHTML2 + `<div class="rhrow"><h2 class="rh"><span class="rd">${hdD}</span> <span class="rv">${hdV}</span></h2>${favBtnHTML(false)}</div>${dayNote ? `<p class="meta">${dayNote}</p>` : ''}${sortHTML}${arr ? lB : eB}${tickHTML}<div class="res">` + (() => { const ps = js.map(jPrice), known = ps.filter(p => !p.unknown).map(p => p.sum), min = known.length > 1 ? Math.min(...known) : -1; let lastD = null; return ord.map(i => {
    const j = js[i], d0 = (seps ? dDay(j) : hd) * 1440, pr = ps[i], cheap = E.hasFares() && !pr.unknown && pr.sum === min && known.some(v => v > min), tr = j.legs.some(isTrain);
    const sep = seps && dDay(j) !== lastD ? `<h3 class="dsep">${t('depOn', dLabel(q.day + dDay(j)))}</h3>` : ''; lastD = dDay(j);
    const chips = j.legs.map(L => L.type === 'ride' ? rChip(N.routes[E.trips[L.trip].r]) : `<span class="chip w">${t('walkChip', L.w)}</span>`).join('<span aria-hidden="true">›</span>');
    return sep + `<article class="jc${tr ? ' has-tr' : ''}" data-i="${i}" aria-current="${i === selJ}">
      <button type="button" class="jbtn" aria-expanded="${i === selJ}" aria-controls="legs-${i}"><span class="jt"><span class="big">${hm(j.dep - d0)} → ${hm(j.arr - d0)}</span><span class="meta">${dur(j.arr - j.dep)} · ${t('transfers', j.transfers)}${j.fewer != null ? ` · <b class="fewer">${t('fewerChg', j.fewer, arr)}</b>` : ''}${Math.floor(j.arr / 1440) > Math.floor(j.dep / 1440) ? ` · <b class="dayn">${t('arrNext')}</b>` : ''}${nights[i] ? ` · <b class="dayn">${t('nightChip', esc(nights[i]))}</b>` : ''}<span class="when" data-at="${q.day * 1440 + j.dep}" hidden></span></span><span class="fare"><span>${priceText(pr)}</span>${cheap ? `<span class="cheap">${t('cheapest')}</span>` : ''}${tr ? `<span class="trtag">${TR_ICON}${t('byTrain')}</span>` : ''}</span><span class="chev" aria-hidden="true"></span></span>
      ${axis(j)}<span class="chips">${chips}<span class="chip warn" data-roadj="${i}" hidden></span></span></button>
      <div class="jdet"><div><ol class="legs" id="legs-${i}">${j.legs.map((L, k) => legHTML(L, j.legs.slice(0, k).filter(x => x.type === 'ride').pop(), k ? '' : hubNote(A, L.from), j.legs[k - 1]?.type === 'walk' ? j.legs[k - 1] : null, d0)).join('')}
        <li class="leg"><span class="tm">${hm(j.arr - d0)}</span><span class="rail end"><i style="background:var(--acc);border-color:var(--acc)"></i></span><div class="bd"><div class="st">${stName(j.legs[j.legs.length - 1].to)}</div><div class="info">${t('destination')}</div>${hubNote(B, j.legs[j.legs.length - 1].to)}</div></li></ol>
      <div class="jact">${shareBtnHTML()}<button type="button" class="btn ghost sm tomap">${t('showMap')}</button></div></div></div>
    </article>`;
  }).join(''); })() + `</div>${(xs => xs.length ? `<div class="msg gonebox tralt"><p>${TR_ICON} ${t('trainAlt', xs.length)}</p>${xs.map(x => `<button type="button" class="btn ghost sm" data-tm="${arr ? x.arr + x.wb : x.dep - x.wa}">${hm(x.dep)} ${esc(N.stops.name[x.from])} → ${hm(x.arr)} ${esc(N.stops.name[x.to])}</button>`).join('')}</div>` : '')(trainAlts(A, B, q, js))}${arr ? eB : lB}<p class="meta">${t('priceNote')}</p>`;
  out.querySelectorAll('.jc').forEach(c => {
    const b = c.querySelector('.jbtn');
    b.addEventListener('click', () => {
      const i = +c.dataset.i;
      holdTop(b); linkOn = true;
      selJ = selJ === i ? -1 : i;
      out.querySelectorAll('.jc').forEach(x => { const on = +x.dataset.i === selJ; x.setAttribute('aria-current', String(on)); x.querySelector('.jbtn').setAttribute('aria-expanded', String(on)); });
      fitJourney();
    });
    c.querySelector('.tomap').addEventListener('click', () => { if (selJ !== +c.dataset.i) b.click(); toMap(); });
  });
  // pēc "rādīt vairāk" fokuss uz pirmo jauno variantu (tie vienmēr ir saraksta beigās)
  bindFavBtn(); renderFavs();
  out.querySelectorAll('.sharebtn').forEach(b => b.onclick = () => share(b));
  out.querySelectorAll('.tralt [data-tm]').forEach(b => b.onclick = () => goDay(q.day, +b.dataset.tm));
  if ($('#tmrw')) $('#tmrw').onclick = () => { const x = nxt || nm; goDay(x.day, q.mode === 'arr' ? null : x.t); };
  // pēc "agrāk"/"vēlāk" fokuss uz jauno variantu, kas ir vistuvāk iepriekšējiem
  const addMore = dir => { const n = moreTrips(dir); if (n) out.querySelector(`.jc[data-i="${dir === 'earlier' ? n - 1 : lastPlan.js.length - n}"] .jbtn`)?.focus(); else $('#' + dir)?.focus(); };
  $('#earlier').onclick = () => addMore('earlier'); $('#later').onclick = () => addMore('later');
  out.querySelectorAll('.jsort [data-s]').forEach(b => b.onclick = () => { jSort = b.dataset.s; selJ = { time: iT, fast: iF, walk: iW }[jSort]; renderPlan(); out.querySelector(`.jsort [data-s="${jSort}"]`)?.focus(); });
  updNowLegs(); updRoadLegs(); fitJourney();
}

// ---------- kustība: kartītes, maršruta līnija, cilnes (CSS daļa ir index.html beigās) ----------
// Ja ierīcē izslēgta kustība, viss uzreiz ir galastāvoklī.
const calm = matchMedia('(prefers-reduced-motion: reduce)'), EASE = 'cubic-bezier(.2,.7,.3,1)';
const jKey = j => rideKey(j) + '|' + j.dep;
const cardKey = c => jKey(lastPlan.js[+c.dataset.i]);
const cardMem = { plan: null, keys: new Set(), sort: 'time', t0: 0, fresh: [] };
// pirms pārzīmēšanas: ja mainās tikai kārtība, atceras kartīšu vietas un pogu krāsas
function cardsBefore() {
  if (calm.matches || lastPlan !== cardMem.plan || jSort === cardMem.sort) return null;
  const out = $('#out'), css = b => { const s = getComputedStyle(b); return { backgroundColor: s.backgroundColor, color: s.color }; };
  return { css, tops: new Map([...out.querySelectorAll('.jc')].map(c => [cardKey(c), c.getBoundingClientRect().top])),
    btns: new Map([...out.querySelectorAll('.jsort button')].map(b => [b.dataset.s, css(b)])) };
}
function cardsAfter(was) {
  const m = cardMem, out = $('#out'), cards = [...out.querySelectorAll('.jc')], now = performance.now(), prev = lastPlan === m.plan ? m.keys : new Set();
  m.plan = lastPlan; m.sort = jSort; m.keys = new Set(cards.map(cardKey));
  if (calm.matches) return;
  if (was) { // tās pašas kartītes pārslīd uz jauno vietu
    for (const c of cards) { const d = was.tops.get(cardKey(c)) - c.getBoundingClientRect().top; if (d) c.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 260, easing: EASE }); }
    for (const b of out.querySelectorAll('.jsort button')) { const f = was.btns.get(b.dataset.s), to = was.css(b); if (f && f.backgroundColor !== to.backgroundColor) b.animate([f, to], { duration: 160 }); }
    return;
  }
  const add = cards.map(cardKey).filter(k => !prev.has(k));
  if (add.length) { m.t0 = now; m.fresh = add; }
  // jaunās kartītes parādās cita pēc citas; ja pa vidu ielādējas cenas un saraksts pārzīmējas, turpina no tās pašas vietas
  for (const c of cards) {
    const n = m.fresh.indexOf(cardKey(c)), delay = Math.min(n, 5) * 45, el = now - m.t0;
    if (n < 0 || el >= delay + 240) continue;
    c.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 240, delay, easing: EASE, fill: 'backwards' }).currentTime = el;
  }
}
// atverot kartīti, virs tās aizveras iepriekšējā: uzklikšķinātā paliek zem peles vai pirksta, nevis aizlec uz augšu
let holdId = 0;
function holdTop(b) {
  const y = b.getBoundingClientRect().top, end = performance.now() + (calm.matches ? 0 : 300), id = ++holdId;
  requestAnimationFrame(function hold() {
    if (id !== holdId || !b.isConnected) return;
    const d = b.getBoundingClientRect().top - y;
    if (Math.abs(d) >= 1) scrollBy({ top: d, behavior: 'instant' });
    if (performance.now() < end) requestAnimationFrame(hold);
  });
}
for (const ev of ['wheel', 'touchmove', 'keydown']) addEventListener(ev, () => holdId++, { passive: true });
// maršruta līnija izbrauc no sākuma līdz galam; telefonā tikai tad, kad karte ir ekrānā
const line = { key: null, p: 1, t0: 0, wait: false, raf: 0, seen: 0, shot: null, tick: false };
function lineRun() { line.wait = false; line.t0 = performance.now(); cancelAnimationFrame(line.raf); line.raf = requestAnimationFrame(lineTick); }
function lineTick(now) {
  const x = Math.min(1, Math.max(0, (now - line.t0) / 700));
  line.p = x < .5 ? 2 * x * x : 1 - (2 - 2 * x) ** 2 / 2;
  line.tick = true; drawMap(); line.tick = false;
  if (x < 1) line.raf = requestAnimationFrame(lineTick); else line.shot = null;
}
function lineStart() {
  const j = curView === 'plan' && lastPlan?.js[selJ], key = j ? jKey(j) : null;
  if (key === line.key) return;
  cancelAnimationFrame(line.raf); line.key = key; line.wait = false;
  line.p = key && !calm.matches ? 0 : 1;
  if (line.p === 0) { if (line.seen >= .3) lineRun(); else line.wait = true; }
  drawMap();
}
// karte un pieturu punkti zem līnijas: animācijas kadros ņem saglabātu attēlu (~1 ms kadrā, nevis ~7 ms)
function lineKeep(based, stn) {
  if (!line.wait && line.p >= 1) { line.shot = null; return; }
  const c = line.shot?.c || document.createElement('canvas'); c.width = ctx.canvas.width; c.height = ctx.canvas.height;
  c.getContext('2d').drawImage(ctx.canvas, 0, 0); line.shot = { c, based, stn };
}
new IntersectionObserver(es => { line.seen = es[es.length - 1].intersectionRatio; if (line.wait && line.seen >= .3) lineRun(); }, { threshold: [0, .3, .6] }).observe($('#mapwrap'));
// cilnes fons pārslīd uz izvēlēto sadaļu; platuma, fonta vai valodas maiņā pārvietojas bez kustības
function pillTo(go) {
  const a = $('nav a[aria-current=page]'), p = $('#navpill'); if (!a) return;
  p.classList.toggle('go', go);
  p.style.cssText = `width:${a.offsetWidth}px;height:${a.offsetHeight}px;transform:translate(${a.offsetLeft}px,${a.offsetTop}px)`;
}
{ const ro = new ResizeObserver(() => { if (!$('#navpill').getAnimations().length) pillTo(false); }); document.querySelectorAll('nav, nav a').forEach(x => ro.observe(x)); }

const longDate = d => t('longDate', d);
// ---------- datu svaigums: "atjaunoti pirms 2 h", ceļa dati "pirms 7 min" ----------
let roadAt = null; // pēdējā road.json atjaunošana (arī ja dati par veciem, lai rādītu, ka tie nav svaigi)
const rigaYMD = d => d.toLocaleDateString('en-CA', { timeZone: 'Europe/Riga' });
const rigaHM = d => d.toLocaleTimeString(t('locale'), { timeZone: 'Europe/Riga', hour: '2-digit', minute: '2-digit' });
// "šodien 07:17", "vakar 07:15", "14. decembrī 07:16"
function whenTxt(d) {
  const y = rigaYMD(d), now = rigaYMD(new Date()), x = new Date(y + 'T12:00:00');
  const day = y === now ? t('today') : y === rigaYMD(new Date(Date.now() - 864e5)) ? t('yesterday') : y.slice(0, 4) === now.slice(0, 4) ? t('shortDate', x) : longDate(x);
  return `${day} ${rigaHM(d)}`;
}
const agoTxt = d => t('ago', Math.max(0, Math.floor((Date.now() - d) / 60e3))) ?? whenTxt(d);
const ckanDate = s => s ? new Date(/Z|[+-]\d\d:?\d\d$/.test(s) ? s : s + 'Z') : null; // data.gov.lv laiks ir UTC bez "Z"
function renderFresh() {
  if (!N) return;
  $('#feedinfo').textContent = N.built ? t('feedFresh', agoTxt(new Date(N.built)), dayDate(N.days - 1)) : t('feedinfo', dayDate(1), dayDate(N.days - 1));
  footSrc();
}
function footSrc() {
  if (!ST) return;
  const built = ST.built_at ? new Date(ST.built_at) : new Date(ST.built + 'T12:00:00');
  $('#footsrc').innerHTML = t('footSrc', `<a href="${esc(ST.source)}">data.gov.lv</a>` + (ST.rail_source ? `, <a href="https://www.vivi.lv/">vivi.lv</a>` : ''), ST.built_at ? agoTxt(built) : longDate(built), roadAt && agoTxt(roadAt));
  // Vivi datu kopas data.gov.lv izmaiņu laiks netiek rādīts: tur mainās tikai apraksts (2025. g. februāris), saraksta zip vivi.lv — biežāk
  const m = ckanDate(ST.modified);
  $('#freshul').innerHTML = [t('freshBus', ST.built_at ? whenTxt(built) : longDate(built), m && whenTxt(m)), ST.rail_source ? t('freshRail') : '', t('freshRoad', roadAt && whenTxt(roadAt)), t('freshPos')].filter(Boolean).map(x => `<li>${x}</li>`).join('');
  $('#fresh').hidden = false;
}
// šaurā ekrānā pēc meklēšanas rezultāti ir zem formas: aizritina līdz tiem un pārliek fokusu uz virsrakstu
// fokuss uz rezultātu virsrakstu (piem., pēc pārejas no citas sadaļas), lai tas nepazūd uz <body>
function focusOut() {
  const h = $('#out h2') || $('#out .ct');
  if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); h.scrollIntoView({ block: 'nearest' }); }
}
// platā ekrānā: ja rezultātu virsraksts ir zem redzamās daļas, ieritina to skatā un pārliek fokusu
function revealWide() {
  const h = $('#out h2') || $('#out .ct');
  if (!h || h.getBoundingClientRect().top < innerHeight - 120) return;
  h.style.scrollMarginTop = '12px';
  h.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  h.tabIndex = -1; h.focus({ preventScroll: true });
}
function reveal() {
  if (!matchMedia('(max-width: 900px)').matches) return false;
  const out = $('#out'), h = out.querySelector('h2') || out.querySelector('.ct');
  out.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
  return true;
}

// ---------- atrašanās vieta ----------
let fromTouched = false, locState = null;
function nearestStop(la, lo) {
  const kx = 111.32 * Math.cos(la * Math.PI / 180);
  let b = -1, bd = Infinity;
  for (let i = 0; i < E.nS; i++) {
    if (!E.wk[i]) continue; // tikai pieturas, kurās tiešām kursē autobusi
    const dx = (E.lon[i] - lo) * kx, dy = (E.lat[i] - la) * 110.57, d = dx * dx + dy * dy;
    if (d < bd) { bd = d; b = i; }
  }
  return [b, Math.sqrt(bd) * 1000];
}
const distTxt = m => m < 1000 ? `${num(Math.max(10, Math.round(m / 10) * 10))} m` : `${dec(m / 1000, 1)} km`;
function renderLoc() {
  const n = $('#locnote'), st = locState;
  n.textContent = !st ? '' : st.k === 'locNear' ? t('locNear', N.stops.name[st.s], distTxt(st.m)) : st.k === 'locFar' ? t('locFar', num(Math.round(st.m / 1000))) : t(st.k);
}
// auto = klusa noteikšana lapas ielādē (tikai, ja atļauja jau dota)
function locate(auto) {
  const btn = $('#locate');
  if (!navigator.geolocation) { if (!auto) { locState = { k: 'locNone' }; renderLoc(); } return; }
  btn.setAttribute('aria-busy', 'true');
  if (!auto) { locState = { k: 'locBusy' }; renderLoc(); }
  navigator.geolocation.getCurrentPosition(pos => {
    btn.removeAttribute('aria-busy');
    if (auto && fromTouched) return;
    const [s, m] = nearestStop(pos.coords.latitude, pos.coords.longitude);
    if (s < 0 || m > 30000) { locState = { k: 'locFar', m }; renderLoc(); return; }
    store.set('geo', true);
    setPlace('from', places[E.placeOf[s]]); locState = { k: 'locNear', s, m }; renderLoc();
    if (curView === 'reach') runReach(); else if (curView === 'plan') { lastPlan = null; runPlan(); } else if (curView === 'live') liveFrom();
  }, err => {
    btn.removeAttribute('aria-busy');
    if (err.code === 1) store.set('geo', false);
    locState = auto ? null : { k: err.code === 1 ? 'locDenied' : 'locFail' }; renderLoc();
  }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 });
}
async function autoLocate() {
  if (!navigator.geolocation) return;
  let st = null;
  try { st = (await navigator.permissions.query({ name: 'geolocation' })).state; } catch (e) {}
  if (st === 'granted' || (st == null && store.get('geo', false))) locate(true);
}

// ---------- iecienītie maršruti ----------
let favs = store.get('favs', []);
const favList = () => favs.map(f => [findSaved([f[0], f[1]]), findSaved([f[2], f[3]])]);
const favIdx = (a, b) => favList().findIndex(([x, y]) => x === a && y === b);
function renderFavs() {
  const box = $('#favs'), list = favList();
  box.hidden = curView !== 'plan' || !list.some(([a, b]) => a && b);
  box.innerHTML = `<h2 class="favh" id="favh">${t('favTitle')}</h2><ul class="favl" aria-labelledby="favh">${list.map(([a, b], i) => a && b ? `<li class="fav" aria-current="${!!(lastPlan && curView === 'plan' && lastPlan.A === a && lastPlan.B === b)}"><button type="button" class="fgo" data-f="${i}" title="${esc(a.n)} → ${esc(b.n)}">${esc(a.n)} → ${esc(b.n)}</button><button type="button" class="fx" data-fx="${i}" aria-label="${esc(t('favRemove', a.n, b.n))}" title="${esc(t('favRemove', a.n, b.n))}">×</button></li>` : '').join('')}</ul>`;
  box.querySelectorAll('[data-f]').forEach(b => b.onclick = () => {
    const [a, c] = list[+b.dataset.f];
    fromTouched = true; locState = null; renderLoc();
    setPlace('from', a); setPlace('to', c); lastPlan = null; runPlan();
    if (!reveal()) $('#favs .fav[aria-current=true] .fgo')?.focus();
  });
  box.querySelectorAll('[data-fx]').forEach(b => b.onclick = () => {
    const i = +b.dataset.fx;
    favs.splice(i, 1); store.set('favs', favs); renderFavs(); updFavBtn(); status(t('favRemoved'));
    (box.querySelectorAll('.fgo')[Math.min(i, favs.length - 1)] || $('#from')).focus();
  });
}
const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 2.8l2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.2l-5.6 3 1.1-6.3-4.6-4.4 6.3-.9z"/></svg>';
// zvaigznīte ar aria-pressed: nosaukums nemainās ("Iecienītais maršruts"), mainās tikai stāvoklis
const favBtnHTML = txt => `<button type="button" class="btn ghost sm favbtn" id="favbtn" aria-pressed="false" ${txt ? '' : `aria-label="${esc(t('favToggle'))}"`}>${STAR}${txt ? `<span>${t('favToggle')}</span>` : ''}</button>`;
// ---------- brauciena saite: #planotajs?no=…&uz=…&d=…&l=…&v=… ----------
// Meklējums ir aiz "#", tāpēc pārlūks to nesūta serverim. Vietas raksta pēc nosaukuma, jo ID mainās līdz ar datiem;
// "… un apkārtne" nosaukums atkarīgs no valodas, tāpēc tai ir autoostas nosaukums un atzīme (noa/uza).
const SHARE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4M8 7.5 12 3.5l4 4M6 11.5H5a1 1 0 0 0-1 1V19a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-6.5a1 1 0 0 0-1-1h-1"/></svg>';
let linkOn = false; // adresi maina tikai pēc lietotāja darbības, nevis pēc sākuma piemēra
function linkHash() {
  const { A, B, q, js } = lastPlan, u = new URLSearchParams(), j = js[selJ];
  for (const [k, p] of [['no', A], ['uz', B]]) {
    u.set(k, p.ext ? p.base : p.n);
    if (p.ext) u.set(k + 'a', '1');
    else if (p.h && places.filter(x => !x.ext && x.n === p.n).length > 1) u.set(k + 'h', p.h);
  }
  u.set('d', isoLocal(dayDate(q.day))); u.set('l', hhmm(q.mode === 'arr' ? q.tA : q.t0));
  if (q.mode === 'arr') u.set('tm', 'arr');
  if (q.via) u.set('via', q.via);
  if (q.radius !== 500) u.set('walk', q.radius);
  if (q.minChange !== 5) u.set('chg', q.minChange);
  if (j) u.set('v', `${j.dep}-${j.arr}`);
  return '#planotajs?' + u.toString().replace(/%3A/g, ':');
}
const setLink = () => { if (linkOn && curView === 'plan' && lastPlan && location.hash !== linkHash()) history.replaceState(history.state, '', linkHash()); };
let linkV = null; // saitē izvēlētais variants
// saites saturs formā; nederīgas vērtības izlaiž. Nezināma vieta paliek laukā kā teksts, un meklēšana to paskaidro
function applyLink() {
  if (!location.hash.startsWith('#planotajs?')) return false;
  const u = new URLSearchParams(location.hash.slice(11));
  if (!u.get('no') || !u.get('uz')) return false;
  for (const [k, id] of [['no', 'from'], ['uz', 'to']]) {
    const n = u.get(k).slice(0, 120), h = u.get(k + 'h'), same = places.filter(p => !p.ext && p.n === n);
    setPlace(id, (u.get(k + 'a') && places.find(p => p.ext && p.base === n)) || same.find(p => p.h === h) || same[0] || null);
    if (!sel[id]) $('#' + id).value = n;
  }
  if (/^\d{4}-\d\d-\d\d$/.test(u.get('d'))) $('#date').value = u.get('d');
  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(u.get('l'))) $('#time').value = u.get('l');
  const radio = (name, v) => { for (const r of document.querySelectorAll(`input[name=${name}]`)) r.checked = r.value === v; };
  radio('tm', u.get('tm') === 'arr' ? 'arr' : 'dep'); radio('via', ['rail', 'bus'].includes(u.get('via')) ? u.get('via') : 'all');
  for (const [id, d] of [['walk', '500'], ['chg', '5']]) { const s = $('#' + id), v = u.get(id) || d; s.value = [...s.options].some(o => o.value === v) ? v : d; }
  linkV = u.get('v'); linkOn = true; fromTouched = true; arrAuto = null; setTimeLabel(); dtNote();
  return true;
}
const shareBtnHTML = () => `<button type="button" class="btn ghost sm sharebtn">${SHARE}<span>${t('share')}</span></button>`;
// atver saitē norādīto variantu; ja to atrada ar "agrākus/vēlākus", pagarina sarakstu, līdz tas ir klāt
function openLinked(v) {
  linkV = null;
  const { js } = lastPlan, dep = parseInt(v, 10), at = () => js.findIndex(j => `${j.dep}-${j.arr}` === v);
  for (let n = 0; n < 8 && js.length && at() < 0; n++) {
    const dir = dep > Math.max(...js.map(j => j.dep)) ? 'later' : dep < Math.min(...js.map(j => j.dep)) ? 'earlier' : null;
    if (!dir || !extendTrips(dir)) break;
  }
  if (at() >= 0) selJ = at();
}
// telefonā atver sistēmas kopīgošanas logu, datorā nokopē saiti
async function share(b) {
  const { A, B, q, js } = lastPlan, j = js[selJ], url = location.origin + location.pathname + linkHash();
  const text = `${A.n} → ${B.n}, ${t('dLoc', dayDate(q.day + (j ? Math.floor(j.dep / 1440) : 0)))}${j ? `, ${hhmm(((j.dep % 1440) + 1440) % 1440)}–${hhmm(((j.arr % 1440) + 1440) % 1440)}` : ''}`;
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ title: t('title'), text, url }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(url); } catch { prompt(t('shareCopy'), url); return; }
  status(t('shared'));
  let m = b.parentNode.querySelector('.sharemsg');
  if (!m) { m = document.createElement('span'); m.className = 'sharemsg'; m.setAttribute('aria-hidden', 'true'); b.after(m); }
  m.textContent = t('shared'); clearTimeout(m._t); m._t = setTimeout(() => m.remove(), 2500);
}
function updFavBtn() {
  const b = $('#favbtn');
  if (!b || !lastPlan) return;
  const on = favIdx(lastPlan.A, lastPlan.B) >= 0;
  b.setAttribute('aria-pressed', String(on)); b.title = t(on ? 'favDel' : 'favAdd');
}
function bindFavBtn() {
  const b = $('#favbtn');
  if (!b) return;
  updFavBtn();
  b.onclick = () => {
    const { A, B } = lastPlan, i = favIdx(A, B);
    if (i >= 0) favs.splice(i, 1); else favs.unshift([A.n, A.h, B.n, B.h]);
    favs = favs.slice(0, 12); store.set('favs', favs);
    const y0 = b.getBoundingClientRect().top;
    renderFavs(); updFavBtn(); status(t(i >= 0 ? 'favRemoved' : 'favAdded'));
    const dy = b.getBoundingClientRect().top - y0; if (Math.abs(dy) > 1) window.scrollBy(0, dy); // iecienīto rinda virs rezultātiem nedrīkst aizbīdīt pogu no kursora
    let m = b.parentNode.querySelector('.favmsg');
    if (!m) { m = document.createElement('span'); m.className = 'favmsg'; m.setAttribute('aria-hidden', 'true'); b.before(m); }
    m.textContent = t(i >= 0 ? 'favRemovedS' : 'favAddedS'); clearTimeout(m._t); m._t = setTimeout(() => { m.textContent = ''; }, 2500);
  };
}

// ---------- sasniedzamība ----------
const BUCKETS = [60, 120, 180, 300, 480, 840];
function runReach() {
  const A = resolve('from'), q = query(), out = $('#out');
  if (!A) { out.innerHTML = `<p class="msg">${t('pickStart')}</p>`; status(t('pickStart')); return; }
  setPlace('from', A); saveForm();
  if (noDate(q)) return false;
  if (q.day < 0 || q.day >= N.days) { out.innerHTML = `<p class="msg">${t('dateOut')}</p>`; status(t('dateOut')); return; }
  const notes = autoNotes(['from'], [A]);
  const H = +$('#hrs').value;
  const R = E.reach({ ...q, ...ends(A, null), maxT: q.t0 + H * 60 });
  const bestP = new Map();
  for (let i = 0; i < E.nS; i++) if (R.S[i] < E.INF) {
    const p = E.placeOf[i];
    if (!bestP.has(p) || R.S[i] < R.S[bestP.get(p)]) bestP.set(p, i);
  }
  const own = new Set(A.s.map(s => E.placeOf[s]));
  const rows = [...bestP].filter(([p]) => !own.has(p)).map(([p, s]) => ({ p, s, t: R.S[s] - q.t0, km: Math.min(...A.s.map(a => E.dist(a, s))) / 1000 })).filter(r => r.t <= H * 60);
  const bk = [...BUCKETS.filter(b => b < H * 60), H * 60];
  const cnt = bk.map((b, i) => rows.filter(r => r.t <= b && (i === 0 || r.t > bk[i - 1])).length);
  const far = rows.sort((a, b) => b.km - a.km).slice(0, 12);
  // kartes uzrakstiem: tālākās vietas ar biežu satiksmi (pilsētas, ciemi), nevis ielu pieturas
  const lab = rows.filter(r => places[r.p].w >= 60).slice(0, 40);
  reachRes = { A, q, H, S: R.S, journeyTo: R.journeyTo, far, lab };
  status(t('nPlaces', num(rows.length)) + ' ' + t('reachable', H, A.n, t('dLoc', dayDate(q.day)), hm(q.t0), rows.length));
  out.innerHTML = notes.map(n => `<p class="msg">${n}</p>`).join('') + `<div class="panel" style="margin-top:16px"><h2 class="rcount">${t('nPlaces', num(rows.length))}</h2>
    <p class="meta">${t('reachable', H, esc(A.n), t('dLoc', dayDate(q.day)), hm(q.t0), rows.length)}</p>
    <table><thead><tr><th>${t('travelTime')}</th><th class="n">${t('newPlaces')}</th></tr></thead><tbody>${bk.map((b, i) => `<tr><td>${i ? dur(bk[i - 1]) + ' – ' : t('upTo')}${dur(b)}</td><td class="n">${num(cnt[i])}</td></tr>`).join('')}</tbody></table><button type="button" class="btn ghost sm tomap" id="rtomap">${t('showMap')}</button></div>
    <h2 class="h3" style="margin-top:20px">${t('farthest')}</h2>
    <table class="far"><thead><tr><th>${t('place')}</th><th class="n">${t('distance')}</th><th class="n">${t('arrival')}</th><th><span class="sr">${t('actionCol')}</span></th></tr></thead><tbody>${far.map(r => `<tr><td>${esc(places[r.p].n)}<small class="meta">${esc(places[r.p].h)}</small></td><td class="n">${Math.round(r.km)} km</td><td class="n" data-l="${t('arrival').toLowerCase()}">${hm(R.S[r.s])}</td><td><button class="btn ghost sm" data-p="${r.p}" aria-label="${esc(t('routeTo', places[r.p].n))}">${t('routeBtn')}</button></td></tr>`).join('')}</tbody></table>
    <p class="msg">${t('clickMap')}</p>`;
  $('#rtomap').onclick = toMap;
  out.querySelectorAll('[data-p]').forEach(b => b.onclick = () => { setPlace('to', places[+b.dataset.p]); goPlan(); });
  drawMap(); fitStops(A.s.concat(rows.map(r => r.s)));
}

// ---------- autobusi tagad (pēc saraksta, nevis GPS) ----------
// Latvijas laiks neatkarīgi no ierīces laika joslas; ?now=2026-12-09T08:15 ļauj pārbaudīt citu brīdi
const NOW_Q = new URLSearchParams(location.search).get('now'), T_LOAD = Date.now();
const rigaFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Riga', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' }); // izveide ir lēna, tāpēc viena
function rigaNow() {
  let y, mo, d, h, mi, s = 0;
  if (NOW_Q && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(NOW_Q)) [y, mo, d, h, mi] = NOW_Q.match(/\d+/g).map(Number);
  else {
    const p = Object.fromEntries(rigaFmt.formatToParts(new Date()).map(x => [x.type, +x.value]));
    ({ year: y, month: mo, day: d, hour: h, minute: mi, second: s } = p);
  }
  const day = Math.round((Date.UTC(y, mo - 1, d) - Date.UTC(START.getFullYear(), START.getMonth(), START.getDate())) / 864e5);
  return { day, m: h * 60 + mi + s / 60 + (NOW_Q ? (Date.now() - T_LOAD) / 60000 : 0) };
}
// kur reiss ir laikā tt (minūtes no reisa dienas pusnakts): pie pieturas k (f=0) vai daļā f ceļā no k uz k+1
function posOf(T, tt) {
  const n = T.s.length;
  if (tt < T.dep[0] || tt > T.arr[n - 1]) return null;
  for (let k = 0; k < n - 1; k++) {
    if (tt <= T.dep[k]) return { k, f: 0 };
    if (tt < T.arr[k + 1]) return { k, f: (tt - T.dep[k]) / Math.max(1, T.arr[k + 1] - T.dep[k]) };
  }
  return { k: n - 1, f: 0 };
}
const posXY = (T, p) => { const a = T.s[p.k], b = T.s[Math.min(p.k + 1, T.s.length - 1)]; return [SX[a] + (SX[b] - SX[a]) * p.f, SY[a] + (SY[b] - SY[a]) * p.f]; };
// teksts "kur tagad": stāv pieturā vai brauc uz nākamo; sh = cik minūšu atņemt, lai laiks būtu šodienas pulksteņa laiks
function whereTxt(T, p, sh) {
  const n = T.s.length, k2 = Math.min(p.k + 1, n - 1);
  return p.f === 0
    ? t('liveAtStop', esc(N.stops.name[T.s[p.k]]), hm(T.dep[p.k] - sh))
    : t('liveBetween', esc(N.stops.name[T.s[p.k]]), esc(N.stops.name[T.s[k2]]), hm(T.arr[k2] - sh));
}
const live = { list: [], at: null, sel: null, q: '' };
function computeLive() {
  const now = rigaNow(), out = [], seen = new Set();
  for (const o of [0, 1]) { // šodienas reisi un vakardienas reisi, kas vēl brauc pēc pusnakts
    const dd = now.day - o, tt = now.m + o * 1440;
    if (dd < 0 || dd >= N.days) continue;
    E.trips.forEach((T, ti) => {
      if (!E.masks[T.m][dd]) return;
      const p = posOf(T, tt);
      if (!p) return;
      // datos viens reiss mēdz būt divos variantos (atšķiras viena pietura): rāda vienu autobusu
      const n = T.s.length, id = `${T.r}:${dd}:${T.dep[0]}:${T.s[0]}:${T.s[n - 1]}`;
      if (seen.has(id)) return;
      seen.add(id);
      const [x, y] = posXY(T, p);
      out.push({ key: ti + ':' + dd, ti, sh: o * 1440, x, y, ...p });
    });
  }
  live.list = out; live.at = now;
}
const busTxt = b => { const R = N.routes[E.trips[b.ti].r]; return norm(`${rNum(R)} ${R[1]}`).replace(/[-–—]/g, ' '); };
function liveShown() {
  const q = norm(live.q.trim()).replace(/[-–—]/g, ' ').replace(/\s+/g, ' ');
  return q ? live.list.filter(b => busTxt(b).includes(q)) : live.list;
}
// cik autobusu rādīt sarakstā (šaurā ekrānā mazāk, lai karte nav tālu lejā); "Rādīt vēl" pieliek klāt
const liveStart = () => matchMedia('(max-width: 900px)').matches ? 10 : 30;
function runLive() {
  const out = $('#out');
  computeLive();
  live.limit = liveStart();
  out.innerHTML = `<div class="panel livep" style="margin-top:16px"><h2 class="rcount" id="lcount"></h2><p class="meta" id="lat"></p>
    <details class="how"><summary>${t('liveHow')}</summary><p>${t('liveNote')}</p></details><p class="meta roadn" id="lroad" hidden></p><p class="meta" id="ltraf" hidden></p>
    <div class="f"><div><label for="lq">${t('liveFilter')}</label><input id="lq" type="search" spellcheck="false" autocomplete="off" placeholder="${esc(t('liveFilterPh'))}" value="${esc(live.q)}"></div></div>
    <p class="meta" id="lsort" style="margin:8px 0 0"></p><p class="msg" id="lended" role="status" hidden></p>
    <button type="button" class="btn ghost sm tomap" id="ltomap">${t('showMap')}</button></div>
    <ul class="blist" id="blist" aria-labelledby="lcount"></ul><div class="bmore"><p class="msg" id="bmore"></p><button type="button" class="btn ghost sm" id="bmorebtn" hidden>${t('liveMoreBtn')}</button></div>`;
  let ft = 0;
  $('#lq').addEventListener('input', e => { live.q = e.target.value; live.limit = liveStart(); renderLiveList(); clearTimeout(ft); ft = setTimeout(fitLive, 400); });
  $('#ltomap').onclick = toMap;
  $('#bmorebtn').onclick = () => {
    const n = $('#blist').children.length;
    live.limit += 20; renderLiveList();
    $('#blist').children[n]?.querySelector('.bbtn')?.focus();
  };
  renderLiveHead(); renderLiveRoad(); renderLiveList();
  status(t('liveCount', num(live.list.length)) + '. ' + t('liveNote'));
  if (live.sel && live.list.some(b => b.key === live.sel)) fitStops([...E.trips[+live.sel.split(':')[0]].s]); else fitLive();
}
// mainīta vieta "No": pārkārto sarakstu un pietuvina karti
function liveFrom() { const A = resolve('from'); if (A) { setPlace('from', A); saveForm(); } live.limit = liveStart(); renderLiveList(); fitLive(); }
// karte rāda to pašu, ko saraksts: vietu "No" un sarakstā redzamos autobusus
function fitLive() {
  const A = resolve('from'), pts = (live.rows || []).map(b => [b.x, b.y]);
  if (A) pts.push([SX[A.s[0]], SY[A.s[0]]]);
  if (!pts.length) return fitAll();
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const m = 3; // km rezerve, lai viens autobuss nav pašā malā
  fitBox(x0 - m, y0 - m, x1 + m, y1 + m, 40);
}
// "Atbilst N no M" un virsraksts vienmēr no vieniem un tiem pašiem datiem (arī, ja sarakstu tobrīd nepārkārto)
function updLiveSort() {
  const el = $('#lsort');
  if (!el) return;
  el.textContent = [live.q.trim() ? plain(t('liveMatch', num(liveShown().length), num(live.list.length))) : '', resolve('from') ? '' : t('liveByRoute')].filter(Boolean).join(' ');
  el.hidden = !el.textContent;
  const e = $('#lended'); if (e) { e.hidden = !live.ended; e.textContent = live.ended || ''; }
}
function renderLiveHead() {
  $('#lcount').textContent = live.at.day < 0 || live.at.day >= N.days ? t('liveOut') : (r => t('liveCount', num(live.list.length), num(live.list.length - r), num(r)))(live.list.reduce((a, b) => a + (N.routes[E.trips[b.ti].r][3] === 2), 0));
  $('#lat').textContent = t('liveAt', plain(hm(Math.floor(live.at.m) % 1440)));
}
function renderLiveList() {
  const ul = $('#blist');
  if (!ul) return;
  live.listAt = Date.now();
  const A = resolve('from'), f0 = A && A.s[0], sh = liveShown();
  if (f0 != null) for (const b of sh) b.km = Math.hypot(b.x - SX[f0], b.y - SY[f0]);
  const rn = b => rNum(N.routes[E.trips[b.ti].r]);
  const sorted = [...sh].sort(f0 != null ? (a, b) => a.km - b.km : (a, b) => rn(a).localeCompare(rn(b), 'lv', { numeric: true }));
  let rows = sorted.slice(0, live.limit);
  const s = live.sel && sorted.find(b => b.key === live.sel);
  if (s && !rows.includes(s)) rows = [s, ...rows.slice(0, live.limit - 1)];
  live.rows = rows;
  updLiveSort();
  ul.innerHTML = rows.map(b => {
    const T = E.trips[b.ti], R = N.routes[T.r], on = b.key === live.sel, n = T.s.length, rd = tripRoad(T, b.k, n - 1), sl = tripSlow(T, b.k, n - 1);
    return `<li class="bus" aria-current="${on}"><button type="button" class="bbtn" data-k="${b.key}" aria-expanded="${on}">${rChip(R)}<span class="bn">${esc(R[1])}</span><span class="km">${f0 != null ? (b.km < 1 ? '<1' : num(Math.round(b.km))) + ' km' : ''}</span><span class="meta">${whereTxt(T, b, b.sh)}${rd ? ` · <span class="rbadge">⚠ ${t('roadBadge', condTxt(rd.c))}</span>` : ''}${sl ? ` · <span class="rbadge">⚠ ${t('slowBadge')}</span>` : ''}</span></button>${on ? `<div class="bdet"><p><b>${t('liveTrip', esc(N.stops.name[T.s[0]]), hm(T.dep[0] - b.sh), esc(N.stops.name[T.s[n - 1]]), hm(T.arr[n - 1] - b.sh))}</b></p><p>${esc(N.agencies[R[2]])}</p>${rd ? `<p class="roadw">${roadWarnHTML(T, rd)}</p>` : ''}${sl ? `<p class="roadw">${slowWarnHTML(T, sl)}</p>` : ''}<button type="button" class="btn ghost sm tomap">${t('showMap')}</button></div>` : ''}</li>`;
  }).join('');
  const more = sorted.length > rows.length;
  $('#bmore').textContent = !live.list.length ? (live.at.day < 0 || live.at.day >= N.days ? '' : t('liveNone')) : !sh.length ? t('liveNoMatch') : more ? t('liveMore', rows.length) : '';
  $('#bmorebtn').hidden = !more;
  ul.querySelectorAll('.bbtn').forEach(b => b.onclick = () => selectBus(b.dataset.k, false));
  ul.querySelector('.tomap')?.addEventListener('click', toMap);
}
function selectBus(key, fromMap) {
  live.ended = null;
  live.sel = !fromMap && live.sel === key ? null : key;
  renderLiveList();
  if (!fromMap) $(`#blist .bbtn[data-k="${key}"]`)?.focus();
  if (live.sel && !fromMap) fitStops([...E.trips[+key.split(':')[0]].s]); else drawMap();
}
function tickLive() {
  computeLive(); renderLiveHead();
  // izvēlētais reiss beidzies: paskaidro un atgriež karti pie saraksta, nevis atstāj tukšu kartīti
  if (live.sel && !live.list.some(b => b.key === live.sel)) {
    const T = E.trips[+live.sel.split(':')[0]];
    live.ended = t('liveEnded', rNum(N.routes[T.r]), N.stops.name[T.s[T.s.length - 1]]);
    live.sel = null; renderLiveList(); fitLive(); status(live.ended);
    return;
  }
  updLiveSort();
  // karte atjaunojas ik pēc 5 s; sarakstu pārkārto retāk (30 s) un ne tad, kad lietotājs to lasa (kursors vai fokuss sarakstā)
  const ul = $('#blist');
  if (ul && Date.now() - (live.listAt || 0) >= 30000 && !ul.matches(':hover') && !ul.contains(document.activeElement)) renderLiveList();
  drawMap();
}
// plānotājā: izvēlētā brauciena autobusi, kas pēc saraksta jau ir ceļā un vēl nav aiz izkāpšanas pieturas
function planBuses() {
  const j = curView === 'plan' && lastPlan?.js[selJ];
  if (!j) return [];
  const now = rigaNow(), res = [];
  for (const L of j.legs) if (L.type === 'ride') {
    const T = E.trips[L.trip], sh = (now.day - lastPlan.q.day - L.off) * 1440, p = posOf(T, now.m + sh);
    if (p && p.k < L.k2) { const [x, y] = posXY(T, p); res.push({ ...p, x, y, T, sh }); }
  }
  return res;
}
function updNowLegs() {
  const now = rigaNow(), nowAbs = now.day * 1440 + now.m;
  document.querySelectorAll('#out .when').forEach(el => {
    const d = +el.dataset.at - nowAbs;
    const txt = d < 0 && d > -1440 ? t('gone') : d >= 0 && d < 120 ? t('leavesIn', dur(Math.max(1, Math.ceil(d)))) : '';
    el.hidden = !txt; el.className = 'when' + (d < 0 ? ' gone' : '');
    if (txt) el.textContent = ' · ' + txt;
  });
  document.querySelectorAll('#out .nowl').forEach(el => {
    const T = E.trips[+el.dataset.trip], sd = +el.dataset.sd, sh = (now.day - sd) * 1440, p = posOf(T, now.m + sh);
    const on = p && p.k < +el.dataset.k2;
    el.hidden = !on;
    if (on) el.innerHTML = t('nowLeg', whereTxt(T, p, sh));
  });
}
// virziens uz nākamo pieturu (radiāni ekrāna koordinātās) vai null galapunktā
const busAng = (T, p) => { if (p.k >= T.s.length - 1) return null; const a = T.s[p.k], b = T.s[p.k + 1]; return Math.atan2(SY[b] - SY[a], SX[b] - SX[a]); };
// autobuss kartē: dzeltens kvadrāts (atšķiras no apaļajiem sākuma/galapunkta marķieriem); izvēlētais — ar ikonu un virziena bultiņu
function drawBus(x, y, big, ang) {
  const sz = big ? 20 : Math.max(7, Math.min(11, 5 + view.sc * 0.9)), h = sz / 2;
  if (big && ang != null) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    ctx.beginPath(); ctx.moveTo(h + 13, 0); ctx.lineTo(h + 3, -7); ctx.lineTo(h + 3, 7); ctx.closePath();
    ctx.fillStyle = '#ffb81c'; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = '#151a24'; ctx.stroke(); ctx.restore();
  }
  ctx.beginPath(); ctx.roundRect(x - h, y - h, sz, sz, big ? 5 : 2.5);
  ctx.fillStyle = '#ffb81c'; ctx.fill(); ctx.lineWidth = big ? 2 : 1.2; ctx.strokeStyle = '#151a24'; ctx.stroke();
  if (big) {
    ctx.fillStyle = '#0f3f8c'; ctx.beginPath(); ctx.roundRect(x - 6, y - 6, 12, 10, 2); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillRect(x - 4.5, y - 4.5, 9, 3.5);
    ctx.fillStyle = '#0f3f8c'; ctx.fillRect(x - 5, y + 4, 2.5, 2.5); ctx.fillRect(x + 2.5, y + 4, 2.5, 2.5);
  }
}
// attālinātā kartē tuvus autobusus apvieno aplī ar skaitu (citādi Rīgā un ap autoostām ir oranža kaudze);
// grupē ekrāna pikseļos, tāpēc, pietuvinot karti, grupas izjūk; gandrīz ielu līmenī vairs negrupē
const CLU_R = 22, CLU_OFF = 160;
let busClu = [], cluKeys = new Set();
const cluRad = n => n === 1 ? 6 : Math.min(20, 9 + 2.2 * Math.log2(n));
function clusterBuses(list) {
  busClu = []; cluKeys = new Set();
  if (view.sc >= CLU_OFF) return list;
  const seeds = [], G = new Map(), R2 = CLU_R * CLU_R;
  // pastāvīga secība, lai grupas nelēkā, kad autobusi ik pēc 5 s pavirzās
  for (const b of [...list].sort((a, c) => a.key < c.key ? -1 : a.key > c.key ? 1 : 0)) {
    const x = px(b.x), y = py(b.y);
    if (x < -CLU_R || y < -CLU_R || x > W + CLU_R || y > H + CLU_R) continue; // ārpus kartes
    const gx = Math.floor(x / CLU_R), gy = Math.floor(y / CLU_R);
    let best = null, bd = R2;
    for (let i = gx - 1; i <= gx + 1; i++) for (let k = gy - 1; k <= gy + 1; k++) for (const s of G.get(i * 1e5 + k) || []) { const d = (s.x - x) ** 2 + (s.y - y) ** 2; if (d < bd) { bd = d; best = s; } }
    if (best) best.m.push(b);
    else { const s = { x, y, m: [b] }, key = gx * 1e5 + gy; seeds.push(s); (G.get(key) || G.set(key, []).get(key)).push(s); }
  }
  // grupas centrs = vidējais; apļi, kas pārklājas (Rīgā tādu daudz), apvieno, līdz neviens nepārklājas
  const rad = cluRad;
  let gs = seeds.map(s => { let sx = 0, sy = 0; for (const b of s.m) { sx += px(b.x); sy += py(b.y); } return { x: sx / s.m.length, y: sy / s.m.length, m: s.m }; });
  for (let again = true; again;) {
    again = false;
    for (let i = 0; i < gs.length; i++) for (let k = i + 1; k < gs.length; k++) {
      const a = gs[i], c = gs[k], ra = rad(a.m.length), rc = rad(c.m.length);
      if ((a.x - c.x) ** 2 + (a.y - c.y) ** 2 >= (ra + rc + 2) ** 2) continue;
      const na = a.m.length, nc = c.m.length;
      gs[i] = { x: (a.x * na + c.x * nc) / (na + nc), y: (a.y * na + c.y * nc) / (na + nc), m: a.m.concat(c.m) };
      gs.splice(k, 1); k = i; again = true; // palielinātais aplis var pārklāt citus — pārbauda vēlreiz
    }
  }
  const single = [];
  for (const g of gs) {
    if (g.m.length === 1) { single.push(g.m[0]); continue; }
    for (const b of g.m) cluKeys.add(b.key);
    busClu.push({ x: g.x, y: g.y, n: g.m.length, m: g.m, r: rad(g.m.length) });
  }
  return single;
}
function drawClu(c) {
  ctx.beginPath(); ctx.arc(c.x, c.y, c.r, 0, 7);
  ctx.fillStyle = '#ffb81c'; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = '#151a24'; ctx.stroke();
  ctx.fillStyle = '#151a24'; ctx.font = `700 ${c.n >= 100 ? 11 : 12}px Inter, system-ui, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(c.n), c.x, c.y + 0.5); ctx.textBaseline = 'alphabetic';
}
const cluAt = (mx, my, pad) => busClu.find(c => (c.x - mx) ** 2 + (c.y - my) ** 2 <= (c.r + pad) ** 2);
function cluTip(c) {
  const r = c.m.reduce((a, b) => a + (N.routes[E.trips[b.ti].r][3] === 2), 0);
  const nums = [...new Set(c.m.map(b => rNum(N.routes[E.trips[b.ti].r])))].sort((a, b) => a.localeCompare(b, 'lv', { numeric: true }));
  return `<b>${esc(t('cluTip', num(c.n - r), num(r)))}</b><br><span class="meta">${esc(nums.slice(0, 8).join(', ') + (nums.length > 8 ? ', …' : ''))}<br>${esc(t('cluZoom'))}</span>`;
}
// klikšķis uz grupas: pietuvina tā, lai tās autobusi izklīst (vismaz 2,5 reizes)
function zoomClu(c) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const b of c.m) { x0 = Math.min(x0, b.x); x1 = Math.max(x1, b.x); y0 = Math.min(y0, b.y); y1 = Math.max(y1, b.y); }
  const fit = Math.min(W * 0.5 / Math.max(x1 - x0, 0.05), H * 0.5 / Math.max(y1 - y0, 0.05));
  view.sc = Math.min(320, Math.max(view.sc * 2.5, Math.min(fit, view.sc * 8)));
  view.cx = (x0 + x1) / 2; view.cy = (y0 + y1) / 2; view.user = true; drawMap();
}
function nearestBus(mx, my, maxd) {
  let b = null, bd = maxd * maxd;
  const keys = live.q.trim() ? new Set(liveShown().map(x => x.key)) : null;
  for (const x of live.list) { if ((keys && !keys.has(x.key)) || cluKeys.has(x.key)) continue; const dx = px(x.x) - mx, dy = py(x.y) - my, d = dx * dx + dy * dy; if (d < bd) { bd = d; b = x; } }
  return b;
}

// ---------- slikts ceļa stāvoklis (LVC ceļu uzturētāju ziņojumi caur transportdata.gov.lv, CC0) ----------
// road.json katras ~15 min atjauno GitHub Actions (road_data.py) zarā road-data; lokāli — data/road.json
const ROAD_URL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) ? 'data/road.json' : 'https://raw.githubusercontent.com/astracirule/latvijas-autobusi/road-data/road.json';
const ROAD_NEAR = 0.4; // km: pietura skaitās uz posma, ja ir tuvāk par 400 m
let ROAD = null;
function prepRoad(R) {
  const KXr = 111.32 * Math.cos(56.9 * Math.PI / 180), KYr = 110.57;
  const items = R.items.map(it => {
    const xs = [], ys = [];
    for (let i = 0; i < it.p.length; i += 2) { xs.push((it.p[i + 1] / 1e5 - 24.1) * KXr); ys.push(-(it.p[i] / 1e5 - 56.9) * KYr); }
    const cum = [0];
    for (let j = 1; j < xs.length; j++) cum.push(cum[j - 1] + Math.hypot(xs[j] - xs[j - 1], ys[j] - ys[j - 1]));
    return { c: it.c, xs, ys, cum };
  }).filter(it => it.xs.length);
  // posmu nogriežņu režģis (1 km šūnas), lai ātri atrastu pieturām tuvos posmus
  const G = new Map(), key = (x, y) => x * 100000 + y;
  items.forEach((it, ii) => {
    for (let j = 0; j < it.xs.length; j++) {
      const j2 = Math.min(j + 1, it.xs.length - 1);
      const gx0 = Math.floor(Math.min(it.xs[j], it.xs[j2]) - ROAD_NEAR), gx1 = Math.floor(Math.max(it.xs[j], it.xs[j2]) + ROAD_NEAR);
      const gy0 = Math.floor(Math.min(it.ys[j], it.ys[j2]) - ROAD_NEAR), gy1 = Math.floor(Math.max(it.ys[j], it.ys[j2]) + ROAD_NEAR);
      for (let gx = gx0; gx <= gx1; gx++) for (let gy = gy0; gy <= gy1; gy++) { const k = key(gx, gy); (G.get(k) || G.set(k, []).get(k)).push(ii, j); }
    }
  });
  // near[s] = Map(posms -> attālums gar posmu, km), ja pietura ir tuvāk par ROAD_NEAR
  const near = new Array(E.nS).fill(null);
  for (let s = 0; s < E.nS; s++) {
    if (!E.wk[s]) continue;
    const c = G.get(key(Math.floor(SX[s]), Math.floor(SY[s])));
    if (!c) continue;
    const best = new Map();
    for (let q = 0; q < c.length; q += 2) {
      const it = items[c[q]], j = c[q + 1], j2 = Math.min(j + 1, it.xs.length - 1);
      const ax = it.xs[j], ay = it.ys[j], dx = it.xs[j2] - ax, dy = it.ys[j2] - ay, L2 = dx * dx + dy * dy;
      const u = L2 ? Math.max(0, Math.min(1, ((SX[s] - ax) * dx + (SY[s] - ay) * dy) / L2)) : 0;
      const d = Math.hypot(SX[s] - ax - u * dx, SY[s] - ay - u * dy);
      if (d <= ROAD_NEAR && (!best.has(c[q]) || d < best.get(c[q])[0])) best.set(c[q], [d, it.cum[j] + u * Math.sqrt(L2)]);
    }
    if (best.size) near[s] = new Map([...best].map(([i, v]) => [i, v[1]]));
  }
  ROAD = { items, near, updated: new Date(R.updated) };
}
// vai reisa posms no pieturas k1 līdz k2 iet pa ziņoto ceļa posmu: abas blakus pieturas ir pie tā paša posma
// un attālums starp tām gar posmu atbilst attālumam starp pieturām (tā krustojums neskaitās kā brauciens pa ceļu)
function tripRoad(T, k1, k2) {
  if (!ROAD) return null;
  const runs = [], cs = new Set();
  let run = null;
  for (let k = k1; k < k2; k++) {
    const sa = T.s[k], sb = T.s[k + 1], p = ROAD.near[sa], q = ROAD.near[sb];
    let hit = false;
    if (p && q) {
      const dAB = Math.hypot(SX[sa] - SX[sb], SY[sa] - SY[sb]);
      for (const [i, al] of p) if (q.has(i) && Math.abs(q.get(i) - al) >= 0.5 * dAB - 0.05) { hit = true; for (const c of ROAD.items[i].c) cs.add(c); }
    }
    if (hit) { if (run && run.b === k) run.b = k + 1; else runs.push(run = { a: k, b: k + 1 }); }
  }
  if (!runs.length) return null;
  const len = r => { let m = 0; for (let k = r.a; k < r.b; k++) m += Math.hypot(SX[T.s[k]] - SX[T.s[k + 1]], SY[T.s[k]] - SY[T.s[k + 1]]); return m; };
  const main = runs.reduce((x, y) => len(y) > len(x) ? y : x);
  return { a: main.a, b: main.b, more: runs.length - 1, c: [...cs] };
}
const condTxt = cs => {
  const s = new Set(cs);
  if (s.has('ice') || s.has('blackIce')) s.delete('icyPatches');
  if (s.has('blackIce')) s.delete('ice');
  const tx = [...new Set([...s].map(c => t('roadC')[c] || t('roadC').other))];
  return tx.filter(a => !tx.some(b => b !== a && b.includes(a))).join(', ');
};
const roadWarnHTML = (T, r) => `⚠ ${t('roadWarn', condTxt(r.c), esc(N.stops.name[T.s[r.a]]), esc(N.stops.name[T.s[r.b]]), r.more)}`;
const roadTime = () => ROAD.updated.toLocaleTimeString(t('locale'), { timeZone: 'Europe/Riga', hour: '2-digit', minute: '2-digit' });
// ceļa stāvoklis ir "tagad" dati: rāda braucieniem, kas jau ir ceļā vai sākas 6 h laikā; satiksmes ātrumu — 2 h laikā
const ROAD_AHEAD = 360, TRAF_AHEAD = 120;
const legSoon = (at, ahead) => { const n = rigaNow(), d = at - (n.day * 1440 + n.m); return d > -240 && d < ahead; };
function updRoadLegs() {
  // atzīme arī aizvērtās kartītes galvenē, lai variantus var salīdzināt
  document.querySelectorAll('#out [data-roadj]').forEach(el => {
    const j = lastPlan?.js[+el.dataset.roadj], cs = [];
    let slow = false;
    if (j) for (const L of j.legs) if (L.type === 'ride') {
      const T = E.trips[L.trip], at = lastPlan.q.day * 1440 + L.dep;
      const r = legSoon(at, ROAD_AHEAD) && tripRoad(T, L.k1, L.k2); if (r) cs.push(...r.c);
      if (legSoon(at, TRAF_AHEAD) && tripSlow(T, L.k1, L.k2)) slow = true;
    }
    el.hidden = !cs.length && !slow;
    if (!el.hidden) el.textContent = '⚠ ' + [cs.length ? condTxt(cs) : '', slow ? t('slowBadge') : ''].filter(Boolean).join(', ');
  });
  document.querySelectorAll('#out .roadw').forEach(el => {
    const T = E.trips[+el.dataset.trip], at = +el.dataset.at;
    const r = legSoon(at, ROAD_AHEAD) && tripRoad(T, +el.dataset.k1, +el.dataset.k2), sl = legSoon(at, TRAF_AHEAD) && tripSlow(T, +el.dataset.k1, +el.dataset.k2);
    el.hidden = !r && !sl;
    if (!el.hidden) el.innerHTML = [r ? roadWarnHTML(T, r) : '', sl ? slowWarnHTML(T, sl) : ''].filter(Boolean).join('<br>');
  });
}
function renderLiveRoad() {
  const el = $('#lroad');
  if (!el) return;
  el.hidden = !ROAD || !ROAD.items.length;
  if (ROAD) el.textContent = t('roadNote', num(ROAD.items.length), roadTime());
  const tr = $('#ltraf');
  if (!tr) return;
  tr.hidden = !TRAF;
  if (TRAF) tr.textContent = TRAF.slow.length ? t('trafNoteSlow', num(TRAF.slow.length), num(TRAF.items.length), trafTime()) : t('trafNote', num(TRAF.items.length), trafTime());
}
async function loadRoad() {
  try {
    const r = await fetch(ROAD_URL, { cache: 'no-cache' });
    if (!r.ok) return;
    const R = await r.json();
    roadAt = new Date(R.updated); footSrc();
    // ja atjaunošana apstājusies (vecāki par 3 h), vecus brīdinājumus nerāda
    if (Date.now() - new Date(R.updated) > 3 * 3600e3) { ROAD = null; return; }
    prepRoad(R);
  } catch (e) { return; }
  if (curView === 'live') { renderLiveRoad(); if (!$('#blist')?.contains(document.activeElement)) renderLiveList(); }
  if (curView === 'plan') updRoadLegs();
  drawMap();
}
function drawRoad(thin) {
  if (!ROAD || (curView !== 'plan' && curView !== 'live')) return false;
  const lw = thin ? 2.5 : Math.max(2.5, Math.min(5, view.sc * 0.8));
  ctx.save(); ctx.setLineDash([lw * 2.2, lw * 1.6]); ctx.lineCap = 'butt'; ctx.lineJoin = 'round'; ctx.lineWidth = lw;
  ctx.strokeStyle = roadCol(); ctx.globalAlpha = 0.95;
  let vis = 0;
  for (const it of ROAD.items) {
    if (!vis && it.xs.some((x, i) => { const X = px(x), Y = py(it.ys[i]); return X > -5 && Y > -5 && X < W + 5 && Y < H + 5; })) vis = 1;
    ctx.beginPath();
    if (it.xs.length === 1) { ctx.arc(px(it.xs[0]), py(it.ys[0]), 4, 0, 7); ctx.stroke(); continue; }
    it.xs.forEach((x, i) => i ? ctx.lineTo(px(x), py(it.ys[i])) : ctx.moveTo(px(x), py(it.ys[i])));
    ctx.stroke();
  }
  ctx.restore();
  return vis > 0; // leģendai: vai kāds posms ir redzams kartē
}
const roadCol = () => col.dark ? '#e39bff' : '#8a2be2';
const roadLegHTML = () => `<span class="rline dash" style="--c:${roadCol()}"></span>${t('roadLegend')}`;

// ---------- satiksmes skaitītāji (LVC, ātrums un apjoms pa minūtēm caur transportdata.gov.lv, CC0) ----------
// traffic.json tajā pašā road-data zarā (traffic_data.py); "lēni" = pēdējo 5 min ātrums būtiski zem šī punkta stundas mediānas
const TRAF_URL = ROAD_URL.replace('road.json', 'traffic.json');
const TRAF_NEAR = 0.5; // km: skaitītājs skaitās uz reisa posma, ja ir tik tuvu taisnei starp divām blakus pieturām
let TRAF = null;
const trafCol = c => c.slow ? '#e5484d' : c.v == null ? col.mut : col.dark ? '#46c07a' : '#1f8a4c';
async function loadTraffic() {
  try {
    const r = await fetch(TRAF_URL, { cache: 'no-cache' });
    if (!r.ok) { TRAF = null; return; }
    const D = await r.json();
    // mērījumi vecāki par 1 h vairs nav "tagad"
    if (Date.now() - new Date(D.measured) > 3600e3) { TRAF = null; return; }
    const KXr = 111.32 * Math.cos(56.9 * Math.PI / 180), KYr = 110.57;
    const items = D.items.map(c => ({ ...c, x: (c.lo - 24.1) * KXr, y: -(c.la - 56.9) * KYr }));
    TRAF = { items, slow: items.filter(c => c.slow), at: new Date(D.measured) };
  } catch (e) { return; }
  if (curView === 'live') { renderLiveRoad(); if (!$('#blist')?.contains(document.activeElement)) renderLiveList(); }
  if (curView === 'plan') updRoadLegs();
  drawMap();
}
const trafTime = () => TRAF.at.toLocaleTimeString(t('locale'), { timeZone: 'Europe/Riga', hour: '2-digit', minute: '2-digit' });
// lēnākais "lēnais" skaitītājs, garām kuram reiss brauc posmā no pieturas k1 līdz k2
function tripSlow(T, k1, k2) {
  if (!TRAF || !TRAF.slow.length) return null;
  let best = null;
  for (let k = k1; k < k2; k++) {
    const a = T.s[k], b = T.s[k + 1], ax = SX[a], ay = SY[a], dx = SX[b] - ax, dy = SY[b] - ay, L2 = dx * dx + dy * dy;
    for (const c of TRAF.slow) {
      const u = L2 ? ((c.x - ax) * dx + (c.y - ay) * dy) / L2 : 0;
      if (u < -0.05 || u > 1.05) continue;
      const uu = Math.max(0, Math.min(1, u));
      if (Math.hypot(c.x - ax - uu * dx, c.y - ay - uu * dy) <= TRAF_NEAR && (!best || c.v / c.vh < best.c.v / best.c.vh)) best = { c, k };
    }
  }
  return best;
}
const slowWarnHTML = (T, s) => `⚠ ${t('slowWarn', esc(N.stops.name[T.s[s.k]]), esc(N.stops.name[T.s[s.k + 1]]), num(s.c.v), num(s.c.vh))}`;
const trafTip = c => `<b>${t('trafTitle')}</b><br><span class="meta">${c.v == null ? t('trafQuiet') : t('trafSpeed', num(c.v), c.vh ? num(c.vh) : '')}${' · ' + t('trafFlow', num(c.q))} · ${t('trafAt', trafTime())}</span>${c.slow ? `<br><b style="color:#e5484d">${t('trafSlow')}</b>` : ''}`;
function nearestTraf(mx, my, maxd) {
  if (!TRAF) return null;
  let b = null, bd = maxd * maxd;
  for (const c of TRAF.items) { const dx = px(c.x) - mx, dy = py(c.y) - my, d = dx * dx + dy * dy; if (d < bd) { bd = d; b = c; } }
  return b;
}
// skaitītāji kartē: rombi; "Šobrīd" — visi (krāsa pēc ātruma), plānotājā — tikai lēnie
// part: 'calm' — tikai nelēnie, 'slow' — tikai lēnie (skatā Šobrīd zaļos zīmē zem autobusu grupām, sarkanos virs)
function drawTraffic(part) {
  if (!TRAF || (curView !== 'plan' && curView !== 'live')) return 0;
  const list = curView === 'live' ? TRAF.items : TRAF.slow, h = curView === 'live' ? 5 : 6.5;
  let n = 0;
  for (const c of list) {
    if ((part === 'calm' && c.slow) || (part === 'slow' && !c.slow)) continue;
    const x = px(c.x), y = py(c.y);
    if (x < -10 || y < -10 || x > W + 10 || y > H + 10) continue;
    ctx.beginPath(); ctx.moveTo(x, y - h); ctx.lineTo(x + h, y); ctx.lineTo(x, y + h); ctx.lineTo(x - h, y); ctx.closePath();
    ctx.fillStyle = trafCol(c); ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = col.bg; ctx.stroke(); n++;
  }
  return n; // leģendai: cik skaitītāju redzami
}
// skatā Šobrīd zaļais un sarkanais atsevišķi, un tikai tie, kas kartē redzami
const trafLegHTML = (calm, slow) => curView === 'live'
  ? [calm ? `<div><span class="tdia" style="background:${col.dark ? '#46c07a' : '#1f8a4c'}"></span>${t('trafLegend')}</div>` : '', slow ? `<div><span class="tdia" style="background:#e5484d"></span>${t('trafLegSlow')}</div>` : ''].join('')
  : `<div><span class="tdia" style="background:#e5484d"></span>${t('trafLegSlowPlan')}</div>`;

// ---------- karte ----------
const cv = $('#map'), ctx = cv.getContext('2d');
const KX = 111.32 * Math.cos(56.9 * Math.PI / 180), KY = 110.57;
let SX, SY, view = { cx: 0, cy: 0, sc: 1 }, W = 0, H = 0, DPR = 1, col = {};
const CITIES = [['Rīga', 56.949, 24.105, 1], ['Daugavpils', 55.874, 26.536, 1], ['Liepāja', 56.505, 21.011, 1], ['Jelgava', 56.65, 23.724, 1], ['Ventspils', 57.389, 21.564, 1], ['Rēzekne', 56.51, 27.333, 1], ['Valmiera', 57.538, 25.426, 1], ['Jēkabpils', 56.499, 25.857, 1], ['Cēsis', 57.312, 25.271, 2], ['Kuldīga', 56.968, 21.968, 2], ['Madona', 56.853, 26.217, 2], ['Alūksne', 57.424, 27.047, 2], ['Talsi', 57.244, 22.588, 2], ['Saldus', 56.664, 22.488, 2], ['Bauska', 56.408, 24.193, 2], ['Krāslava', 55.895, 27.168, 2], ['Ludza', 56.546, 27.719, 2], ['Gulbene', 57.177, 26.752, 2], ['Valka', 57.775, 26.019, 2], ['Balvi', 57.131, 27.265, 2], ['Limbaži', 57.513, 24.713, 2], ['Tukums', 56.967, 23.155, 2], ['Preiļi', 56.294, 26.725, 2], ['Aizkraukle', 56.605, 25.255, 2], ['Dobele', 56.625, 23.279, 2], ['Sigulda', 57.152, 24.853, 2], ['Ogre', 56.816, 24.604, 2]];
const probe = document.createElement('i');
probe.style.display = 'none'; document.body.append(probe);
function readCol() {
  for (const k of ['dot', 'route', 'train', 'walk', 'acc', 'ink', 'bg', 'card', 'mut']) { probe.style.color = `var(--${k})`; col[k] = getComputedStyle(probe).color; }
  const m = col.bg.match(/\d+/g), dark = m && (+m[0] + +m[1] + +m[2]) < 300;
  col.dark = dark;
  col.ramp = dark ? ['#fde725', '#a5db36', '#4ac16d', '#1fa187', '#2a8fb8', '#6a7fd6'] : ['#3b0f70', '#3b4f9e', '#26828e', '#1fa187', '#5ab04a', '#b29a12'];
}
const px = x => W / 2 + (x - view.cx) * view.sc, py = y => H / 2 + (y - view.cy) * view.sc;
// ja karte vēl nav redzama (platums 0), tuvinājumu atliek līdz brīdim, kad tā iegūst izmēru
let pendingFit = null, lastFit = null, hits = [], popStop = -1;
const hitAt = (mx, my, pad) => { for (const h of hits) if (mx >= h.b[0] - pad && mx <= h.b[2] + pad && my >= h.b[1] - pad && my <= h.b[3] + pad) return h.s; return -1; };
function fitBox(x0, y0, x1, y1, pad = 40) {
  if (!W) { pendingFit = [x0, y0, x1, y1, pad]; return; }
  pendingFit = null; lastFit = [x0, y0, x1, y1, pad]; view.user = false;
  const dx = Math.max(x1 - x0, 8), dy = Math.max(y1 - y0, 8);
  const big = pad >= 40, p0 = big && W < 520 ? 18 : pad;
  // labajā pusē pogas, apakšā leģenda: maršruts un tā uzraksti nedrīkst būt zem tām.
  // Leģendas saturs atkarīgs no skata, tāpēc vispirms uzzīmē, tad izmēra leģendu un pogas
  let pr = p0, pb = p0;
  if (big) {
    drawMap();
    const cr = cv.getBoundingClientRect(), lg = $('#mleg'), tl = $('.mtools');
    pr += (tl ? Math.max(0, cr.right - tl.getBoundingClientRect().left) : 54) + 8;
    pb += lg && !lg.hidden ? Math.max(0, cr.bottom - lg.getBoundingClientRect().top) : 0;
    if (H - pb - p0 - 14 < H * 0.45) pb = Math.max(p0, H * 0.55 - p0 - 14); // ļoti zemā kartē leģenda nedrīkst aizņemt visu
  }
  const pl = p0, pt = p0 + (big ? 14 : 0);
  view.sc = Math.min(Math.max((W - pl - pr) / dx, 0.2), Math.max((H - pt - pb) / dy, 0.2), 60);
  view.cx = (x0 + x1) / 2 + (pr - pl) / 2 / view.sc; view.cy = (y0 + y1) / 2 + (pb - pt) / 2 / view.sc; drawMap();
}
function fitStops(list) {
  if (!list.length) return fitAll();
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const s of list) { x0 = Math.min(x0, SX[s]); x1 = Math.max(x1, SX[s]); y0 = Math.min(y0, SY[s]); y1 = Math.max(y1, SY[s]); }
  fitBox(x0, y0, x1, y1, 60);
}
function fitAll() { fitBox(-205, -110, 225, 110, 16); }
function journeyStops(j) {
  const r = [];
  for (const L of j.legs) {
    if (L.type === 'walk') { r.push(L.from, L.to); continue; }
    const T = E.trips[L.trip];
    for (let k = L.k1; k <= L.k2; k++) r.push(T.s[k]);
  }
  return r;
}
function fitJourney() { setLink(); const j = lastPlan?.js[selJ]; if (j) fitStops(journeyStops(j)); else drawMap(); lineStart(); }
function label(text, x, y, opt = {}) {
  ctx.font = `${opt.w || 600} ${opt.size || 13}px Inter, system-ui, sans-serif`;
  ctx.lineWidth = 4; ctx.strokeStyle = col.bg; ctx.lineJoin = 'round'; ctx.fillStyle = opt.color || col.ink;
  ctx.strokeText(text, x, y); ctx.fillText(text, x, y);
}
// ---------- pamatkarte: OpenStreetMap flīzes zem pieturām ----------
// Lapas projekcija ir vienkārša (km no 24,1° E / 56,9° N), OSM — Web Mercator. Katru flīzi ievelk taisnstūrī starp tās
// stūru koordinātām lapas projekcijā: vienas flīzes robežās atšķirība ir ~1 px. Flīzes izbalina, lai maršruti paliek galvenie.
const OSM_URL = (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
let baseOn = store.get('basemap', true), tileRAF = 0;
const tiles = new Map();
const lon2x = (lon, n) => (lon + 180) / 360 * n;
const lat2y = (lat, n) => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n; };
const x2lon = (x, n) => x / n * 360 - 180;
const y2lat = (y, n) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI;
function tile(z, x, y, load) {
  const k = `${z}/${x}/${y}`;
  let t = tiles.get(k);
  if (t) { tiles.delete(k); tiles.set(k, t); return t.ok ? t.img : null; } // pēdējās lietotās paliek kešā
  if (!load) return null;
  const img = new Image();
  t = { img, ok: false };
  img.onload = () => { t.ok = true; if (!tileRAF) tileRAF = requestAnimationFrame(() => { tileRAF = 0; drawMap(); }); };
  img.src = OSM_URL(z, x, y);
  tiles.set(k, t);
  if (tiles.size > 400) tiles.delete(tiles.keys().next().value);
  return null;
}
function drawBase() {
  if (!baseOn) return false;
  // OSM tuvinājums: metri pikselī = 156543·cos(56,9°)/2^z; view.sc — pikseļi kilometrā
  const z = Math.max(5, Math.min(18, Math.round(Math.log2(85.49 * view.sc * (DPR > 1.5 ? 1.4 : 1))))), n = 2 ** z;
  const lonL = (view.cx - W / 2 / view.sc) / KX + 24.1, lonR = (view.cx + W / 2 / view.sc) / KX + 24.1;
  const latT = 56.9 - (view.cy - H / 2 / view.sc) / KY, latB = 56.9 - (view.cy + H / 2 / view.sc) / KY;
  const x0 = Math.floor(lon2x(lonL, n)), x1 = Math.floor(lon2x(lonR, n));
  const y0 = Math.max(0, Math.floor(lat2y(latT, n))), y1 = Math.min(n - 1, Math.floor(lat2y(latB, n)));
  if ((x1 - x0 + 1) * (y1 - y0 + 1) > 150) return false;
  let drawn = 0;
  ctx.save();
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
    const X0 = px((x2lon(tx, n) - 24.1) * KX), X1 = px((x2lon(tx + 1, n) - 24.1) * KX);
    const Y0 = py(-(y2lat(ty, n) - 56.9) * KY), Y1 = py(-(y2lat(ty + 1, n) - 56.9) * KY);
    const w = X1 - X0 + 0.5, h = Y1 - Y0 + 0.5, img = tile(z, tx, ty, true);
    if (img) { ctx.drawImage(img, X0, Y0, w, h); drawn++; continue; }
    // kamēr flīze ielādējas — palielināta daļa no rupjākas, jau ielādētas flīzes
    for (let d = 1; d <= 5 && z - d >= 0; d++) {
      const pa = tile(z - d, tx >> d, ty >> d, false);
      if (!pa) continue;
      const s = 256 >> d;
      ctx.drawImage(pa, (tx & ((1 << d) - 1)) * s, (ty & ((1 << d) - 1)) * s, s, s, X0, Y0, w, h); drawn++; break;
    }
  }
  if (drawn) { ctx.globalAlpha = col.dark ? 0.62 : 0.32; ctx.fillStyle = col.bg; ctx.fillRect(0, 0, W, H); }
  ctx.restore();
  return drawn > 0;
}
function setBase(on) {
  baseOn = on; store.set('basemap', on);
  $('#zbase').setAttribute('aria-pressed', String(on)); $('#osmattr').hidden = !on;
  drawMap();
}
function drawMap() {
  if (!SX || !W) return;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0); ctx.clearRect(0, 0, W, H);
  busClu = []; cluKeys = new Set();
  const shot = line.tick ? line.shot : null, based = shot ? shot.based : drawBase();
  const r = Math.max(1, Math.min(3, view.sc * 0.5));
  const reachMode = curView === 'reach' && reachRes;
  const legend = $('#mleg');
  let stnVis = false; // leģendā "Stacija" tikai tad, ja kāda stacija redzama
  if (reachMode) {
    const { S, q } = reachRes;
    ctx.fillStyle = col.dot;
    for (let i = 0; i < E.nS; i++) if (S[i] >= E.INF) ctx.fillRect(px(SX[i]) - r / 2, py(SY[i]) - r / 2, r, r);
    // tikai izvēlētā laika soļi; krāsas izkliedētas pa visu skalu, lai blakus soļi atšķiras
    const bk = [...BUCKETS.filter(b => b < reachRes.H * 60), reachRes.H * 60], cs = bk.map((_, i) => col.ramp[bk.length < 2 ? 0 : Math.round(i * (col.ramp.length - 1) / (bk.length - 1))]);
    for (let b = bk.length - 1; b >= 0; b--) {
      ctx.fillStyle = cs[b];
      for (let i = 0; i < E.nS; i++) { const t = S[i] - q.t0; if (S[i] < E.INF && t <= bk[b] && (b === 0 || t > bk[b - 1])) { ctx.beginPath(); ctx.arc(px(SX[i]), py(SY[i]), r + 1.2, 0, 7); ctx.fill(); } }
    }
    legend.hidden = false; legend.classList.remove('row');
    legend.innerHTML = `${t('legendReach')}<div class="rsteps">${bk.map((b, i) => `<span><i style="background:${cs[i]}"></i><small>${b / 60}\u00a0h</small></span>`).join('')}</div>`;
  } else {
    legend.hidden = true;
    if (shot) { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(shot.c, 0, 0); ctx.restore(); stnVis = shot.stn; } else {
    ctx.fillStyle = col.dot;
    for (let i = 0; i < E.nS; i++) ctx.fillRect(px(SX[i]) - r / 2, py(SY[i]) - r / 2, r, r);
    // dzelzceļa stacijas — lielāki violeti punkti ar maliņu, lai atšķiras no pieturām
    ctx.fillStyle = col.train; ctx.strokeStyle = col.bg; ctx.lineWidth = 1;
    for (const i of railStops()) {
      const x = px(SX[i]), y = py(SY[i]);
      if (x < -5 || y < -5 || x > W + 5 || y > H + 5) continue;
      ctx.beginPath(); ctx.arc(x, y, r + 1, 0, 7); ctx.fill(); ctx.stroke(); stnVis = true;
    }
    lineKeep(based, stnVis); }
  }
  const hasRoad = drawRoad();
  let nTraf = 0;
  hits = []; // marķieri un uzraksti, kuriem klikšķis/pieskāriens dod priekšroku pār tuvāko pieturu
  const boxes = [], obst = []; // uzrakstu aizņemtie laukumi; punkti (līnijas, marķieri, autobusi), ko pilsētu nosaukumi nedrīkst aizsegt
  const j = curView === 'plan' && lastPlan?.js[selJ];
  const pbz = j ? planBuses() : [];
  for (const b of pbz) obst.push([px(b.x), py(b.y), 14]);
  if (j) {
    const js = journeyStops(j);
    js.forEach((s, i) => { obst.push([px(SX[s]), py(SY[s]), 6]); if (i) obst.push([(px(SX[s]) + px(SX[js[i - 1]])) / 2, (py(SY[s]) + py(SY[js[i - 1]])) / 2, 4]); });
    ctx.lineCap = ctx.lineJoin = 'round';
    // kamēr līnija izbrauc, zem tās bāli redzams viss maršruts, tāpēc nekas nav jāgaida
    const legPts = j.legs.map(L => (L.type === 'walk' ? [L.from, L.to] : [...E.trips[L.trip].s.slice(L.k1, L.k2 + 1)]).map(s => [px(SX[s]), py(SY[s])]));
    const seg = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
    const strokeLegs = left => j.legs.forEach((L, i) => {
      if (left <= 0) return;
      const P = legPts[i], w = L.type === 'walk';
      ctx.setLineDash(w ? [4, 5] : []); ctx.strokeStyle = w ? col.walk : isTrain(L) ? col.train : col.route; ctx.lineWidth = w ? 2.5 : 4;
      ctx.beginPath(); ctx.moveTo(...P[0]);
      for (let k = 1; k < P.length && left > 0; k++) {
        const [ax, ay] = P[k - 1], [bx, by] = P[k], d = seg(P[k - 1], P[k]), f = d > left ? left / d : 1;
        ctx.lineTo(ax + (bx - ax) * f, ay + (by - ay) * f); left -= d;
      }
      ctx.stroke();
    });
    if (line.p < 1) {
      const total = legPts.reduce((n, P) => n + P.reduce((m, p, i) => i ? m + seg(P[i - 1], p) : 0, 0), 0);
      ctx.globalAlpha = .28; strokeLegs(Infinity); ctx.globalAlpha = 1; strokeLegs(total * line.p);
    } else strokeLegs(Infinity);
    ctx.setLineDash([]);
    drawRoad(true); // ziņotie ceļa posmi redzami arī virs maršruta līnijas
    const rides = j.legs.filter(L => L.type === 'ride');
    const pts = [];
    rides.forEach((L, i) => { pts.push([L.from, i === 0 ? 'start' : 'x']); });
    pts.push([j.legs[j.legs.length - 1].to, 'end']);
    if (j.legs[0].type === 'walk') pts[0] = [j.legs[0].from, 'start'];
    ctx.textAlign = 'left';
    for (const [s, t] of pts) {
      const x = px(SX[s]), y = py(SY[s]);
      ctx.beginPath(); ctx.arc(x, y, t === 'x' ? 6 : 8, 0, 7);
      ctx.fillStyle = t === 'x' ? col.card : col.acc; ctx.fill();
      ctx.lineWidth = 3; ctx.strokeStyle = t === 'x' ? col.route : col.bg; ctx.stroke();
      boxes.push([x - 9, y - 9, x + 9, y + 9]); hits.push({ s, b: [x - 10, y - 10, x + 10, y + 10] });
    }
    // uzraksti: vispirms sākums un galapunkts, tad pārsēšanās; uzrakstu, kas pārklātu citu, pārliek otrā pusē vai izlaiž
    const hit = b => boxes.some(o => !(b[2] < o[0] || b[0] > o[2] || b[3] < o[1] || b[1] > o[3]));
    ctx.font = '600 14px Inter, system-ui, sans-serif';
    for (const [s, t] of [...pts.filter(p => p[1] !== 'x'), ...pts.filter(p => p[1] === 'x')]) {
      const x = px(SX[s]), y = py(SY[s]), nm = N.stops.name[s], tw = ctx.measureText(nm).width;
      const R = [x + 10, y - 14, x + 16 + tw, y + 10], L = [x - 16 - tw, y - 14, x - 10, y + 10];
      const prefL = x + 12 + tw > W - 62;
      const opts = prefL ? [L, R] : [R, L];
      const b = opts.find(o => !hit(o) && o[0] >= 2 && o[2] <= W - 2) || (t === 'x' ? null : opts[0]);
      if (!b) continue;
      const left = b === L;
      ctx.textAlign = left ? 'right' : 'left';
      label(nm, left ? x - 12 : x + 12, y + 4, { size: 14 });
      boxes.push(b); hits.push({ s, b });
    }
  }
  if (curView === 'plan') nTraf = drawTraffic(); // lēnie skaitītāji virs maršruta līnijas
  if (curView === 'live' && live.at) {
    for (const b of liveShown()) obst.push([px(b.x), py(b.y), 7]);
    const A = resolve('from'); if (A) { const x = px(SX[A.s[0]]), y = py(SY[A.s[0]]); boxes.push([x - 9, y - 12, x + 16 + A.n.length * 8, y + 9]); }
    const sb = live.sel && live.list.find(b => b.key === live.sel);
    if (sb) { E.trips[sb.ti].s.forEach(s => obst.push([px(SX[s]), py(SY[s]), 5])); obst.push([px(sb.x), py(sb.y - 0), 24]); }
  }
  // "Kur var aizbraukt": tālāko sasniedzamo vietu nosaukumi
  if (reachMode && reachRes.lab) {
    ctx.font = '600 13px Inter, system-ui, sans-serif'; ctx.textAlign = 'left';
    for (const s of reachRes.A.s) boxes.push([px(SX[s]) - 9, py(SY[s]) - 9, px(SX[s]) + 9, py(SY[s]) + 9]);
    { // sākuma vietas nosaukums vienmēr
      const s0 = reachRes.A.s[0], x = px(SX[s0]), y = py(SY[s0]), nm = reachRes.A.base || reachRes.A.n;
      ctx.font = '700 14px Inter, system-ui, sans-serif'; const tw = ctx.measureText(nm).width, left = x + 14 + tw > W - 62;
      const b = left ? [x - 16 - tw, y - 14, x - 10, y + 8] : [x + 10, y - 14, x + 16 + tw, y + 8];
      ctx.textAlign = left ? 'right' : 'left'; label(nm, left ? x - 12 : x + 12, y + 4, { size: 14, w: 700 }); boxes.push(b); hits.push({ s: s0, b });
      ctx.font = '600 13px Inter, system-ui, sans-serif'; ctx.textAlign = 'left';
    }
    let n = 0;
    for (const r of reachRes.lab) {
      if (n >= 6) break;
      const x = px(SX[r.s]), y = py(SY[r.s]), nm = places[r.p].n, tw = ctx.measureText(nm).width;
      const b = [x + 6, y - 13, x + 12 + tw, y + 7], bb = [b[0] - 30, b[1] - 16, b[2] + 30, b[3] + 16];
      if (b[0] < 2 || b[2] > W - 62 || b[1] < 2 || b[3] > H - 2 || boxes.some(o => !(bb[2] < o[0] || bb[0] > o[2] || bb[3] < o[1] || bb[1] > o[3]))) continue;
      boxes.push(b); hits.push({ s: r.s, b: [x - 8, b[1], b[2], b[3]] }); label(nm, x + 8, y + 3, { size: 13 }); n++;
    }
  }
  // pilsētu nosaukumi: ne virs maršruta, marķieriem un autobusiem (ar pamatkarti tos rāda OSM)
  ctx.textAlign = 'center';
  if (!based) for (const [n, la, lo, tier] of CITIES) {
    if (tier === 2 && view.sc < 1.6) continue;
    const x = px((lo - 24.1) * KX), y = py(-(la - 56.9) * KY);
    const w = n.length * 7 + 8, b = [x - w / 2, y - 16, x + w / 2, y + 2];
    if (b[0] < 4 || b[2] > W - 4 || b[1] < 2 || b[3] > H - 2 || (b[2] > W - 64 && b[1] < 150)) continue;
    if (boxes.some(o => !(b[2] < o[0] || b[0] > o[2] || b[3] < o[1] || b[1] > o[3]))) continue;
    if (obst.some(([ox, oy, r]) => ox + r > b[0] && ox - r < b[2] && oy + r > b[1] && oy - r < b[3])) continue;
    boxes.push(b); label(n, x, y - 4, { color: col.mut, w: 500, size: 13 });
  }
  // pietuvinātā kartē pieturu nosaukumi (vispirms tās, kur atiet vairāk autobusu), lai var orientēties
  if (view.sc >= 6) {
    const minW = view.sc >= 20 ? 1 : view.sc >= 12 ? 20 : 80, cand = [];
    for (let i = 0; i < E.nS; i++) { if (E.wk[i] < minW) continue; const x = px(SX[i]), y = py(SY[i]); if (x > 4 && y > 14 && x < W - 70 && y < H - 4) cand.push(i); }
    cand.sort((a, b) => E.isRail[b] - E.isRail[a] || E.wk[b] - E.wk[a]); // stacijas vispirms
    ctx.font = '500 11px Inter, system-ui, sans-serif'; ctx.textAlign = 'left';
    let n = 0, seen = new Set();
    for (const i of cand) {
      if (n >= 40) break;
      const nm = N.stops.name[i];
      if (seen.has(nm)) continue;
      const x = px(SX[i]), y = py(SY[i]), tw = ctx.measureText(nm).width, b = [x + 4, y - 11, x + 9 + tw, y + 4];
      if (b[2] > W - 4 || boxes.some(o => !(b[2] < o[0] || b[0] > o[2] || b[3] < o[1] || b[1] > o[3]))) continue;
      boxes.push(b); hits.push({ s: i, b: [x - 6, b[1], b[2], b[3]] }); seen.add(nm);
      label(nm, x + 6, y + 3, { size: 11, w: 500, color: col.mut }); ctx.font = '500 11px Inter, system-ui, sans-serif'; n++;
    }
  }
  if (curView === 'reach' && reachRes) {
    for (const s of reachRes.A.s) { const x = px(SX[s]), y = py(SY[s]); ctx.beginPath(); ctx.arc(x, y, 8, 0, 7); ctx.fillStyle = col.acc; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = col.bg; ctx.stroke(); }
  }
  // autobusi pēc saraksta
  if (j) {
    const pb = pbz;
    for (const b of pb) drawBus(px(b.x), py(b.y), true, busAng(b.T, b));
    // leģenda plānotājā, ja kartē ir kas vairāk par pašu maršrutu
    const jTr = j.legs.some(isTrain);
    // leģendā tikai tas, kas nav pašsaprotams: maršruta līniju skaidro, ja blakus ir vilciena posms vai kas cits
    if (pb.length || hasRoad || nTraf || jTr) setLeg([`<div><span class="rline" style="background:${col.route}"></span>${t(jTr ? 'legBusLine' : 'legRoute')}</div>`, jTr ? `<div><span class="rline" style="background:${col.train}"></span>${t('legTrain')}</div>` : '', pb.length ? `<div><span class="bdot"></span>${t('legBus')}</div>` : '', hasRoad ? `<div>${roadLegHTML()}</div>` : '', nTraf ? trafLegHTML() : '', stnVis ? STN_LEG() : '']);
    else setLeg([stnVis ? STN_LEG() : '']);
  } else if (curView === 'plan') setLeg([hasRoad ? `<div>${roadLegHTML()}</div>` : '', nTraf ? trafLegHTML() : '', stnVis ? STN_LEG() : '']);
  if (curView === 'live' && live.at) {
    const selB = live.sel && live.list.find(b => b.key === live.sel);
    if (selB) {
      const T = E.trips[selB.ti];
      ctx.setLineDash([]); ctx.lineCap = ctx.lineJoin = 'round'; ctx.strokeStyle = col.route; ctx.lineWidth = 3; ctx.beginPath();
      T.s.forEach((s, k) => k ? ctx.lineTo(px(SX[s]), py(SY[s])) : ctx.moveTo(px(SX[s]), py(SY[s]))); ctx.stroke();
      drawRoad(true);
    }
    for (const b of clusterBuses(liveShown().filter(b => b !== selB))) drawBus(px(b.x), py(b.y), false);
    const A = resolve('from');
    // grupu, kas būtu zem vietas "No" marķiera vai nosaukuma (parasti Rīgas lielā grupa), pabīda blakus, lai skaits redzams
    if (A) {
      const ax = px(SX[A.s[0]]), ay = py(SY[A.s[0]]);
      ctx.font = '600 13px Inter, system-ui, sans-serif';
      const lb = [ax - 9, ay - 12, ax + 16 + ctx.measureText(A.n).width, ay + 9];
      const over = (x, y, r) => x + r > lb[0] && x - r < lb[2] && y + r > lb[1] && y - r < lb[3];
      for (const c of [...busClu]) {
        if (!busClu.includes(c) || !over(c.x, c.y, c.r)) continue;
        const d = Math.hypot(c.x - ax, c.y - ay), D = c.r + 11;
        const cand = [d > 0.5 ? [(c.x - ax) / d, (c.y - ay) / d] : null, [-1, 0], [0, -1], [0, 1]].filter(Boolean).map(([ux, uy]) => [ax + ux * D, ay + uy * D]);
        const p = cand.find(([x, y]) => !over(x, y, c.r)) || cand[1];
        c.x = p[0]; c.y = p[1];
        // pabīdītā grupa nedrīkst uzgulties kaimiņiem: tos pievieno tai (vieta paliek pabīdītā)
        for (let i = 0; i < busClu.length; i++) {
          const o = busClu[i];
          if (o === c || (o.x - c.x) ** 2 + (o.y - c.y) ** 2 >= (o.r + c.r + 2) ** 2) continue;
          c.m = c.m.concat(o.m); c.n = c.m.length; c.r = cluRad(c.n); busClu.splice(i, 1); i = -1;
        }
      }
    }
    const nCalm = drawTraffic('calm'); // skaitītāji virs mazajiem autobusiem, bet zem grupām, lai neaizsedz to skaitu
    for (const c of busClu) drawClu(c);
    const nSlow = drawTraffic('slow'); // lēnie virs visa, lai brīdinājums nepazūd
    // vieta "No", no kuras sakārtots saraksts (virs autobusiem, lai to var atrast)
    if (A) {
      const s0 = A.s[0], x = px(SX[s0]), y = py(SY[s0]);
      ctx.beginPath(); ctx.arc(x, y, 7, 0, 7); ctx.fillStyle = col.route; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = col.bg; ctx.stroke();
      ctx.textAlign = 'left'; label(A.n, x + 12, y + 4, { size: 13 });
    }
    if (selB) {
      const x = px(selB.x), y = py(selB.y), nm = rNum(N.routes[E.trips[selB.ti].r]);
      drawBus(x, y, true, busAng(E.trips[selB.ti], selB)); ctx.textAlign = 'center'; label(nm, x, y - 16, { size: 14 });
    }
    setLeg([`<div><span class="bdot"></span>${t('liveLegend')} · ${hm(Math.floor(live.at.m) % 1440)}</div>`, busClu.length ? `<div><span class="bclu">3</span>${t('legClu')}</div>` : '', hasRoad ? `<div>${roadLegHTML()}</div>` : '', trafLegHTML(nCalm, nSlow), stnVis ? STN_LEG() : '']);
  }
  drawPopRing();
}
function drawPopRing() {
  if (popStop < 0 || $('#pop').hidden) return;
  const x = px(SX[popStop]), y = py(SY[popStop]);
  ctx.beginPath(); ctx.arc(x, y, 11, 0, 7); ctx.lineWidth = 3; ctx.strokeStyle = col.ink; ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, 14, 0, 7); ctx.lineWidth = 2; ctx.strokeStyle = col.bg; ctx.stroke();
}
function toMap() {
  $('#mapwrap').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  // fokuss līdzi kartei (citādi tas paliek uz pogas, kas aizritināta ārpus ekrāna)
  const back = $('#ztolist');
  (back && back.offsetParent ? back : $('#map')).focus({ preventScroll: true });
}
// pieturas paskaidrojums kartē: retām vietām maršruts (pēc tā tās atšķir), lielām — tikai atiešanu skaits (viens maršruts maldinātu)
const placeHint = (p, s) => (E.isRail[s] ? t('station') + ' · ' : '') + (p.w >= 150 ? '' : esc(p.h) + ' · ') + t('depsWeek', num(E.wk[s]));
// kartes leģenda kompaktās rindās; tukšu nerāda
function setLeg(items) {
  const lg = $('#mleg'), h = items.filter(Boolean).join('');
  lg.classList.add('row'); lg.hidden = !h; if (h) lg.innerHTML = h;
}
const STN_LEG = () => `<div><span class="sdot"></span>${t('legStation')}</div>`;
function nearest(mx, my, maxd = 12) {
  let b = -1, bd = maxd * maxd;
  for (let i = 0; i < E.nS; i++) { const dx = px(SX[i]) - mx, dy = py(SY[i]) - my, d = dx * dx + dy * dy; if (d < bd) { bd = d; b = i; } }
  return b;
}
function setupMap() {
  SX = Float32Array.from(E.lon, v => (v - 24.1) * KX);
  SY = Float32Array.from(E.lat, v => -(v - 56.9) * KY);
  const fit = () => {
    const W0 = W, H0 = H;
    DPR = window.devicePixelRatio || 1; W = cv.clientWidth; H = cv.clientHeight;
    cv.width = W * DPR; cv.height = H * DPR;
    if (W && pendingFit) { view.init = true; fitBox(...pendingFit); }
    // izmēra maiņa (pagriezts telefons, cits loga izmērs): ietilpina to pašu vēlreiz, ja lietotājs karti nav pārvietojis
    else if (W && lastFit && !view.user && (Math.abs(W - W0) > 30 || Math.abs(H - H0) > 30)) fitBox(...lastFit);
    else if (!view.init && W) { view.init = true; fitAll(); } else drawMap();
  };
  // pirmo reizi karti zīmē nākamajā uzdevumā, lai rezultāti parādās, to negaidot
  const ro = new ResizeObserver(() => { if (W || !cv.clientWidth) fit(); else setTimeout(fit); });
  ro.observe(cv);
  const ptrs = new Map();
  let moved = 0, pinch = 0;
  const tip = $('#mtip'), pop = $('#pop');
  // logs zem punkta vai, ja nepietiek vietas, virs tā; vienmēr kartes robežās
  const placePop = (x, y) => {
    pop.style.left = '0px'; pop.style.top = '0px'; pop.hidden = false;
    const pw = pop.offsetWidth, ph = pop.offsetHeight;
    pop.style.left = Math.max(6, Math.min(x - 20, W - pw - 6)) + 'px';
    pop.style.top = (y + 14 + ph <= H - 6 ? y + 14 : Math.max(6, y - 14 - ph)) + 'px';
  };
  new MutationObserver(() => { if (pop.hidden) popStop = -1; drawMap(); }).observe(pop, { attributes: true, attributeFilter: ['hidden'] });
  const zoomAt = (f, mx, my) => {
    const ns = Math.min(320, Math.max(0.3, view.sc * f)); // līdz ~z15: ar pamatkarti redzamas ielas ap pieturu
    view.cx += (mx - W / 2) / view.sc - (mx - W / 2) / ns; view.cy += (my - H / 2) / view.sc - (my - H / 2) / ns;
    view.sc = ns; view.user = true; drawMap();
  };
  cv.addEventListener('wheel', e => { e.preventDefault(); const r = cv.getBoundingClientRect(); zoomAt(Math.pow(1.0018, -e.deltaY), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
  cv.addEventListener('pointerdown', e => { if (e.pointerType !== 'touch') cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; pinch = 0; pop.hidden = true; });
  cv.addEventListener('pointermove', e => {
    const r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    if (ptrs.has(e.pointerId)) {
      const p = ptrs.get(e.pointerId);
      // skārienekrānā viens pirksts ritina lapu; karti pārvieto un tuvina ar diviem pirkstiem (touch notikumi zemāk)
      if (e.pointerType === 'touch') { moved += Math.abs(e.clientX - p[0]) + Math.abs(e.clientY - p[1]); ptrs.set(e.pointerId, [e.clientX, e.clientY]); return; }
      if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()], d0 = Math.hypot(a[0] - b[0], a[1] - b[1]);
        ptrs.set(e.pointerId, [e.clientX, e.clientY]);
        const [c, d] = [...ptrs.values()], d1 = Math.hypot(c[0] - d[0], c[1] - d[1]);
        if (d0 > 0) zoomAt(d1 / d0, (c[0] + d[0]) / 2 - r.left, (c[1] + d[1]) / 2 - r.top);
        pinch = 1; moved = 99; return;
      }
      const dx = e.clientX - p[0], dy = e.clientY - p[1];
      moved += Math.abs(dx) + Math.abs(dy);
      view.cx -= dx / view.sc; view.cy -= dy / view.sc; view.user = true; ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      tip.hidden = true; drawMap(); return;
    }
    if (e.pointerType !== 'mouse') return;
    const clu = curView === 'live' && cluAt(mx, my, 2);
    if (clu) {
      tip.innerHTML = cluTip(clu); tip.hidden = false; cv.style.cursor = 'zoom-in';
      tip.style.left = Math.min(mx + 14, W - 270) + 'px'; tip.style.top = (my + 14) + 'px';
      return;
    }
    const bus = curView === 'live' && nearestBus(mx, my, 10);
    if (bus) {
      const T = E.trips[bus.ti], R = N.routes[T.r];
      tip.innerHTML = `<b>${esc(rNum(R))} ${esc(R[1])}</b><br><span class="meta">${whereTxt(T, bus, bus.sh)}</span>`;
      tip.hidden = false; cv.style.cursor = 'pointer';
      tip.style.left = Math.min(mx + 14, W - 270) + 'px'; tip.style.top = (my + 14) + 'px';
      return;
    }
    const tc = nearestTraf(mx, my, 9);
    if (tc && (curView === 'live' || (curView === 'plan' && tc.slow))) {
      tip.innerHTML = trafTip(tc); tip.hidden = false; cv.style.cursor = '';
      tip.style.left = Math.min(mx + 14, W - 270) + 'px'; tip.style.top = (my + 14) + 'px';
      return;
    }
    cv.style.cursor = '';
    const s = nearest(mx, my);
    if (s < 0) { tip.hidden = true; return; }
    const p = places[E.placeOf[s]];
    let extra = '';
    if (curView === 'reach' && reachRes && reachRes.S[s] < E.INF) extra = `<br>${t('tipArr', hm(reachRes.S[s]), dur(reachRes.S[s] - reachRes.q.t0))}`;
    tip.innerHTML = `<b>${esc(N.stops.name[s])}</b><br><span class="meta">${placeHint(p, s)}</span>${extra}`;
    tip.hidden = false;
    tip.style.left = Math.min(mx + 14, W - 270) + 'px'; tip.style.top = (my + 14) + 'px';
  });
  const up = e => {
    const wasClick = ptrs.size === 1 && moved < 6 && !pinch;
    ptrs.delete(e.pointerId);
    if (!wasClick) return;
    const r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    if (curView === 'live') {
      const cl = cluAt(mx, my, e.pointerType === 'mouse' ? 2 : 10);
      if (cl) { tip.hidden = true; zoomClu(cl); return; }
      const b = nearestBus(mx, my, e.pointerType === 'mouse' ? 12 : 22);
      if (b) { selectBus(b.key, true); return; }
      const c = e.pointerType !== 'mouse' && nearestTraf(mx, my, 22);
      if (c) { pop.innerHTML = `<button type="button" class="pclose" aria-label="${esc(t('popClose'))}">×</button>` + trafTip(c); pop.querySelector('.pclose').onclick = () => { pop.hidden = true; }; popStop = -1; placePop(mx, my); }
      return;
    }
    const hs = hitAt(mx, my, e.pointerType === 'mouse' ? 2 : 8), s = hs >= 0 ? hs : nearest(mx, my, e.pointerType === 'mouse' ? 12 : 22);
    if (s < 0) return;
    const p = places[E.placeOf[s]];
    pop.innerHTML = `<button type="button" class="pclose" aria-label="${esc(t('popClose'))}" title="${esc(t('popClose'))}">×</button><b>${esc(N.stops.name[s])}</b><br><span class="meta">${placeHint(p, s)}</span><div class="row"><button class="btn sm" data-a="from">${t('fromHere')}</button><button class="btn sm" data-a="to">${t('toHere')}</button></div>`;
    tip.hidden = true; popStop = s; placePop(px(SX[s]), py(SY[s]));
    pop.querySelector('.pclose').onclick = () => { pop.hidden = true; cv.focus({ preventScroll: true }); };
    pop.querySelectorAll('[data-a]').forEach(b => b.onclick = () => {
      pop.hidden = true; setPlace(b.dataset.a, p);
      if (b.dataset.a === 'from') { fromTouched = true; locState = null; renderLoc(); }
      if (b.dataset.a === 'to' && curView === 'reach') goPlan(); else if (curView === 'reach') runReach(); else if (sel.from && sel.to) runPlan();
    });
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', e => { ptrs.delete(e.pointerId); moved = 99; });
  let tPrev = null, hintTimer = 0;
  const tinfo = ts => { const a = ts[0], b = ts[1], r = cv.getBoundingClientRect(); return { x: (a.clientX + b.clientX) / 2 - r.left, y: (a.clientY + b.clientY) / 2 - r.top, d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) }; };
  // "Izmanto divus pirkstus" rāda tikai pirmo reizi (vienu ritināšanu), un ne vairs, ja lietotājs karti jau pārvietojis ar diviem
  const hint = $('#maphint');
  let hintSeen = store.get('hint2f', false), hintOn = false;
  const hintDone = () => { if (!hintSeen) { hintSeen = true; store.set('hint2f', true); } };
  cv.addEventListener('touchstart', e => { if (e.touches.length === 2) { e.preventDefault(); tPrev = tinfo(e.touches); pinch = 1; moved = 99; hint.hidden = true; hintOn = false; hintDone(); } }, { passive: false });
  cv.addEventListener('touchmove', e => {
    if (e.touches.length === 2 && tPrev) {
      e.preventDefault();
      const c = tinfo(e.touches);
      view.cx -= (c.x - tPrev.x) / view.sc; view.cy -= (c.y - tPrev.y) / view.sc; view.user = true;
      if (tPrev.d > 0) zoomAt(c.d / tPrev.d, c.x, c.y); else drawMap();
      tPrev = c;
    } else if (e.touches.length === 1 && (!hintSeen || hintOn)) {
      hintOn = true; hintDone();
      hint.hidden = false; clearTimeout(hintTimer); hintTimer = setTimeout(() => { hint.hidden = true; hintOn = false; }, 2000);
    }
  }, { passive: false });
  cv.addEventListener('touchend', e => { if (e.touches.length < 2) tPrev = null; });
  $('#ztolist').onclick = () => { $('#out').scrollIntoView({ block: 'start' }); const f = $('#out .jc[aria-current=true] .jbtn') || $('#out h2') || $('#from'); if (f.tagName === 'H2') f.tabIndex = -1; f.focus({ preventScroll: true }); };
  cv.addEventListener('pointerleave', () => { tip.hidden = true; });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !pop.hidden) { pop.hidden = true; tip.hidden = true; } });
  $('#zin').onclick = () => zoomAt(1.6, W / 2, H / 2);
  $('#zout').onclick = () => zoomAt(1 / 1.6, W / 2, H / 2);
  $('#zfit').onclick = fitAll;
  $('#zbase').onclick = () => setBase(!baseOn);
  $('#zbase').setAttribute('aria-pressed', String(baseOn)); $('#osmattr').hidden = !baseOn;
}

// ---------- skati ----------
function show(v) {
  const turned = v !== curView;
  curView = v;
  document.querySelectorAll('nav a').forEach(a => a.dataset.v === (v === 'place' ? 'places' : v) ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  const pg = v === 'places' || v === 'place';
  $('#appview').hidden = v === 'stats' || pg; $('#statsview').hidden = v !== 'stats'; $('#placeview').hidden = !pg;
  pillTo(turned);
  if (turned && !calm.matches) $(v === 'stats' ? '#statsview' : pg ? '#placeview' : '#appview>section').animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
  const lv = v === 'live';
  $('#torow').hidden = $('#swap').hidden = v === 'reach' || lv; $('#reachrow').hidden = v !== 'reach'; $('#tmode').hidden = $('#tvia').hidden = v === 'reach' || lv;
  $('#dtrow').hidden = $('#xfer').hidden = $('#go').hidden = $('#dtnote').hidden = $('#opts').hidden = lv; optSum();
  const fl = $('#fromrow label'); fl.dataset.t = lv ? 'lFromLive' : 'lFrom'; fl.textContent = t(fl.dataset.t);
  if (v === 'reach') { $('#ltime').dataset.t = 'lTimeDep'; $('#ltime').textContent = t('lTimeDep'); } else setTimeLabel();
  $('#go').textContent = t(v === 'reach' ? 'goReach' : 'goPlan');
  $('#pop').hidden = true; renderFavs();
  if (v === 'stats') { renderStats(); return; }
  if (v === 'places' || v === 'place') { renderPlaces(v === 'place' ? pv.id : null); return; }
  if (v === 'live') runLive(); else if (v === 'reach') runReach(); else if (lastPlan) renderPlan(); else runPlan();
}
// pāreja uz plānotāju no citas sadaļas: adresi maina bez hashchange (tas pārzīmētu rezultātus un pazaudētu fokusu)
function goPlan(top) {
  history.pushState(null, '', '#planotajs'); lastPlan = null; show('plan');
  if (!reveal()) { if (top) window.scrollTo(0, 0); focusOut(); }
}
// force: pārzīmēt arī to pašu sadaļu (valodas maiņa, starts); citādi popstate+hashchange nepārzīmē divreiz
function route(force) {
  const h = location.hash.slice(1), v = h === 'statistika' ? 'stats' : h === 'sasniedzams' ? 'reach' : h === 'tagad' ? 'live' : h === 'vietas' ? 'places' : h.startsWith('vieta/') ? 'place' : 'plan';
  if (v === 'place') { let id = h.slice(6); try { id = decodeURIComponent(id); } catch { /* nederīgs kods — serveris atbildēs, ka nav atrasts */ } if (force === true || id !== pv.id || curView !== 'place') { pv.id = id; pv.focus = true; window.scrollTo(0, 0); show(v); } return; }
  if (force !== true && v === 'plan' && (!lastPlan || location.hash !== linkHash()) && applyLink()) { lastPlan = null; saveForm(); show(v); return; }
  if (force === true || v !== curView) { show(v); if (v === 'places') focusPv('#pvh0'); }
}
// pēc pārejas uz vietu sarakstu: fokuss virsrakstā (ekrāna lasītājam), lapa augšā; vienai vietai — renderPlace pēc ielādes
function focusPv(sel) { window.scrollTo(0, 0); const h = $(sel); if (h && !h.closest('[hidden]')) h.focus({ preventScroll: true }); }

// ---------- statistika ----------
let statsDone = false, statsMode = 'all'; // statistikas lapā: visi / autobusi (bus) / vilcieni (rail)
function niceMax(v) { const p = Math.pow(10, Math.floor(Math.log10(v || 1))); for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p; return 10 * p; }
// ass solis 1/2/2,5/5×10ⁿ un augšējā robeža, kas dalās ar to
function niceStep(v, n) { const raw = (v || 1) / n, p = Math.pow(10, Math.floor(Math.log10(raw))), st = [1, 2, 2.5, 5, 10].map(m => m * p).find(x => x >= raw); return [st, Math.ceil(v / st) * st]; }
const compact = v => v >= 10000 ? num(Math.round(v / 1000)) + 'K' : num(v);
function lineChart(box, { series, n, xTick, xTip, marks = [] }) {
  const svg = box.querySelector('svg'), tipEl = box.querySelector('.ctip');
  let geo;
  const draw = () => {
    const W = svg.clientWidth, H = svg.clientHeight, small = W < 520;
    if (!W) return; // sadaļa paslēpta
    const L = 48, R = small ? 16 : 90, T = 14, B = 28, iw = W - L - R, ih = H - T - B;
    const max = niceMax(Math.max(...series.flatMap(s => s.vals)));
    const X = i => L + (n === 1 ? 0 : i * iw / (n - 1)), Y = v => T + ih - v / max * ih;
    geo = { X, Y, L, iw, T, ih };
    let g = '';
    for (let k = 0; k <= 4; k++) { const v = max * k / 4, y = Y(v); g += `<line x1="${L}" x2="${L + iw}" y1="${y}" y2="${y}" stroke="var(${k ? '--grid' : '--axis'})"/><text x="${L - 8}" y="${y + 4}" text-anchor="end" font-size="12" fill="var(--mut)">${compact(v)}</text>`; }
    for (let i = 0; i < n; i++) { const t = xTick(i, small); if (t) g += `<text x="${X(i)}" y="${H - 8}" text-anchor="middle" font-size="12" fill="var(--mut)">${esc(t)}</text>`; }
    for (const m of marks) g += `<line x1="${X(m.i)}" x2="${X(m.i)}" y1="${T}" y2="${T + ih}" stroke="var(--axis)"/>${m.label && !small ? `<text x="${X(m.i) + 4}" y="${T + 10}" font-size="12" fill="var(--mut)">${esc(m.label)}</text>` : ''}`;
    for (const s of series) {
      g += `<path d="${s.vals.map((v, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ',' + Y(v).toFixed(1)).join('')}" fill="none" stroke="var(${s.c})" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
      if (!small && series.length > 1 && s.labelAt != null) { const li = s.labelAt ?? n - 1; g += `<text x="${X(li) + 8}" y="${Y(s.vals[li]) + 4 + (s.dy || 0)}" font-size="13" fill="var(--ink)">${esc(s.name)}</text>`; }
    }
    g += `<g class="hov"></g><rect x="${L}" y="${T}" width="${iw}" height="${ih}" fill="transparent"/>`;
    svg.innerHTML = g;
  };
  const ro = new ResizeObserver(draw); ro.observe(svg);
  svg.addEventListener('pointermove', e => {
    if (!geo) return;
    const r = svg.getBoundingClientRect(), mx = e.clientX - r.left;
    const i = Math.max(0, Math.min(n - 1, Math.round((mx - geo.L) / geo.iw * (n - 1))));
    svg.querySelector('.hov').innerHTML = `<line x1="${geo.X(i)}" x2="${geo.X(i)}" y1="${geo.T}" y2="${geo.T + geo.ih}" stroke="var(--mut)"/>` + series.map(s => `<circle cx="${geo.X(i)}" cy="${geo.Y(s.vals[i])}" r="4.5" fill="var(${s.c})" stroke="var(--card)" stroke-width="2"/>`).join('');
    tipEl.innerHTML = `<b>${esc(xTip(i))}</b>` + series.map(s => `<br><i style="display:inline-block;width:10px;height:3px;background:var(${s.c});vertical-align:middle;margin-right:6px"></i>${esc(s.name)}: ${num(s.vals[i])}`).join('');
    tipEl.style.display = 'block';
    tipEl.style.left = Math.min(geo.X(i) + 12, r.width - tipEl.offsetWidth - 4) + 'px'; tipEl.style.top = '8px';
  });
  svg.addEventListener('pointerleave', () => { tipEl.style.display = 'none'; const h = svg.querySelector('.hov'); if (h) h.innerHTML = ''; });
}
function scatter(box, pts, slope) {
  const svg = box.querySelector('svg'), tipEl = box.querySelector('.ctip');
  let geo;
  const draw = () => {
    if (!svg.clientWidth) return; // sadaļa paslēpta
    const W = svg.clientWidth, H = svg.clientHeight, L = 58, R = 30, T = 12, B = 34, iw = W - L - R, ih = H - T - B;
    const [sx, mx] = niceStep(Math.max(...pts.map(p => p.km)), W < 420 ? 3 : 5), [sy, my] = niceStep(Math.max(...pts.map(p => p.eur)), 4);
    const fmt = v => dec(v, Number.isInteger(v) ? 0 : Number.isInteger(v * 10) ? 1 : 2);
    const X = v => L + v / mx * iw, Y = v => T + ih - v / my * ih;
    geo = { X, Y };
    let g = '';
    for (let k = 0, n = Math.round(my / sy); k <= n; k++) { const v = sy * k; g += `<line x1="${L}" x2="${L + iw}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(${k ? '--grid' : '--axis'})"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end" font-size="12" fill="var(--mut)">${lang === 'en' ? '€' + fmt(v) : fmt(v) + ' €'}</text>`; }
    for (let k = 0, n = Math.round(mx / sx); k <= n; k++) { const v = sx * k; g += `<text x="${X(v)}" y="${H - 14}" text-anchor="${k === n ? 'end' : 'middle'}" font-size="12" fill="var(--mut)">${num(v)}${k === n ? ' km' : ''}</text>`; }
    g += pts.map(p => `<circle cx="${X(p.km).toFixed(1)}" cy="${Y(p.eur).toFixed(1)}" r="4" fill="var(--s1)" fill-opacity=".75" stroke="var(--card)" stroke-width="1.5"/>`).join('');
    const ex = Math.min(mx, my / slope) * 0.92;
    g += `<line x1="${X(0)}" y1="${Y(0)}" x2="${X(ex)}" y2="${Y(ex * slope)}" stroke="var(--s2)" stroke-width="2"/><text x="${X(ex) + 6}" y="${Math.max(T + 12, Y(ex * slope) + 4)}" text-anchor="${X(ex) > W - 140 ? 'end' : 'start'}" font-size="13" fill="var(--ink)">${t('avgKm', dec(slope, 3))}</text><g id="sh"></g>`;
    svg.innerHTML = g;
  };
  const ro = new ResizeObserver(draw); ro.observe(svg);
  svg.addEventListener('pointermove', e => {
    if (!geo) return;
    const r = svg.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    let b = null, bd = 400;
    for (const p of pts) { const d = (geo.X(p.km) - x) ** 2 + (geo.Y(p.eur) - y) ** 2; if (d < bd) { bd = d; b = p; } }
    if (!b) { tipEl.style.display = 'none'; svg.querySelector('#sh').innerHTML = ''; return; }
    svg.querySelector('#sh').innerHTML = `<circle cx="${geo.X(b.km)}" cy="${geo.Y(b.eur)}" r="7" fill="var(--s1)" stroke="var(--card)" stroke-width="2"/>`;
    tipEl.innerHTML = `<b>${esc(b.route)}</b><br>${eur(Math.round(b.eur * 100))} · ${num(b.km)} km · ${perKm(dec(b.eur / b.km, 3))}<br>${esc(b.agency)}`;
    tipEl.style.display = 'block';
    tipEl.style.left = Math.max(0, Math.min(geo.X(b.km) + 12, r.width - tipEl.offsetWidth - 4)) + 'px'; tipEl.style.top = Math.max(0, geo.Y(b.eur) - 60) + 'px';
  });
  svg.addEventListener('pointerleave', () => tipEl.style.display = 'none');
}
let densDraw = null;
// atiešanas tipiskā nedēļā katrā pieturā tikai izvēlētajam transportam (visiem — E.wk no build_data.py)
function modeWk(mode) {
  if (mode === 'all') return { wk: E.wk, on: null };
  const wk = new Int32Array(E.nS), on = new Uint8Array(E.nS), w0 = Math.round((new Date(ST.week + 'T00:00:00') - START) / 864e5);
  for (const T of E.trips) {
    if ((N.routes[T.r][3] === 2) !== (mode === 'rail')) continue;
    const M = E.masks[T.m]; let n = 0;
    for (let d = w0; d < w0 + 7 && d < M.length; d++) n += M[d];
    for (let k = 0; k < T.s.length; k++) { on[T.s[k]] = 1; if (k < T.s.length - 1) wk[T.s[k]] += n; }
  }
  return { wk, on };
}
// ---------- apkalpojuma līmenis katrai vietai (backlog 10.1) ----------
// Atiešanas no vietas (visas tās pieturas; viens reiss skaitās vienreiz) tipiskās nedēļas trešdienā, sestdienā un svētdienā.
// Nakts reisi pēc 24:00 pieskaitīti nākamajai dienai. Līmeņi pēc darbdienas atiešanām.
const SV_LV = [['h', 30, '#2166ac', '#4f8fd6'], ['m', 10, '#67a9cf', '#7fb8de'], ['l', 3, '#f4a582', '#f4a582'], ['v', 1, '#d6604d', '#e0705e'], ['n', 0, '#b2182b', '#ff5a6e']];
const svCol = k => SV_LV.find(x => x[0] === k)[col.dark ? 3 : 2];
// statistikas aprēķini no stats_core.js — tie paši, ar kuriem db_data.js aizpilda datubāzi (lapa un MCP rāda vienādus skaitļus)
let SC = null;
const stats = () => SC ||= makeStats(N, E, Math.round((new Date(ST.week + 'T00:00:00') - START) / 864e5));
const serviceLevels = mode => stats().serviceLevels(mode);
// Vietu punktu karte statistikā: rows[{p, s: pietura, ...}], order — atslēgas zīmēšanas secībā (pēdējās virspusē);
// under(g, X, Y) — neobligāts slānis zem punktiem (novadu robežas)
// statistikas kartes: visa Latvija (pēc novadu robežām 443 × 267 km, centrs x 30,5, y 2,2) ar 8 px atstarpi
const fitLV = (w, h) => { const sc = Math.min((w - 16) / 443, (h - 16) / 267); return { X: x => w / 2 + (x - 30.5) * sc, Y: y => h / 2 + (y - 2.2) * sc }; };
let placeDraws = []; // statistikas punktu kartes — pārzīmē, mainot tēmu
function placeMap(c, rows, key, order, colOf, rOf, tipOf, under) {
  const g = c.getContext('2d'), tip = c.parentElement.querySelector('.ctip');
  let pts = [];
  const draw = () => {
    const d = window.devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
    c.width = w * d; c.height = h * d; g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
    const { X, Y } = fitLV(w, h);
    pts = [];
    if (under) under(g, X, Y);
    for (const k of order) {
      g.fillStyle = colOf(k); const r = rOf(k);
      for (const x of rows) if (key(x) === k) { const px_ = X(SX[x.s]), py_ = Y(SY[x.s]); g.beginPath(); g.arc(px_, py_, r, 0, 7); g.fill(); pts.push([px_, py_, x]); }
    }
  };
  new ResizeObserver(draw).observe(c);
  placeDraws = placeDraws.filter(x => x.c.isConnected); placeDraws.push({ c, draw });
  c.addEventListener('pointermove', e => {
    const r = c.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    let b = null, bd = 64;
    for (const [x, y, row] of pts) { const dd = (x - mx) ** 2 + (y - my) ** 2; if (dd <= bd) { bd = dd; b = row; } }
    if (!b) { tip.style.display = 'none'; return; }
    tip.innerHTML = `<b>${esc(places[b.p].n)}</b>${places[b.p].h ? ` <span class="meta">${esc(places[b.p].h)}</span>` : ''}<br>${tipOf(b)}`;
    tip.style.display = 'block'; tip.style.left = Math.min(mx + 12, r.width - tip.offsetWidth - 4) + 'px'; tip.style.top = Math.max(0, my - tip.offsetHeight - 8) + 'px';
  });
  c.addEventListener('pointerleave', () => { tip.style.display = 'none'; });
  return draw;
}
// labi apkalpotās vietas apakšā, vājāk apkalpotās virspusē un lielākas — tās ir svarīgākās
const svcMap = (c, rows) => placeMap(c, rows, x => x.lv, ['h', 'm', 'l', 'v', 'n'], svCol, k => k === 'h' || k === 'm' ? 1.6 : 2.2,
  b => t('svTip', num(b.wd), num(b.sa), num(b.su)));
function svcCard(mode) {
  const { rows, day } = serviceLevels(mode), n = rows.length;
  const by = Object.fromEntries(SV_LV.map(([k]) => [k, rows.filter(r => r.lv === k).length]));
  const weak = by.v + by.n, noWe = rows.filter(r => !r.sa && !r.su).length, mx = Math.max(...Object.values(by), 1);
  const pct = x => n ? Math.round(x / n * 100) : 0;
  const bars = SV_LV.map(([k]) => `<div class="hr"><span><i class="svdot" style="background:${svCol(k)}"></i>${t('svL')[k]}</span><span class="bw" aria-hidden="true"><i style="width:${(by[k] / mx * 100).toFixed(1)}%;background:${svCol(k)}"></i></span><span class="v">${num(by[k])} · ${pct(by[k])}${lang === 'en' ? '' : '\u00a0'}%</span></div>`).join('');
  const html = `<div class="card svc"><h3>${t('svTitle', num(weak), pct(weak))}</h3><p class="c">${t('svDesc', dLabel(day))}</p>
    <div class="svgrid"><div><div class="hb" role="list">${bars}</div><p class="c">${t('svWeekend', num(noWe), pct(noWe))}</p></div>
    <div class="fig svfig"><canvas id="svmap"></canvas><div class="ctip"></div></div></div>
    <details class="more" id="svmore"><summary>${t('svTable')}</summary>
      <div class="f svf"><div><label for="svlv">${t('svShow')}</label><select id="svlv">${SV_LV.map(([k]) => `<option value="${k}"${k === 'v' ? ' selected' : ''}>${t('svL')[k]} (${num(by[k])})</option>`).join('')}</select></div>
      <div><label for="svq">${t('svFind')}</label><input id="svq" type="search" spellcheck="false" autocomplete="off"></div></div>
      <div class="tscroll"><table class="stack"><thead><tr><th>${t('place')}</th><th class="n">${t('thWd')}</th><th class="n">${t('thSa')}</th><th class="n">${t('thSu')}</th><th class="n">${t('thSpan')}</th><th class="n">${t('thGap')}</th></tr></thead><tbody id="svbody"></tbody></table></div>
      <p class="meta" id="svcnt"></p></details></div>`;
  const wire = () => {
    svcMap($('#svmap'), rows);
    const body = $('#svbody'), sel = $('#svlv'), q = $('#svq');
    const fill = () => {
      const qq = norm(q.value.trim()), list = rows.filter(r => r.lv === sel.value && (!qq || norm(places[r.p].n + ' ' + places[r.p].h).includes(qq)))
        .sort((a, b) => a.wd - b.wd || places[a.p].n.localeCompare(places[b.p].n, 'lv'));
      const show = list.slice(0, 200);
      const L = [t('place'), t('thWd'), t('thSa'), t('thSu'), t('thSpan'), t('thGap')].map(esc);
      body.innerHTML = show.map(r => `<tr><td data-l="${L[0]}">${esc(places[r.p].n)}${places[r.p].h ? `<br><small class="meta">${esc(places[r.p].h)}</small>` : ''}</td><td class="n" data-l="${L[1]}">${num(r.wd)}</td><td class="n" data-l="${L[2]}">${num(r.sa)}</td><td class="n" data-l="${L[3]}">${num(r.su)}</td><td class="n" data-l="${L[4]}">${r.first != null ? `${hm(r.first)}–${hm(r.last)}` : '–'}</td><td class="n" data-l="${L[5]}">${r.gap != null ? dur(r.gap) : '–'}</td></tr>`).join('') || `<tr><td colspan="6">${t('svNone')}</td></tr>`;
      $('#svcnt').textContent = list.length > show.length ? t('svMore', num(show.length), num(list.length)) : '';
    };
    sel.onchange = fill; q.oninput = fill; fill();
  };
  return { html, wire, rows, day };
}
// ---------- līdz novada centram līdz 9:00 un atpakaļ pēc 16:00 (backlog 10.2) ----------
// novadu robežas (decodeNovadi — stats_core.js) ielādē tikai statistikas kartītē
let novP = null;
const novadi = () => novP ||= fetchAsset('data/novadi.json').then(r => r.json()).then(decodeNovadi).catch(e => { novP = null; throw e; });
// novadu robežas kā plāna līnija zem punktiem; kopīgās robežas vienā ceļā, tāpēc caurspīdīgums nesummējas
const bounds = T => {
  const P = T.flatMap(m => m.rings.map(a => Float32Array.from(a, (v, i) => i & 1 ? (v - 24.1) * KX : -(v - 56.9) * KY)));
  return (g, X, Y) => {
    g.save(); g.strokeStyle = col.mut; g.globalAlpha = col.dark ? 0.7 : 0.5; g.lineWidth = col.dark ? 0.9 : 0.75; g.lineJoin = 'round'; g.beginPath();
    for (const a of P) { g.moveTo(X(a[1]), Y(a[0])); for (let i = 2; i < a.length; i += 2) g.lineTo(X(a[i + 1]), Y(a[i])); g.closePath(); }
    g.stroke(); g.restore();
  };
};
const CA_LV = [['ok', '#2166ac', '#4f8fd6'], ['out', '#f4a582', '#f4a582'], ['back', '#d6604d', '#e0705e'], ['no', '#b2182b', '#ff5a6e']];
const caCol = k => CA_LV.find(x => x[0] === k)[col.dark ? 2 : 1];
const centreAccess = (...a) => stats().centreAccess(...a);
function caCard(svc, mode) {
  const html = `<div class="card svc" id="cacard"><h3 id="catitle">${t('caCalc')}</h3><p class="c">${t('caDesc', dLabel(svc.day), mode === 'rail')}</p>
    <fieldset class="seg smode catgt"><legend>${t('caTo')}</legend>${['near', 'riga'].map(m => `<label><input type="radio" name="catgt" value="${m}"${m === 'near' ? ' checked' : ''}><span>${t(m === 'near' ? 'caNear' : 'caRiga')}</span></label>`).join('')}</fieldset>
    <div class="svgrid"><div><div class="hb" role="list" id="cabars"></div><p class="c">${t('caNote')}</p></div>
    <div class="fig svfig"><canvas id="camap"></canvas><div class="ctip"></div></div></div>
    <details class="more" id="camore"><summary>${t('svTable')}</summary>
      <div class="f svf"><div><label for="calv">${t('caShow')}</label><select id="calv"></select></div>
      <div><label for="caq">${t('svFind')}</label><input id="caq" type="search" spellcheck="false" autocomplete="off"></div></div>
      <div class="tscroll"><table class="stack"><thead><tr><th>${t('place')}</th><th>${t('thCentre')}</th><th class="n">${t('thLeave')}</th><th class="n">${t('thHome')}</th></tr></thead><tbody id="cabody"></tbody></table></div>
      <p class="meta" id="cacnt"></p></details>
    <details class="more" id="cabyc"><summary>${t('caByC')}</summary><p class="meta">${t('caByCNote')}</p>
      <div class="tscroll"><table class="stack"><thead><tr><th>${t('thMuni')}</th><th class="n">${t('thPlaces')}</th><th class="n">${t('thBad')}</th></tr></thead><tbody id="cacbody"></tbody></table></div></details></div>`;
  const wire = () => {
    const card = $('#cacard');
    let rows = [], redraw = null;
    const pc = (x, n) => `${n ? Math.round(x / n * 100) : 0}${lang === 'en' ? '' : ' '}%`;
    const tip = b => `${esc(b.c)}: ${b.o != null ? t('caLeave', hm(b.o)) : t('caNoLeave')} · ${b.h != null ? t('caHome', hm(b.h)) : t('caNoHome')}`;
    const map = $('#camap');
    const fill = () => {
      const sel = $('#calv'), qq = norm($('#caq').value.trim());
      const list = rows.filter(r => r.k === sel.value && (!qq || norm(places[r.p].n + ' ' + places[r.p].h + ' ' + r.c).includes(qq)))
        .sort((a, b) => a.c.localeCompare(b.c, 'lv') || places[a.p].n.localeCompare(places[b.p].n, 'lv'));
      const show = list.slice(0, 200), L = [t('place'), t('thCentre'), t('thLeave'), t('thHome')].map(esc);
      $('#cabody').innerHTML = show.map(r => `<tr><td data-l="${L[0]}">${esc(places[r.p].n)}${places[r.p].h ? `<br><small class="meta">${esc(places[r.p].h)}</small>` : ''}</td><td data-l="${L[1]}">${esc(r.c)}</td><td class="n" data-l="${L[2]}">${r.o != null ? hm(r.o) : '–'}</td><td class="n" data-l="${L[3]}">${r.h != null ? hm(r.h) : '–'}</td></tr>`).join('') || `<tr><td colspan="4">${t('svNone')}</td></tr>`;
      $('#cacnt').textContent = list.length > show.length ? t('svMore', num(show.length), num(list.length)) : '';
    };
    const run = async toRiga => {
      let T;
      try { T = await novadi(); } catch { if (card.isConnected) $('#catitle').textContent = t('caNoBounds'); return; }
      if (!card.isConnected) return;
      rows = centreAccess(svc.rows, svc.day, mode, toRiga, T);
      const n = rows.length, by = Object.fromEntries(CA_LV.map(([k]) => [k, rows.filter(r => r.k === k).length])), bad = n - by.ok;
      const mx = Math.max(...Object.values(by), 1);
      $('#catitle').textContent = t('caTitle', num(bad), n ? Math.round(bad / n * 100) : 0, toRiga);
      $('#cabars').innerHTML = CA_LV.map(([k]) => `<div class="hr"><span><i class="svdot" style="background:${caCol(k)}"></i>${t('caL')[k]}</span><span class="bw" aria-hidden="true"><i style="width:${(by[k] / mx * 100).toFixed(1)}%;background:${caCol(k)}"></i></span><span class="v">${num(by[k])} · ${pc(by[k], n)}</span></div>`).join('');
      const sel = $('#calv'), cur = sel.value || 'no';
      sel.innerHTML = CA_LV.map(([k]) => `<option value="${k}"${k === cur ? ' selected' : ''}>${t('caL')[k]} (${num(by[k])})</option>`).join('');
      fill();
      $('#cabyc').hidden = toRiga;
      if (!toRiga) {
        const g = {};
        for (const r of rows) { const x = g[r.m] || (g[r.m] = { n: 0, bad: 0, c: r.c }); x.n++; if (r.k !== 'ok') x.bad++; }
        const L = [t('thMuni'), t('thPlaces'), t('thBad')].map(esc);
        $('#cacbody').innerHTML = Object.entries(g).sort((a, b) => b[1].bad / b[1].n - a[1].bad / a[1].n || b[1].bad - a[1].bad)
          .map(([m, x]) => `<tr><td data-l="${L[0]}">${esc(m)}${m !== x.c ? ` <small class="meta">(${esc(x.c)})</small>` : ''}</td><td class="n" data-l="${L[1]}">${num(x.n)}</td><td class="n" data-l="${L[2]}">${num(x.bad)} · ${pc(x.bad, x.n)}</td></tr>`).join('');
      }
      if (redraw) { mapRows.length = 0; mapRows.push(...rows); redraw(); }
      else { mapRows.push(...rows); redraw = placeMap(map, mapRows, x => x.k, ['ok', 'back', 'out', 'no'], caCol, k => k === 'ok' ? 1.6 : 2.2, tip, bounds(T)); }
    };
    const mapRows = [];
    $('#calv').onchange = fill; $('#caq').oninput = fill;
    card.querySelectorAll('input[name=catgt]').forEach(r => r.addEventListener('change', () => {
      $('#catitle').textContent = t('caCalc');
      setTimeout(() => run(r.value === 'riga'), 30);
    }));
    // ~0,5 s aprēķins — pēc tam, kad lapa jau uzzīmēta
    setTimeout(() => run(false), 60);
  };
  return { html, wire };
}
function densityMap(c, mode) {
  const g = c.getContext('2d'), { wk, on } = modeWk(mode), big = mode === 'rail' ? 2 : 1;
  const steps = [[1, 7], [8, 50], [51, 150], [151, 500], [501, 1e9]];
  const draw = () => {
    const d = window.devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
    c.width = w * d; c.height = h * d; g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
    const { X, Y } = fitLV(w, h);
    const ramp = col.dark ? ['#1757ac', '#2370cd', '#338ced', '#84b9f3', '#cce3fd'] : ['#9dc8f7', '#6aabf1', '#338ced', '#1b64be', '#0e3d7e'];
    g.fillStyle = col.dot;
    // citā transporta pieturas — blāvi, lai redzama Latvijas aprises; šī transporta pieturas bez reisiem tajā nedēļā — pelēki
    if (on) { g.globalAlpha = 0.3; for (let i = 0; i < E.nS; i++) if (!on[i]) g.fillRect(X(SX[i]) - 0.5, Y(SY[i]) - 0.5, 1.5, 1.5); g.globalAlpha = 1; }
    for (let i = 0; i < E.nS; i++) if (!wk[i] && (!on || on[i])) g.fillRect(X(SX[i]) - big, Y(SY[i]) - big, 2 * big, 2 * big);
    steps.forEach(([lo, hi], k) => {
      g.fillStyle = ramp[k];
      const r = (1.2 + k * 0.45) * big;
      for (let i = 0; i < E.nS; i++) { const v = wk[i]; if (v >= lo && v <= hi) { g.beginPath(); g.arc(X(SX[i]), Y(SY[i]), r, 0, 7); g.fill(); } }
    });
    $('#dleg').innerHTML = `${t('densLegend')}<div class="ramp">${ramp.map(x => `<span style="background:${x}"></span>`).join('')}</div><div class="rl"><span>1–7</span><span>51–150</span><span>500+</span></div>`;
  };
  densDraw = draw;
  const ro = new ResizeObserver(draw); ro.observe(c);
}
function renderStats() {
  if (statsDone) return;
  if (!ST) { $('#statsview').innerHTML = `<p class="msg">${t('loading')}</p>`; loadStats(); return; }
  statsDone = true;
  const mode = ST.modes ? statsMode : 'all', s = mode === 'all' ? ST : { ...ST, ...ST.modes[mode] }, c = s.counts, wt = s.week_totals, v = $('#statsview');
  s.rare.sort((x, y) => x.name.localeCompare(y.name, 'lv')); // latviešu alfabēta secībā (ā, č, ē… pareizajā vietā)
  const wk0 = new Date(s.week + 'T12:00:00'), wk1 = new Date(wk0); wk1.setDate(wk0.getDate() + 6);
  const wkL = t('weekRange', wk0.getDate(), wk1.getDate(), t('MON')[wk1.getMonth()]);
  const hrs = s.hours, tot = k => hrs[k].reduce((a, b) => a + b, 0);
  const sunPct = Math.round(tot('Svētdiena') / tot('Darbadiena') * 100);
  const peak = hrs.Darbadiena.indexOf(Math.max(...hrs.Darbadiena));
  const pd = s.per_day.slice(1), d0 = 1;
  // svētku dienas pret parastu tās pašas nedēļas dienu (mediāna ±3 nedēļās, bez svētkiem)
  const hol = Object.keys(s.holidays).map(Number).filter(i => i >= d0).sort((a, b) => a - b).map(i => {
    const base = [];
    for (let k = -3; k <= 3; k++) { const x = i + 7 * k; if (k && x >= d0 && x < s.days && !s.holidays[x]) base.push(s.per_day[x]); }
    base.sort((a, b) => a - b);
    const med = base.length ? (base.length % 2 ? base[base.length >> 1] : (base[base.length / 2 - 1] + base[base.length / 2]) / 2) : 0;
    return { i, n: s.per_day[i], pct: med ? Math.round(s.per_day[i] / med * 100) : null, name: t('holidays')[s.holidays[i]] || s.holidays[i] };
  }).filter(h => h.pct != null);
  const hMin = hol.reduce((a, h) => (!a || h.pct < a.pct ? h : a), null);
  const hDev = Math.max(1, ...hol.map(h => Math.abs(100 - h.pct)));
  const rareN = s.dist[0].n + s.dist[1].n + s.dist[2].n;
  const fares = s.fares.filter(f => f.km >= 5 && f.eur > 0), med = fares.reduce((a, f) => a + f.km * f.eur, 0) / fares.reduce((a, f) => a + f.km * f.km, 0);
  const ag = s.agencies.filter(a => a.trips > 0), agMax = Math.max(...ag.map(a => a.trips));
  const top = s.agencies[0];
  const DT = t('dayTypes'), H = ['Darbadiena', 'Sestdiena', 'Svētdiena'];
  const svc = svcCard(mode), ca = caCard(svc, mode);
  const modeSel = ST.modes ?`<fieldset class="seg smode"><legend>${t('smLabel')}</legend>${['all', 'bus', 'rail'].map(m => `<label><input type="radio" name="smode" value="${m}"${m === mode ? ' checked' : ''}><span>${t('sm_' + m)}</span></label>`).join('')}</fieldset>` : '';
  v.innerHTML = `${modeSel}
  <section><h2>${t('sTitle', mode)}</h2>
    <p class="lead">${t('sLead', wkL, num(wt.trips), dec(wt.km / 1e6, 2), dec(s.median_km, 1), s.median_min, mode)}</p></section>
  <div class="tiles">
    <div class="tile"><b>${num(wt.trips)}</b><span>${t('tTrips')}</span></div>
    <div class="tile"><b>${num(c.stops)}</b><span>${t('tStops', num(c.places), mode)}</span></div>
    <div class="tile"><b>${num(c.routes)}</b><span>${t('tRoutes')}</span></div>
    <div class="tile"><b>${num(ag.length)}</b><span>${t('tAgencies', ag.length)}</span></div>
    <div class="tile"><b>${t('tKmVal', dec(wt.km / 1e6, 2))}</b><span>${t('tKm')}</span></div>
    <div class="tile"><b>${dec(wt.speed, 1)} km/h</b><span>${t('tSpeed')}</span></div>
  </div>
  ${svc.html}
  ${ca.html}
  <div class="cgrid">
    <div class="card"><h3>${t('hTitle', sunPct)}</h3><p class="c">${t('hDesc', peak)}</p>
      <div class="lgd"><span><i style="background:var(--s1)"></i>${DT.Darbadiena}</span><span><i style="background:var(--s2)"></i>${DT.Sestdiena}</span><span><i style="background:var(--s3)"></i>${DT.Svētdiena}</span></div>
      <div class="fig" id="fh"><svg></svg><div class="ctip"></div></div>
      <details class="more"><summary>${t('tableLbl')}</summary><div class="scroll"><table><thead><tr><th>${t('thHour')}</th>${H.map(k => `<th class="n">${DT[k]}</th>`).join('')}</tr></thead><tbody>${hrs.Darbadiena.map((_, h) => `<tr><td>${h}:00</td>${H.map(k => `<td class="n">${num(hrs[k][h])}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details></div>
    <div class="card"><h3>${t('dTitle', hMin ? hMin.pct : 100)}</h3>${hMin ? `<p class="c">${t('dDesc', esc(hMin.name), dLabel(hMin.i), num(hMin.n), hMin.pct)}</p>` : ''}
      <div class="hb hol" role="list">${hol.map(h => `<div class="hr" role="listitem"><span>${t('hDay', esc(h.name), dLabel(h.i))}</span><span class="bw" aria-hidden="true"><i${h.pct > 100 ? ' class="up"' : ''} style="width:${(Math.abs(100 - h.pct) / hDev * 100).toFixed(1)}%"></i></span><span class="v">${t('hBar', h.pct, num(h.n), h.n)}</span></div>`).join('')}</div>
      <details class="more" style="margin-top:12px"><summary>${t('dTable')}</summary><div class="tscroll"><table><thead><tr><th>${t('lDate')}</th><th class="n">${t('tripsSeries')}</th><th>${t('thHoliday')}</th></tr></thead><tbody>${pd.map((n, i) => `<tr><td>${dLabel(i + d0)}</td><td class="n">${num(n)}</td><td>${s.holidays[i + d0] ? esc(t('holidays')[s.holidays[i + d0]] || s.holidays[i + d0]) : ''}</td></tr>`).join('')}</tbody></table></div></details></div>
  </div>
  <div class="card"><h3>${t('aTitle', esc(top.name))}</h3><p class="c">${t('aDesc')}</p>
    <div class="hb">${ag.map(a => `<div class="hr"><span>${esc(a.name)}</span><span class="bw" aria-hidden="true"><i style="width:${(a.trips / agMax * 100).toFixed(1)}%"></i></span><span class="v">${num(a.trips)}</span></div>`).join('')}</div>
    <details class="more" style="margin-top:12px"><summary>${t('aTable')}</summary><div class="scroll"><table><thead><tr><th>${t('thAgency')}</th><th class="n">${t('thRoutes')}</th><th class="n">${t('thTripsWk')}</th><th class="n">${t('thKmWk')}</th><th class="n">${t('thStops')}</th></tr></thead><tbody>${s.agencies.map(a => `<tr><td>${esc(a.name)}</td><td class="n">${num(a.routes)}</td><td class="n">${num(a.trips)}</td><td class="n">${num(a.km)}</td><td class="n">${num(a.stops)}</td></tr>`).join('')}</tbody></table></div></details></div>
  <div class="cgrid">
    <div class="card"><h3>${t('mTitle', mode)}</h3><p class="c">${t('mDesc', mode)}</p>
      <div class="fig tall"><canvas id="dens"></canvas><div class="mleg" id="dleg"></div></div></div>
    <div class="card"><h3>${t('xTitle', num(rareN), mode)}</h3><p class="c">${t('xDesc')}</p>
      <div class="fig" id="fdist"><svg></svg><div class="ctip"></div></div></div>
  </div>
  <div class="cgrid">
    <div class="card"><h3>${t('fTitle', dec(med, 3))}</h3><p class="c">${t('fDesc', num(fares.length))}</p>
      <div class="fig" id="fs"><svg></svg><div class="ctip"></div></div>
      <details class="more"><summary>${t('tableLbl')}</summary><div class="tscroll"><table><thead><tr><th>${t('thRoute')}</th><th class="n">${t('thPrice')}</th><th class="n">km</th><th class="n">${t('thPerKm')}</th></tr></thead><tbody>${[...fares].sort((a, b) => b.eur / b.km - a.eur / a.km).map(f => `<tr><td>${esc(f.route)}</td><td class="n">${eur(Math.round(f.eur * 100))}</td><td class="n">${num(f.km)}</td><td class="n">${dec(f.eur / f.km, 3)}</td></tr>`).join('')}</tbody></table></div></details></div>
    <div class="card"><h3>${t('lTitle', dur(s.longest[0].min))}</h3><p class="c">${t('lDesc')}</p>
      <div class="scroll"><table class="stack"><thead><tr><th>${t('thRoute')}</th><th class="n">${t('thDur')}</th><th class="n">km</th><th class="n">${t('thStops')}</th></tr></thead><tbody>${s.longest.map(r => `<tr><td>${esc(r.route)}</td><td class="n">${dur(r.min)}</td><td class="n">${num(r.km)}</td><td class="n">${r.stops}</td></tr>`).join('')}</tbody></table></div></div>
  </div>
  <div class="cgrid">
    <div class="card"><h3>${t('bTitle')}</h3><p class="c">${t('bDesc')}</p>
      <div class="scroll"><table><thead><tr><th>${t('place')}</th><th class="n">${t('thDeps')}</th><th class="n">${t('thStops')}</th></tr></thead><tbody>${s.top_places.map(r => `<tr><td>${esc(r.name)}</td><td class="n">${num(r.deps)}</td><td class="n">${r.stops}</td></tr>`).join('')}</tbody></table></div></div>
    <div class="card"><h3>${t('rTitle')}</h3><p class="c">${t('rDesc', num(s.rare.length))}</p>
      <table class="stack" id="raret"><thead><tr><th>${t('place')}</th><th>${t('thRoute')}</th><th class="n">${t('thWeek')}</th><th><span class="sr">${t('actionCol')}</span></th></tr></thead><tbody>${s.rare.map((r, i) => `<tr${i >= 10 ? ' hidden' : ''}><td>${esc(r.name)}</td><td>${esc(r.hint)}</td><td class="n">${r.deps}</td><td><button class="btn ghost sm" data-r="${i}" aria-label="${esc(t('howToA', r.name))}">${t('howTo')}</button></td></tr>`).join('')}</tbody></table>${s.rare.length > 10 ? `<p><button type="button" class="btn ghost sm" id="rareall" aria-expanded="false" aria-controls="raret">${t('showAll', num(s.rare.length))}</button></p>` : ''}</div>
  </div>
  <p class="src">${t('src', `<a href="${esc(s.source)}">${esc(t('srcName'))}</a>` + (s.rail_source ? `; <a href="${esc(s.rail_source)}">${esc(t('srcRail'))}</a>` : ''), esc(longDate(new Date(s.built + 'T12:00:00'))), wkL)}</p>`;

  lineChart($('#fh'), { n: 24, series: H.map((k, i) => ({ name: DT[k], c: `--s${i + 1}`, vals: hrs[k] })),
    xTick: (i, sm) => i % (sm ? 6 : 3) === 0 ? `${i}:00` : '', xTip: i => `${i}:00–${i}:59` });
  // izkliedes stabiņi
  const fd = $('#fdist'), dsvg = fd.querySelector('svg'), dt = fd.querySelector('.ctip');
  const dd = s.dist.map(x => ({ l: x.label.startsWith('0') ? '0' : x.label.replace('vairāk par ', '>'), n: x.n }));
  const ddraw = () => {
    if (!dsvg.clientWidth) return; // sadaļa paslēpta
    const W = dsvg.clientWidth, Hh = dsvg.clientHeight, L = 44, R = 8, T = 22, B = 30, iw = W - L - R, ih = Hh - T - B;
    const mx = niceMax(Math.max(...dd.map(x => x.n))), bw = iw / dd.length, w = Math.min(24 + (W > 500 ? 16 : 0), bw - 6);
    let g = '';
    for (let k = 0; k <= 4; k++) { const y = T + ih - k / 4 * ih; g += `<line x1="${L}" x2="${L + iw}" y1="${y}" y2="${y}" stroke="var(${k ? '--grid' : '--axis'})"/><text x="${L - 8}" y="${y + 4}" text-anchor="end" font-size="12" fill="var(--mut)">${compact(mx * k / 4)}</text>`; }
    dd.forEach((x, i) => {
      const h = x.n / mx * ih, cx = L + bw * i + bw / 2, y = T + ih - h, r = Math.min(4, h);
      g += `<path d="M${cx - w / 2},${T + ih}V${y + r}q0,-${r} ${r},-${r}H${cx + w / 2 - r}q${r},0 ${r},${r}V${T + ih}Z" fill="var(--s1)" data-i="${i}"/>
        <text x="${cx}" y="${y - 6}" text-anchor="middle" font-size="12" fill="var(--ink)">${num(x.n)}</text><text x="${cx}" y="${Hh - 10}" text-anchor="middle" font-size="12" fill="var(--mut)">${esc(x.l)}</text>
        <rect x="${L + bw * i}" y="${T}" width="${bw}" height="${ih}" fill="transparent" data-i="${i}"/>`;
    });
    dsvg.innerHTML = g;
  };
  new ResizeObserver(ddraw).observe(dsvg);
  dsvg.addEventListener('pointermove', e => { const i = e.target.dataset?.i; if (i == null) { dt.style.display = 'none'; return; } const x = dd[i]; dt.innerHTML = t('distTip', num(x.n), esc(x.l)); dt.style.display = 'block'; const r = dsvg.getBoundingClientRect(); dt.style.left = Math.min(e.clientX - r.left + 10, r.width - dt.offsetWidth) + 'px'; dt.style.top = '0px'; });
  dsvg.addEventListener('pointerleave', () => dt.style.display = 'none');
  scatter($('#fs'), fares, med);
  densityMap($('#dens'), mode);
  svc.wire();
  ca.wire();
  v.querySelectorAll('input[name=smode]').forEach(r => r.addEventListener('change', () => {
    statsMode = r.value; statsDone = false; densDraw = null; renderStats();
    v.querySelector(`input[name=smode][value=${statsMode}]`)?.focus();
  }));
  // grafikiem nosaukums ekrāna lasītājiem: kartītes virsraksts + apraksts
  v.querySelectorAll('.card').forEach(card => {
    const fig = card.querySelector('.fig > svg, .fig > canvas');
    if (!fig) return;
    let lbl = card.querySelector('h3').textContent + '. ' + (card.querySelector('p.c')?.textContent || '');
    if (fig.closest('#fdist')) lbl += ' ' + dd.map(x => `${x.l}: ${num(x.n)}`).join('; ') + '.';
    fig.setAttribute('role', 'img'); fig.setAttribute('aria-label', lbl);
  });
  const ra = $('#rareall');
  if (ra) ra.onclick = () => { const on = ra.getAttribute('aria-expanded') !== 'true'; v.querySelectorAll('#raret tbody tr').forEach((tr, i) => { tr.hidden = !on && i >= 10; }); ra.setAttribute('aria-expanded', String(on)); ra.textContent = on ? t('showFewer') : t('showAll', num(s.rare.length)); if (!on) ra.scrollIntoView({ block: 'nearest' }); else v.querySelectorAll('#raret tbody tr')[10]?.querySelector('button')?.focus(); };
  v.querySelectorAll('[data-r]').forEach(b => b.onclick = () => {
    const r = s.rare[+b.dataset.r], p = places.find(x => x.n === r.name && x.h === r.hint) || places.find(x => x.n === r.name);
    if (p) { setPlace('to', p); goPlan(true); }
  });
}

// ---------- palaišana ----------
function applyLang() {
  document.documentElement.lang = t('htmlLang'); document.title = t('title');
  document.querySelectorAll('[data-t]').forEach(e => { e.textContent = t(e.dataset.t); });
  document.querySelectorAll('[data-tp]').forEach(e => { e.placeholder = t(e.dataset.tp); });
  document.querySelectorAll('[data-ta]').forEach(e => { e.setAttribute('aria-label', t(e.dataset.ta)); if (e.hasAttribute('title')) e.title = t(e.dataset.ta); });
  optSum();
  const b = $('#lang');
  b.textContent = t('switchTo'); b.setAttribute('aria-label', t('switchAria')); b.lang = lang === 'lv' ? 'en' : 'lv';
}
function setLang(l) {
  lang = l; store.set('lang', l); applyLang();
  document.querySelectorAll('.sug').forEach(x => { x.hidden = true; });
  if (!$('#loading').hidden) return; // dati vēl tiek sagatavoti; init() pēc tam uzraksta visu izvēlētajā valodā
  relabel(); setPlace('from', sel.from); setPlace('to', sel.to); renderLoc(); dtNote();
  renderFresh();
  statsDone = false; densDraw = null; $('#statsview').innerHTML = ''; $('#placeview').innerHTML = '';
  route(true);
}
// ---------- vietas no datubāzes (/api → D1): saraksts ar meklēšanu, viena vieta, ziņojumu forma ----------
// Tie paši dati, ko nolasa MCP serveris; ziņojumus pārbauda serveris (api.js), lapa tikai parāda tā paziņojumus.
const api = async (p, init) => {
  const r = await fetch('/api/' + p, init);
  let b = null;
  try { b = await r.json(); } catch { /* ne-JSON atbilde (piem. tīkla kļūda starpniekserverī) */ }
  return { ok: r.ok, status: r.status, b };
};
const apiMsg = b => (b && (lang === 'en' ? b.error : b.kluda)) || t('pvErr');
const Z_TIPI = ['saraksts', 'pietura', 'pieejamiba', 'drosiba', 'cits'], Z_MAX = 500;
const pv = { q: '', novads: '', limenis: '', centrs: '', kartot: 'nosaukums', lapa: 1, rows: [], kopa: 0, req: 0, id: null };
let pvNov = null;
const lvDot = k => k ? `<i class="svdot" style="background:${svCol(k)}"></i>` : '';
const zWhen = s => new Date(s).toLocaleString(t('locale'), { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Riga' });
function renderPlaces(id) {
  const v = $('#placeview');
  if (!v.querySelector('#pvlistv')) {
    v.innerHTML = `<div id="pvlistv"><section><h2 id="pvh0" tabindex="-1">${t('pvTitle')}</h2><p class="lead">${t('pvLead')}</p></section>
      <form class="panel f pvf" id="pvform" role="search" novalidate>
        <div class="pvq"><label for="pvq">${t('pvFind')}</label><input id="pvq" type="search" spellcheck="false" autocomplete="off" placeholder="${esc(t('pvFindPh'))}"></div>
        <div><label for="pvnov">${t('thMuni')}</label><select id="pvnov"><option value="">${t('pvAll')}</option></select></div>
        <div><label for="pvlv">${t('pvLevel')}</label><select id="pvlv"><option value="">${t('pvAll')}</option>${SV_LV.map(([k]) => `<option value="${k}">${t('svL')[k]}</option>`).join('')}</select></div>
        <div><label for="pvca">${t('pvCentre')}</label><select id="pvca"><option value="">${t('pvAll')}</option>${['ok', 'out', 'back', 'no'].map(k => `<option value="${k}">${t('caL')[k]}</option>`).join('')}<option value="centrs">${t('pvInCentre')}</option></select></div>
        <div><label for="pvsort">${t('pvSort')}</label><select id="pvsort">${['nosaukums', 'reisi_daudz', 'reisi_maz'].map(k => `<option value="${k}">${t('pvSortO')[k]}</option>`).join('')}</select></div>
      </form>
      <p class="msg pvcnt" id="pvcnt" role="status" aria-live="polite"></p>
      <ul class="pll" id="pvlist"></ul>
      <p class="pvmore"><button type="button" class="btn ghost" id="pvmore" hidden>${t('pvMore')}</button></p></div>
      <div id="pvone" hidden></div>`;
    const f = { pvq: 'q', pvnov: 'novads', pvlv: 'limenis', pvca: 'centrs', pvsort: 'kartot' };
    for (const [el, k] of Object.entries(f)) $('#' + el).value = pv[k];
    let tmr = 0;
    $('#pvq').addEventListener('input', e => { clearTimeout(tmr); tmr = setTimeout(() => { pv.q = e.target.value.trim(); loadPlaces(true); }, 250); });
    for (const el of ['pvnov', 'pvlv', 'pvca', 'pvsort']) $('#' + el).addEventListener('change', e => { pv[f[el]] = e.target.value; loadPlaces(true); });
    $('#pvform').addEventListener('submit', e => { e.preventDefault(); clearTimeout(tmr); pv.q = $('#pvq').value.trim(); loadPlaces(true); });
    $('#pvmore').onclick = () => { pv.lapa++; loadPlaces(false); };
    (pvNov ||= api('novadi').then(r => r.ok ? r.b.novadi : Promise.reject(r))).then(list => {
      const s = $('#pvnov');
      if (!s) return;
      s.insertAdjacentHTML('beforeend', list.map(n => `<option value="${n.atvk}">${esc(n.nosaukums)}</option>`).join(''));
      s.value = pv.novads;
    }, () => { pvNov = null; });
    pv.rows = [];
  }
  $('#pvlistv').hidden = !!id; $('#pvone').hidden = !id;
  if (id) return renderPlace(id);
  if (!pv.rows.length) loadPlaces(true);
}
async function loadPlaces(reset) {
  if (reset) { pv.lapa = 1; pv.rows = []; }
  const my = ++pv.req, qs = new URLSearchParams(), cnt = $('#pvcnt');
  for (const k of ['q', 'novads', 'limenis', 'centrs']) if (pv[k]) qs.set(k, pv[k]);
  if (pv.kartot !== 'nosaukums') qs.set('kartot', pv.kartot);
  if (pv.lapa > 1) qs.set('lapa', pv.lapa);
  cnt.textContent = t('pvLoading'); cnt.classList.remove('err');
  let r;
  try { r = await api('vietas?' + qs); } catch { r = { ok: false }; }
  if (my !== pv.req || !cnt.isConnected) return;
  if (!r.ok) {
    if (reset) $('#pvlist').innerHTML = '';
    cnt.classList.add('err');
    cnt.innerHTML = `${esc(apiMsg(r.b))} <button type="button" class="linkbtn" id="pvretry">${t('pvRetry')}</button>`;
    $('#pvretry').onclick = () => loadPlaces(reset);
    return;
  }
  pv.kopa = r.b.kopa; pv.rows.push(...r.b.vietas);
  cnt.textContent = pv.kopa ? t('pvCount', num(pv.kopa), num(pv.rows.length)) : t('pvNone');
  const html = r.b.vietas.map(v => `<li><a class="plr" href="#vieta/${encodeURIComponent(v.id)}"><span class="pln"><b>${esc(v.nosaukums)}</b><small class="meta">${esc([v.piebilde, v.novads].filter(Boolean).join(' · '))}</small></span>` +
    `<span class="plv"><span>${lvDot(v.limenis)}${t('pvDeps', num(v.reisi_darbdiena), v.reisi_darbdiena)}</span>${v.zinojumi ? `<small class="meta">${t('pvReports', v.zinojumi)}</small>` : ''}</span></a></li>`).join('');
  if (reset) $('#pvlist').innerHTML = html; else $('#pvlist').insertAdjacentHTML('beforeend', html);
  $('#pvmore').hidden = pv.rows.length >= pv.kopa;
}
async function renderPlace(id) {
  pv.id = id;
  const one = $('#pvone');
  one.innerHTML = `<p class="msg">${t('pvLoading')}</p>`;
  let r;
  try { r = await api('vietas/' + encodeURIComponent(id)); } catch { r = { ok: false }; }
  if (curView !== 'place' || pv.id !== id) return;
  const back = `<p class="pvback"><a href="#vietas" class="linkbtn">← ${t('pvBack')}</a></p>`;
  if (!r.ok) { pv.focus = false; one.innerHTML = `${back}<p class="msg err" role="alert">${esc(apiMsg(r.b))}</p>`; return; }
  const v = r.b.vieta, z = r.b.zinojumi;
  const ca = (k, c, o, h) => k == null ? t('pvNA') : k === 'centrs' ? t('pvIsCentre', esc(c)) :
    `${t('caL')[k]}<small class="meta">${esc(c)}: ${o ? t('caLeave', o) : t('caNoLeave')} · ${h ? t('caHome', h) : t('caNoHome')}</small>`;
  const row = (dt, dd) => `<div><dt>${dt}</dt><dd>${dd}</dd></div>`;
  const pl = places.find(p => p.n === v.nosaukums && (p.h || '') === v.piebilde) || places.find(p => p.n === v.nosaukums);
  one.innerHTML = `${back}<section><h2 id="pvh" tabindex="-1">${esc(v.nosaukums)}</h2><p class="lead">${esc([v.piebilde, v.novads || t('pvAbroad')].filter(Boolean).join(' · '))}</p></section>
    <div class="pvgrid">
      <div class="card"><h3>${t('pvFacts')}</h3><dl class="kv">
        ${row(t('thWd'), v.limenis ? lvDot(v.limenis) + num(v.reisi_darbdiena) : `${num(v.reisi_darbdiena)}<small class="meta">${t('pvOnlyArr')}</small>`)}${row(t('thSa'), num(v.reisi_sestdiena))}${row(t('thSu'), num(v.reisi_svetdiena))}
        ${row(t('pvSpan'), v.pirmais ? `<span class="nw">${v.pirmais}–${v.pedejais}</span>` : '–')}
        ${row(t('pvToCentre'), ca(v.centrs_rezultats, v.centrs, v.centrs_izbraukt, v.centrs_majas))}
        ${row(t('pvToRiga'), ca(v.riga_rezultats, 'Rīga', v.riga_izbraukt, v.riga_majas))}
      </dl><p class="meta pvnote">${t('pvFactsNote')}</p>
      ${pl ? `<button type="button" class="btn" id="pvplan">${t('pvPlan')}</button>` : ''}</div>
      <div class="card"><h3 id="zh">${t('zTitle')}</h3><ul class="zl" id="zlist" aria-labelledby="zh"></ul>
        <form class="f zf" id="zform" novalidate aria-labelledby="znew"><h4 id="znew">${t('zNew')}</h4>
          <div><label for="ztips">${t('zType')}</label><select id="ztips"><option value="">${t('zChoose')}</option>${Z_TIPI.map(k => `<option value="${k}">${t('zT')[k]}</option>`).join('')}</select></div>
          <div><label for="zteksts">${t('zText')}</label><textarea id="zteksts" rows="4"></textarea><p class="meta zcnt" id="zcnt" aria-live="polite"></p></div>
          <input type="checkbox" id="zbot" class="fbhp" tabindex="-1" autocomplete="off" aria-hidden="true">
          <p class="meta zinfo">${t('zNote')}</p>
          <p class="fbst" id="zst" role="status" aria-live="polite"></p>
          <div><button type="submit" class="btn" id="zsend">${t('zSend')}</button></div>
        </form></div>
    </div>`;
  const drawZ = () => { $('#zlist').innerHTML = z.length ? z.map(x => `<li><b>${t('zT')[x.tips] || esc(x.tips)}</b> <small class="meta">${zWhen(x.izveidots)}</small><p>${esc(x.teksts)}</p></li>`).join('') : `<li class="meta">${t('zNone')}</li>`; };
  const txt = $('#zteksts'), cntEl = $('#zcnt'), st = $('#zst');
  const upd = () => { const n = txt.value.trim().length; cntEl.textContent = t('zCount', n, Z_MAX); cntEl.classList.toggle('err', n > Z_MAX); };
  drawZ(); upd(); txt.addEventListener('input', upd);
  if (pv.focus) { pv.focus = false; $('#pvh').focus({ preventScroll: true }); }
  if (pl) $('#pvplan').onclick = () => { setPlace('from', pl); goPlan(true); };
  $('#zform').onsubmit = async e => {
    e.preventDefault();
    fieldErr('ztips'); fieldErr('zteksts'); st.classList.remove('err');
    const btn = $('#zsend'); btn.disabled = true; st.textContent = t('zSending');
    let res;
    try {
      res = await api('zinojumi', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vieta_id: v.id, tips: $('#ztips').value, teksts: txt.value, botcheck: $('#zbot').checked }) });
    } catch { res = { ok: false }; }
    btn.disabled = false;
    if (document.activeElement === document.body) btn.focus({ preventScroll: true }); // izslēgta poga pazaudē fokusu
    if (res.ok) { z.unshift(res.b.zinojums); drawZ(); $('#zform').reset(); upd(); st.textContent = t('zOk'); return; }
    st.classList.add('err');
    if (res.b?.kludas) {
      const other = [];
      for (const k of res.b.kludas) { const fid = { tips: 'ztips', teksts: 'zteksts' }[k.lauks], m = lang === 'en' ? k.error : k.kluda; if (fid) fieldErr(fid, m); else other.push(m); }
      st.textContent = other.join(' ') || t('zFix');
      $('#zform [aria-invalid=true]')?.focus();
    } else st.textContent = apiMsg(res.b);
  };
}

// ---------- ieteikumu forma (Web3Forms nosūta ziņu uz lapas veidotājas e-pastu; atslēga ir publiska, e-pasts lapā neparādās) ----------
const FEEDBACK_KEY = '5b3ea844-557d-47ea-ab41-5759baae8db3';
const IS_LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
function setupFeedback() {
  const dlg = $('#fbdlg'), form = $('#fbform'), st = $('#fbst'), open = $('#fbopen');
  if (!dlg || (!FEEDBACK_KEY && !IS_LOCAL)) return; // bez atslēgas pogu nerāda (lokāli rāda, lai var pārbaudīt izskatu)
  open.hidden = false;
  const say = (k, err) => { st.textContent = k ? t(k) : ''; st.classList.toggle('err', !!err); };
  open.onclick = () => { say(''); fieldErr('fbmsg', null); fieldErr('fbmail', null); dlg.showModal(); $('#fbmsg').focus(); };
  ['fbmsg', 'fbmail'].forEach(id => $('#' + id).addEventListener('input', () => fieldErr(id, null)));
  $('#fbcancel').onclick = () => dlg.close();
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); }); // klikšķis ārpus formas aizver
  dlg.addEventListener('close', () => open.focus());
  form.onsubmit = async e => {
    e.preventDefault();
    const msg = $('#fbmsg').value.trim(), mail = $('#fbmail').value.trim();
    fieldErr('fbmsg', null); fieldErr('fbmail', null); say('');
    if (!msg) { fieldErr('fbmsg', t('fbEmpty')); $('#fbmsg').focus(); return; }
    if (mail && !$('#fbmail').checkValidity()) { fieldErr('fbmail', t('fbBadMail')); $('#fbmail').focus(); return; }
    const btn = $('#fbsend');
    btn.disabled = true; say('fbSending');
    try {
      if (!FEEDBACK_KEY) throw new Error('no key');
      const body = { access_key: FEEDBACK_KEY, subject: 'brauc.online: ieteikums', from_name: 'brauc.online', message: msg, lapa: location.href, valoda: lang, botcheck: form.botcheck.checked };
      if (mail) body.email = mail;
      const r = await fetch('https://api.web3forms.com/submit', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.success) throw new Error(j.message || r.status);
      form.reset(); say('fbThanks');
      setTimeout(() => { if (dlg.open) dlg.close(); }, 2500);
    } catch (err) { say('fbErr', 1); }
    btn.disabled = false;
  };
}
let faresP = null, statsP = null;
function loadFares() {
  return faresP ||= fetchAsset('data/fares.json').then(r => r.json()).then(F => { E.setFares(F); if (curView === 'plan' && lastPlan) { const f = document.activeElement?.closest?.('#out') && document.activeElement; renderPlan(); if (f?.classList?.contains('jbtn')) $(`#out .jc[data-i="${f.closest('.jc')?.dataset.i}"] .jbtn`)?.focus({ preventScroll: true }); else if (f?.tagName === 'H2') { const h = $('#out h2'); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); } } } }).catch(() => { faresP = null; });
}
function loadStats() {
  return statsP ||= fetchAsset('data/stats.json').then(r => r.json()).then(s => { ST = s; footSrc(); if (curView === 'stats') renderStats(); }).catch(() => { statsP = null; });
}
async function init() {
  lang = store.get('lang', 'lv') === 'en' ? 'en' : 'lv';
  applyLang();
  $('#lang').onclick = () => setLang(lang === 'lv' ? 'en' : 'lv');
  setupFeedback();
  $('#skip').onclick = () => { const f = [...document.querySelectorAll('#planform input, #out h2, #out button')].find(e => e.offsetParent); (f || $('#out')).focus(); };
  // neizdevās ielādēt: saprotams teksts un poga, kas mēģina vēlreiz bez lapas pārlādes; tehniskais iemesls — konsolē
  for (const lt = $('#ltext'), bar = $('#lprog'), again = $('#lretry'); !N;) {
    try {
      N = unpackNetwork(await getJSON('data/network.json', t('loadingSched')));
    } catch (e) {
      console.error('network.json:', e);
      lt.dataset.t = 'pvErr'; lt.textContent = t('pvErr'); status(t('pvErr'));
      bar.hidden = true; again.hidden = false;
      await new Promise(r => { again.onclick = r; });
      lt.dataset.t = 'loading'; lt.textContent = t('loading'); $('#lbar').style.width = '0';
      again.hidden = true; bar.hidden = false; lt.focus();
    }
  }
  // Sagatavošana pa daļām: starp tām pārlūks var zīmēt un reaģēt (lēnā telefonā viss kopā aizņēma vairākas sekundes)
  const pause = () => new Promise(r => setTimeout(r)), lang0 = lang, planView = /^#?(planotajs(\?.*)?)?$/.test(location.hash);
  await pause();
  E = makeEngine(N);
  const [y, m, d] = N.start.split('-').map(Number);
  START = new Date(y, m - 1, d);
  await pause(); buildPlaces();
  if (planView) for (const f of E.warm(Math.min(N.days - 1, Math.max(1, rigaNow().day)), 500)) { await pause(); f(); }
  await pause();
  readCol(); setupMap();
  renderFresh();
  const now = new Date();
  let day = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - START) / 864e5);
  if (day < 1 || day >= N.days) day = 1;
  const dv = dayDate(day);
  $('#date').value = isoLocal(dv); $('#date').min = isoLocal(dayDate(0)); $('#date').max = isoLocal(dayDate(N.days - 1));
  $('#time').value = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const f = store.get('form', null);
  if (f) { setPlace('from', findSaved(f.from)); setPlace('to', findSaved(f.to)); for (const k of ['walk', 'chg', 'hrs']) if (f[k]) $('#' + k).value = f[k]; if (f.tm === 'arr') document.querySelector('input[name=tm][value=arr]').checked = true; if (f.via === 'rail' || f.via === 'bus') document.querySelector(`input[name=via][value=${f.via}]`).checked = true; }
  if (!sel.from) setPlace('from', places.find(p => p.n === 'Rīgas SAO') || places[0]);
  if (!sel.to) setPlace('to', places.find(p => p.n === 'Mazsalaca') || places[1]);
  setupAC('from'); setupAC('to');
  ['date', 'time'].forEach(id => { $('#' + id).addEventListener('change', markStale); $('#' + id).addEventListener('input', dtNote); $('#' + id).addEventListener('change', dtNote); });
  $('#date').addEventListener('input', () => fieldErr('date', null));
  if (!applyLink()) arrDefault();
  dtNote();
  $('#planform').addEventListener('change', optSum); $('#planform').addEventListener('input', optSum);
  $('#planform').addEventListener('submit', e => { e.preventDefault(); document.querySelectorAll('.sug').forEach(l => { l.hidden = true; }); ['from', 'to'].forEach(id => $('#' + id).setAttribute('aria-expanded', 'false')); if (curView === 'live') { liveFrom(); return; } lastPlan = null; if ((curView === 'reach' ? runReach() : runPlan()) === false) $('#planform [aria-invalid]')?.focus(); else if (!reveal()) revealWide(); });
  $('#from').addEventListener('input', () => { fromTouched = true; locState = null; renderLoc(); });
  $('#locate').onclick = () => { fromTouched = false; locate(false); };
  $('#swap').onclick = () => { fromTouched = true; locState = null; renderLoc(); const a = sel.from, b = sel.to; setPlace('from', b); setPlace('to', a); lastPlan = null; runPlan(); };
  for (const k of ['walk', 'chg', 'hrs']) $('#' + k).addEventListener('change', saveForm);
  document.querySelectorAll('input[name=via]').forEach(r => r.addEventListener('change', () => { saveForm(); if (curView === 'plan') { lastPlan = null; runPlan(); } }));
  document.querySelectorAll('input[name=tm]').forEach(r => r.addEventListener('change', () => { setTimeLabel(); arrDefault(); depRestore(); saveForm(); if (curView === 'plan') { lastPlan = null; runPlan(); } }));
  await pause();
  if (planView && sel.from && sel.to && !samePlace(sel.from, sel.to)) { planJs({ ...query(), via: viaMode() }, sel.from, sel.to); await pause(); }
  $('#loading').hidden = true;
  // cenas (lielākais fails pēc saraksta) ielādē tikai, kad lietotājs sāk darboties ar lapu, nevis katrā apmeklējumā uzreiz
  const fareEv = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'];
  const onAct = () => { fareEv.forEach(e => removeEventListener(e, onAct, true)); loadFares(); };
  fareEv.forEach(e => addEventListener(e, onAct, { capture: true, passive: true }));
  setTimeout(() => (window.requestIdleCallback || setTimeout)(() => loadStats()), 1500); // statistika un kājenes datums — pēc tam, kad plānotājs jau redzams
  loadRoad(); loadTraffic(); setInterval(() => { if (!document.hidden) { loadRoad(); loadTraffic(); } }, 5 * 60e3);
  setInterval(() => { if (!document.hidden) renderFresh(); }, 60e3); // "pirms N min" ik minūti
  window.addEventListener('hashchange', route); window.addEventListener('popstate', route);
  const reTheme = () => { readCol(); drawMap(); if (densDraw) densDraw(); placeDraws.forEach(x => x.c.isConnected && x.draw()); };
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', reTheme);
  new MutationObserver(reTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  // autobusu vietas pēc saraksta: atjauno ik pēc 5 s, kamēr lapa redzama
  let hadBus = false;
  setInterval(() => {
    if (document.hidden) return;
    if (curView === 'live') tickLive();
    else if (curView === 'plan' && lastPlan) { updNowLegs(); const has = planBuses().length > 0; if (has || hadBus) drawMap(); hadBus = has; }
  }, 5000);
  route(true); booted = true;
  if (lang !== lang0) setLang(lang); // valoda pārslēgta, kamēr dati tika sagatavoti
  await pause();
  if (!fromTouched) autoLocate();
  document.fonts?.ready.then(() => { drawMap(); if (densDraw) densDraw(); });
}
init();
}
