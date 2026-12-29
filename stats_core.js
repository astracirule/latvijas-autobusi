/* Statistikas aprēķini (backlog 10.1 apkalpojuma līmenis, 10.2 novada centrs līdz 9:00 un atpakaļ),
   atsevišķi no lapas koda (app.js), lai tos var pārbaudīt arī ar Node (tests/dati.test.mjs).
   Pārlūkā — parasts skripts pirms app.js; Node — require('./stats_core.js'). */

// apkalpojuma līmeņi pēc atiešanām no vietas tipiskās nedēļas trešdienā (krāsas — app.js SV_LV)
const SV_LIM = [['h', 30], ['m', 10], ['l', 3], ['v', 1], ['n', 0]];

// Novadu centri un valstspilsētas (2022. g. iedalījums); novadi ar centru valstspilsētā (Augšdaugavas, Jelgavas,
// Rēzeknes, Ventspils) sakrīt ar to. Otrais elements — vietas nosaukums, ap kuras pirmo pieturu 1,5 km ir "centrs".
const CENTRES = [['Aizkraukle', 'Aizkraukles autoosta'], ['Alūksne', 'Alūksnes autoosta'], ['Ādaži', 'Ādažu centrs'], ['Balvi', 'Balvu autoosta'],
  ['Bauska', 'Bauskas autoosta'], ['Cēsis', 'Cēsis'], ['Daugavpils', 'Daugavpils autoosta'], ['Dobele', 'Dobeles autoosta'], ['Grobiņa', 'Grobiņas centrs'],
  ['Gulbene', 'Gulbenes autoosta'], ['Jelgava', 'Jelgavas autoosta'], ['Jēkabpils', 'Jēkabpils autoosta'], ['Jūrmala', 'Majoru stacija'], ['Krāslava', 'Krāslavas autoosta'],
  ['Kuldīga', 'Kuldīgas autoosta'], ['Ķekava', 'Ķekava'], ['Liepāja', 'Liepājas autoosta'], ['Limbaži', 'Limbažu autoosta'], ['Līvāni', 'Līvāni'],
  ['Ludza', 'Ludzas autoosta'], ['Madona', 'Madonas autoosta'], ['Mārupe', 'Mārupe'], ['Ogre', 'Ogres autoosta'], ['Olaine', 'Olaines stacija'],
  ['Preiļi', 'Preiļu centrs'], ['Rēzekne', 'Rēzeknes autoosta'], ['Rīga', 'Rīgas autoosta'], ['Salaspils', 'Salaspils'], ['Saldus', 'Saldus autoosta'],
  ['Saulkrasti', 'Saulkrastu stacija'], ['Sigulda', 'Siguldas autoosta'], ['Smiltene', 'Smiltenes autoosta'], ['Talsi', 'Talsu autoosta'], ['Tukums', 'Tukuma autoosta'],
  ['Ulbroka', 'Ulbroka'], ['Valka', 'Valkas autoosta'], ['Valmiera', 'Valmieras autoosta'], ['Ventspils', 'Ventspils autoosta']];
// teritorija (data/novadi.json, VARAM 2026) → tās centrs no CENTRES; valstspilsētas ir pašas savs centrs
const MUNI_C = { 'Aizkraukles nov.': 'Aizkraukle', 'Alūksnes nov.': 'Alūksne', 'Augšdaugavas nov.': 'Daugavpils', 'Ādažu nov.': 'Ādaži',
  'Balvu nov.': 'Balvi', 'Bauskas nov.': 'Bauska', 'Cēsu nov.': 'Cēsis', 'Dienvidkurzemes nov.': 'Grobiņa', 'Dobeles nov.': 'Dobele',
  'Gulbenes nov.': 'Gulbene', 'Jelgavas nov.': 'Jelgava', 'Jēkabpils nov.': 'Jēkabpils', 'Krāslavas nov.': 'Krāslava', 'Kuldīgas nov.': 'Kuldīga',
  'Ķekavas nov.': 'Ķekava', 'Limbažu nov.': 'Limbaži', 'Līvānu nov.': 'Līvāni', 'Ludzas nov.': 'Ludza', 'Madonas nov.': 'Madona',
  'Mārupes nov.': 'Mārupe', 'Ogres nov.': 'Ogre', 'Olaines nov.': 'Olaine', 'Preiļu nov.': 'Preiļi', 'Rēzeknes nov.': 'Rēzekne',
  'Ropažu nov.': 'Ulbroka', 'Salaspils nov.': 'Salaspils', 'Saldus nov.': 'Saldus', 'Saulkrastu nov.': 'Saulkrasti', 'Siguldas nov.': 'Sigulda',
  'Smiltenes nov.': 'Smiltene', 'Talsu nov.': 'Talsi', 'Tukuma nov.': 'Tukums', 'Valkas nov.': 'Valka', 'Valmieras nov.': 'Valmiera',
  'Ventspils nov.': 'Ventspils', Rīga: 'Rīga', Daugavpils: 'Daugavpils', Jelgava: 'Jelgava', Jūrmala: 'Jūrmala', Liepāja: 'Liepāja',
  Rēzekne: 'Rēzekne', Ventspils: 'Ventspils' };
// robežas: gredzeni [lat0, lon0, Δlat, Δlon, …] 1e-5 grādos (novadi_data.py) → Float64Array ar robežkasti
function decodeNovadi(d) {
  return d.items.map(it => {
    const rings = it.r.map(r => { const a = new Float64Array(r.length); let la = 0, lo = 0; for (let i = 0; i < r.length; i += 2) { la += r[i]; lo += r[i + 1]; a[i] = la / 1e5; a[i + 1] = lo / 1e5; } return a; });
    let b = [90, 180, -90, -180]; for (const a of rings) for (let i = 0; i < a.length; i += 2) b = [Math.min(b[0], a[i]), Math.min(b[1], a[i + 1]), Math.max(b[2], a[i]), Math.max(b[3], a[i + 1])];
    return { n: it.n, c: MUNI_C[it.n], rings, b };
  });
}
// pāra-nepāra likums pār visiem teritorijas gredzeniem (ievēro caurumus, piem. valstspilsētu novada vidū)
function muniOf(T, la, lo) {
  for (const m of T) {
    if (la < m.b[0] || la > m.b[2] || lo < m.b[1] || lo > m.b[3]) continue;
    let inside = false;
    for (const a of m.rings) for (let i = 0, j = a.length - 2; i < a.length; j = i, i += 2) {
      if ((a[i] > la) !== (a[j] > la) && lo < (a[j + 1] - a[i + 1]) * (la - a[i]) / (a[j] - a[i]) + a[i + 1]) inside = !inside;
    }
    if (inside) return m;
  }
  return null;
}
const CA_IN = 540, CA_OUT = 960, CA_R = 1500;

// N — atpakots tīkls (unpackNetwork), E — makeEngine(N), w0 — tipiskās nedēļas pirmdienas dienas indekss no N.start
function makeStats(N, E, w0) {
  // Atiešanas no vietas (visas tās pieturas; viens reiss skaitās vienreiz) tipiskās nedēļas trešdienā, sestdienā un svētdienā.
  // Nakts reisi pēc 24:00 pieskaitīti nākamajai dienai. Līmeņi pēc darbdienas atiešanām.
  function serviceLevels(mode) {
    const D = [w0 + 2, w0 + 5, w0 + 6];
    const nP = N.places.length, cnt = [new Int32Array(nP), new Int32Array(nP), new Int32Array(nP)];
    const seen = new Int32Array(nP).fill(-1), served = new Uint8Array(nP), pStop = new Int32Array(nP).fill(-1), times = new Map();
    E.trips.forEach((T, ti) => {
      if (mode !== 'all' && (N.routes[T.r][3] === 2) !== (mode === 'rail')) return;
      const M = E.masks[T.m], n = T.s.length;
      for (let k = 0; k < n - 1; k++) { const p = E.placeOf[T.s[k]]; served[p] = 1; if (pStop[p] < 0) pStop[p] = T.s[k]; }
      D.forEach((d, di) => {
        for (const sh of [0, 1]) { // sh=1: iepriekšējās dienas reiss, kas no vietas atiet pēc pusnakts
          if (!M[d - sh]) continue;
          for (let k = 0; k < n - 1; k++) {
            const tm = T.dep[k] - sh * 1440;
            if (tm < 0 || tm >= 1440) continue;
            const p = E.placeOf[T.s[k]], key = (ti * 3 + di) * 2 + sh;
            if (seen[p] === key) continue;
            seen[p] = key; cnt[di][p]++;
            if (!di) (times.get(p) || times.set(p, []).get(p)).push(tm);
          }
        }
      });
    });
    const rows = [];
    for (let p = 0; p < nP; p++) {
      if (!served[p]) continue;
      const wd = cnt[0][p], tt = (times.get(p) || []).sort((a, b) => a - b);
      let gap = 0;
      for (let i = 1; i < tt.length; i++) gap = Math.max(gap, tt[i] - tt[i - 1]);
      rows.push({ p, s: pStop[p], wd, sa: cnt[1][p], su: cnt[2][p], first: tt[0], last: tt[tt.length - 1], gap: tt.length > 1 ? gap : null, lv: SV_LIM.find(x => wd >= x[1])[0] });
    }
    return { rows, day: D[0] };
  }
  const caCache = {};
  // Katram centram: vēlākā izbraukšana no katras pieturas, lai ierastos līdz 9:00, un agrākā ierašanās, izbraucot no centra pēc 16:00.
  function centreReach(day, via) {
    const key = day + via;
    if (caCache[key]) return caCache[key];
    const cs = [];
    for (const [name, anchor] of CENTRES) {
      const pi = N.places.findIndex(p => p.n === anchor);
      if (pi < 0) continue; // datos vairs nav — izlaiž
      const s0 = N.places[pi].s[0], st = [];
      for (let s = 0; s < E.nS; s++) if (E.dist(s, s0) <= CA_R) st.push(s);
      const q = { day, via: via || undefined };
      cs.push({ name, s0, st, out: E.reachArr({ ...q, tA: CA_IN, targets: st }), back: E.reach({ ...q, t0: CA_OUT, origins: st, maxT: 1440 }).S });
    }
    return (caCache[key] = cs);
  }
  // T — novadu robežas (novadi()); vieta pieder teritorijai, kurā ir tās pirmā pietura; ārpus Latvijas vietas neskaita
  function centreAccess(svRows, day, mode, toRiga, T) {
    const cs = centreReach(day, mode === 'bus' ? 'bus' : ''), INF = E.INF, byName = new Map(cs.map(c => [c.name, c]));
    const riga = byName.get('Rīga'), rows = [];
    if (toRiga && !riga) return rows;
    for (const r of svRows) {
      const ss = N.places[r.p].s, m = muniOf(T, E.lat[ss[0]], E.lon[ss[0]]);
      if (!m) continue;
      const c = toRiga ? riga : byName.get(m.c);
      if (!c) continue;
      if (ss.some(s => c.st.includes(s))) continue; // vieta pašā centrā
      let o = -INF, h = INF;
      for (const s of ss) { if (c.out[s] > o) o = c.out[s]; if (c.back[s] < h) h = c.back[s]; }
      const okO = o >= 0, okH = h <= 1440;
      rows.push({ p: r.p, s: r.s, c: c.name, m: m.n, o: okO ? o : null, h: okH ? h : null, k: okO && okH ? 'ok' : okO ? 'out' : okH ? 'back' : 'no' });
    }
    return rows;
  }
  return { serviceLevels, centreReach, centreAccess };
}

if (typeof module !== 'undefined') module.exports = { SV_LIM, CENTRES, MUNI_C, CA_IN, CA_OUT, CA_R, decodeNovadi, muniOf, makeStats };
