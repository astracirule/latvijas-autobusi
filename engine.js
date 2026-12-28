/* Maršrutēšanas dzinējs: Connection Scan Algorithm (CSA) virs GTFS datiem.
   makeEngine(network) -> { plan, reach, decode helpers }.  Laiki minūtēs no izvēlētās dienas pusnakts. */

// Kompaktais network.json (v: 2, sk. build_data.py) -> parastā forma: stops.name, stops.lat/lon absolūti,
// places[i] = { n, h, s: [pieturas] }, reisu pieturu secības absolūtas. Maina un atgriež to pašu objektu.
function unpackNetwork(N) {
  if (N.v !== 2) return N;
  const cum = a => { for (let i = 1; i < a.length; i++) a[i] += a[i - 1]; return a; };
  const S = N.stops, nx = S.nx || {};
  cum(S.lat); cum(S.lon);
  N.places = N.places.map(([n, h]) => ({ n, h, s: [] }));
  S.name = S.place.map((p, i) => nx[i] ?? N.places[p].n);
  S.place.forEach((p, i) => N.places[p].s.push(i));
  delete S.nx;
  for (const t of N.trips) cum(t[3]);
  return N;
}

function makeEngine(N) {
  const INF = 0x3fffffff;
  const nS = N.stops.name.length;
  const lat = Float64Array.from(N.stops.lat, v => v / 1e5);
  const lon = Float64Array.from(N.stops.lon, v => v / 1e5);
  const placeOf = Int32Array.from(N.stops.place);
  const wk = Int32Array.from(N.stops.wk);
  const placeWk = new Int32Array(N.places.length);
  for (let i = 0; i < nS; i++) placeWk[placeOf[i]] += wk[i];

  const masks = N.masks.map(h => {
    const b = new Uint8Array(N.days);
    for (let i = 0; i < N.days; i++) {
      const ci = h.length - 1 - (i >> 2);
      if (ci < 0) break;
      b[i] = (parseInt(h[ci], 16) >> (i & 3)) & 1;
    }
    return b;
  });

  const trips = N.trips.map(([r, m, d0, s, dl, dw]) => {
    const n = s.length, dep = new Int32Array(n), arr = new Int32Array(n);
    dep[0] = arr[0] = d0;
    for (let k = 1; k < n; k++) { dep[k] = dep[k - 1] + dl[k - 1]; arr[k] = dep[k]; }
    if (dw) for (let j = 0; j < dw.length; j += 2) arr[dw[j]] = dep[dw[j]] - dw[j + 1];
    return { r, m, s: Int32Array.from(s), dep, arr };
  });
  const nT = trips.length;

  // attālums metros (pietiekami precīzs Latvijas mērogā)
  const KX = 111320 * Math.cos(56.9 * Math.PI / 180), KY = 110570;
  const dist = (a, b) => Math.hypot((lon[a] - lon[b]) * KX, (lat[a] - lat[b]) * KY);

  // ---------- kājāmgājēju savienojumi ----------
  // Stacijas bieži ir tālāk no autobusu pieturām nekā parastais rādiuss (Rīgas SAO ↔ Rīgas stacija 582 m), un
  // dzinējs tad pārsēšanos apiet pa apkārtceļiem. Tāpēc no 500 m iestatījuma starp staciju un jebkuru pieturu
  // atļauj līdz STATION_WALK m (ar īsto gājiena laiku); "līdz 150 m" paliek, kā izvēlēts.
  const STATION_WALK = 800;
  const isRail = new Uint8Array(nS);
  for (const T of trips) if (N.routes[T.r][3] === 2) for (const s of T.s) isRail[s] = 1;
  const tRail = Uint8Array.from(trips, T => N.routes[T.r][3] === 2 ? 1 : 0);
  // filtrs pēc transporta veida (q.via): 'bus' — bez vilcieniem (reisus izlaiž), 'rail' — ar vismaz vienu vilcienu (scanTr)
  const skipT = (q, ti) => q.via === 'bus' && tRail[(ti / 3) | 0] === 1;
  const stationR = radius => radius >= 500 ? Math.max(radius, STATION_WALK) : radius;
  // Pārsēšanās pēc brauciena ar gājienu: parasti gājiena laiks ietver pārsēšanās laiku (max), bet uz/no stacijas
  // tos saskaita — autobusa kavējums un ceļš līdz peronam citādi atstāj 0 min rezervi (SAO 09:20 + 10 min → vilciens 09:30).
  const chg = (F, j, minChange) => F.st[j] ? F.w[j] + minChange : Math.max(F.w[j], minChange);
  const footCache = new Map();
  function foot(radius) {
    if (footCache.has(radius)) return footCache.get(radius);
    const R = stationR(radius), cell = R / KY, cellx = R / KX, grid = new Map();
    const key = (gx, gy) => gx * 100000 + gy;
    for (let i = 0; i < nS; i++) {
      const k = key(Math.floor(lon[i] / cellx), Math.floor(lat[i] / cell));
      (grid.get(k) || grid.set(k, []).get(k)).push(i);
    }
    const start = new Int32Array(nS + 1), to = [], w = [], dm = [], st = [];
    for (let i = 0; i < nS; i++) {
      start[i] = to.length;
      const gx = Math.floor(lon[i] / cellx), gy = Math.floor(lat[i] / cell);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const c = grid.get(key(gx + dx, gy + dy));
        if (!c) continue;
        for (const j of c) {
          if (j === i) continue;
          const d = dist(i, j);
          if (d <= radius || (d <= R && (isRail[i] || isRail[j]))) { to.push(j); dm.push(Math.round(d)); w.push(Math.max(1, Math.ceil(d * 1.25 / 75))); st.push(isRail[i] || isRail[j]); }
        }
      }
    }
    start[nS] = to.length;
    const F = { start, to: Int32Array.from(to), w: Int32Array.from(w), dm: Int32Array.from(dm), st: Uint8Array.from(st) };
    footCache.set(radius, F);
    return F;
  }

  // ---------- savienojumi (connections) vienai dienai: iepriekšējās (negatīvi laiki — vajadzīgi "ierasties līdz"), šīs un nākamās dienas reisi ----------
  const seq = n => { const a = new Int32Array(n); for (let i = 0; i < n; i++) a[i] = i; return a; };
  // Stabila kārtošana pēc vesela skaitļa atslēgas (skaitīšanas kārtošana): laiki ir minūtes dažu dienu robežās, tāpēc
  // tas ir daudz ātrāk nekā sort() ar salīdzināšanas funkciju (~180 000 savienojumu dienā).
  function sortBy(idx, key, desc) {
    const n = idx.length;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < n; i++) { const v = key[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
    if (!n) return idx;
    const at = new Int32Array(hi - lo + 2), out = new Int32Array(n);
    for (let i = 0; i < n; i++) at[(desc ? hi - key[i] : key[i] - lo) + 1]++;
    for (let i = 1; i < at.length; i++) at[i] += at[i - 1];
    for (let i = 0; i < n; i++) { const v = key[idx[i]]; out[at[desc ? hi - v : v - lo]++] = idx[i]; }
    return out;
  }
  const connCache = new Map();
  function conns(day) {
    if (connCache.has(day)) return connCache.get(day);
    let n = 0;
    const offs = [-1, 0, 1];
    for (const o of offs) {
      const dd = day + o;
      if (dd < 0 || dd >= N.days) continue;
      for (let t = 0; t < nT; t++) if (masks[trips[t].m][dd]) {
        const T = trips[t], add = o * 1440;
        n += T.s.length - 1;
      }
    }
    const dep = new Int32Array(n), arr = new Int32Array(n), from = new Int32Array(n), to = new Int32Array(n),
      inst = new Int32Array(n), kk = new Int16Array(n);
    let i = 0;
    for (const o of offs) {
      const dd = day + o;
      if (dd < 0 || dd >= N.days) continue;
      for (let t = 0; t < nT; t++) if (masks[trips[t].m][dd]) {
        const T = trips[t], add = o * 1440;
        for (let k = 0; k < T.s.length - 1; k++) {
          dep[i] = T.dep[k] + add; arr[i] = T.arr[k + 1] + add; from[i] = T.s[k]; to[i] = T.s[k + 1];
          inst[i] = t * 3 + o + 1; kk[i] = k; i++;
        }
      }
    }
    const idx = sortBy(sortBy(seq(n), arr), dep); // pēc izbraukšanas, tad ierašanās
    const C = { n, dep: new Int32Array(n), arr: new Int32Array(n), from: new Int32Array(n), to: new Int32Array(n), inst: new Int32Array(n), k: new Int16Array(n) };
    for (let j = 0; j < n; j++) {
      const s = idx[j];
      C.dep[j] = dep[s]; C.arr[j] = arr[s]; C.from[j] = from[s]; C.to[j] = to[s]; C.inst[j] = inst[s]; C.k[j] = kk[s];
    }
    if (connCache.size > 3) connCache.delete(connCache.keys().next().value);
    connCache.set(day, C);
    return C;
  }

  const S = new Int32Array(nS), B = new Int32Array(nS), inC = new Int32Array(nS), inE = new Int32Array(nS),
    inF = new Int32Array(nS), isT = new Uint8Array(nS);
  let Tbuf = new Int32Array(nT * 3);

  // ---------- "… un apkārtne": gājiens no/līdz autoostai ----------
  // q.oHub / q.tHub — autoostas pietura; katrai sākuma pieturai OW = gājiena min no autoostas, katram galamērķim
  // TW = gājiena min līdz autoostai. Bez tā visas pieturas 2 km rādiusā skaitījās par sākumu bez gājiena
  // (Rīgas stacija ~10 min, Torņakalns ~33 min), un "atiet pēc…" un pārsēšanās laiki bija par optimistiskiem.
  const OW = new Int32Array(nS), TW = new Int32Array(nS);
  let owSet = [], twSet = [];
  const hubW = (a, b) => a === b ? 0 : Math.max(1, Math.ceil(dist(a, b) * 1.25 / 75));
  function setHubs(q) {
    for (const s of owSet) OW[s] = 0;
    for (const s of twSet) TW[s] = 0;
    owSet = q.oHub != null ? q.origins : []; twSet = q.tHub != null && q.targets ? q.targets : [];
    for (const o of owSet) OW[o] = hubW(q.oHub, o);
    for (const t of twSet) TW[t] = hubW(t, q.tHub);
  }
  const walkLeg = (a, b) => ({ type: 'walk', from: a, to: b, m: Math.round(dist(a, b)), w: hubW(a, b), arr: 0 });
  // pieliek gājienu no autoostas un līdz tai kā atsevišķus posmus (blakus esošu gājienu apvieno vienā)
  function hubWalks(j, q) {
    if (!j || (q.oHub == null && q.tHub == null)) return j;
    const L = j.legs;
    if (q.oHub != null && L[0].from !== q.oHub) {
      const f = L[0].type === 'walk' && L.length > 1 ? L.shift().to : L[0].from;
      if (f !== q.oHub) L.unshift(walkLeg(q.oHub, f));
    }
    if (q.tHub != null && L[L.length - 1].to !== q.tHub) {
      const f = L[L.length - 1].type === 'walk' && L.length > 1 ? L.pop().from : L[L.length - 1].to;
      if (f !== q.tHub) L.push(walkLeg(f, q.tHub));
    }
    timeWalks(L);
    return { ...j, legs: L, dep: L[0].dep, arr: L[L.length - 1].arr };
  }

  // Galvenais skenēšanas solis. origins/targets: pieturu indeksu masīvi.
  function scan(q) {
    const { day, t0, origins, targets = [], maxT = INF, minChange = 5, radius = 500 } = q;
    curMC = minChange;
    setHubs(q);
    const C = conns(day), F = foot(radius), noR = q.via === 'bus';
    S.fill(INF); B.fill(INF); inC.fill(-1); inE.fill(-1); inF.fill(-1); isT.fill(0); Tbuf.fill(-1);
    for (const t of targets) isT[t] = 1;
    let best = INF;
    const relaxFoot = (s, a, ride) => {
      for (let j = F.start[s]; j < F.start[s + 1]; j++) {
        const q = F.to[j], t = a + F.w[j];
        if (t < S[q]) {
          S[q] = t; B[q] = a + (ride ? chg(F, j, minChange) : Math.max(F.w[j], minChange)); inC[q] = -1; inF[q] = s;
          if (isT[q] && t + TW[q] < best) best = t + TW[q];
        }
      }
    };
    for (const o of origins) { const t = t0 + OW[o]; if (t < S[o]) { S[o] = t; B[o] = t; inF[o] = -2; if (isT[o] && t + TW[o] < best) best = t + TW[o]; } }
    for (const o of origins) if (inF[o] === -2) relaxFoot(o, S[o]);
    let lo = 0, hi = C.n;
    while (lo < hi) { const m = (lo + hi) >> 1; if (C.dep[m] < t0) lo = m + 1; else hi = m; }
    for (let i = lo; i < C.n; i++) {
      const d = C.dep[i];
      if (d >= best || d > maxT) break;
      const ti = C.inst[i];
      if (noR && tRail[(ti / 3) | 0]) continue;
      if (Tbuf[ti] < 0) { if (B[C.from[i]] <= d) Tbuf[ti] = i; else continue; }
      const a = C.arr[i], q = C.to[i];
      if (a < S[q] && a <= maxT) {
        S[q] = a; B[q] = a + minChange; inC[q] = i; inE[q] = Tbuf[ti]; inF[q] = -1;
        if (isT[q] && a + TW[q] < best) best = a + TW[q];
        relaxFoot(q, a, true);
      }
    }
    return { C, F, best };
  }

  function extract(C, F, target) {
    const legs = [];
    let s = target, g = 0;
    while (inF[s] !== -2 && g++ < 80) {
      if (inF[s] >= 0) {
        const p = inF[s];
        let m = 0, w = 0;
        for (let j = F.start[p]; j < F.start[p + 1]; j++) if (F.to[j] === s) { m = F.dm[j]; w = F.w[j]; break; }
        legs.push({ type: 'walk', from: p, to: s, m, w, arr: S[s] });
        s = p;
      } else if (inC[s] >= 0) {
        const c = inC[s], e = inE[s], inst = C.inst[c];
        const t = (inst / 3) | 0, off = (inst % 3) - 1;
        legs.push({ type: 'ride', trip: t, off, k1: C.k[e], k2: C.k[c] + 1, from: C.from[e], to: s, dep: C.dep[e], arr: C.arr[c] });
        s = C.from[e];
      } else return null;
    }
    legs.reverse();
    return finalize(legs);
  }

  // Līkumu nogriešana: ja vēlāku reisu var noķert pieturā, caur kuru agrākais reiss jau brauc,
  // pārsēžas tur (piem., nevis Ludza → Kārsava → atpakaļ uz Ludzu, bet izkāpj Ludzā). Ierašanās nemainās,
  // pārsēšanās un biļešu kļūst mazāk. Apgrieztā meklēšana citādi izvēlas pēc iespējas vēlāku izkāpšanu.
  let curMC = 5;
  function shortcut(legs) {
    for (let i = 0; i < legs.length; i++) {
      const L = legs[i];
      if (L.type !== 'ride') continue;
      const T = trips[L.trip], o1 = L.off * 1440;
      let best = null;
      for (let m = legs.length - 1; m > i && !best; m--) {
        const M = legs[m];
        if (M.type !== 'ride') continue;
        const Tm = trips[M.trip], om = M.off * 1440, same = M.trip === L.trip && M.off === L.off;
        for (let kk = M.k2 - 1; kk >= M.k1 && !best; kk--) {
          if (m === i + 1 && kk === M.k1 && !same) break; // tā pati pārsēšanās vieta — nekas nav jāmaina
          for (let k = L.k1 + 1; k <= L.k2; k++) {
            if (T.s[k] !== Tm.s[kk]) continue;
            if (same ? k <= kk : T.arr[k] + o1 + curMC <= Tm.dep[kk] + om) { best = { m, k, kk, same }; break; }
          }
        }
      }
      if (!best) continue;
      const M = legs[best.m], Tm = trips[M.trip];
      if (best.same) { L.k2 = M.k2; L.to = M.to; L.arr = M.arr; legs.splice(i + 1, best.m - i); }
      else {
        L.k2 = best.k; L.to = T.s[best.k]; L.arr = T.arr[best.k] + o1;
        M.k1 = best.kk; M.from = Tm.s[best.kk]; M.dep = Tm.dep[best.kk] + M.off * 1440;
        legs.splice(i + 1, best.m - i - 1);
      }
      i--; // pārbauda to pašu posmu vēlreiz
    }
    return legs;
  }
  // kājāmgājiena laiki: iziet tieši tik agri, lai paspētu uz nākamo reisu; kopsavilkums
  // Ja reiss pa ceļam jau iebrauc galamērķī, izkāpj tur un pārējos posmus atmet. "Ierasties līdz" meklē vēlāko
  // izbraukšanu un ar to pašu izbraukšanu var izvēlēties ceļu garām galamērķim un atpakaļ
  // (Rīga → Rīteri → Skrīveru institūts, Rīga → Pļaviņas → nakts → Skrīveri), lai gan autobuss pietur galamērķī.
  function trimAtTarget(legs) {
    // "… un apkārtne": no vairākām galamērķa pieturām reisā izvēlas to, no kuras visātrāk tiek līdz autoostai
    // (TW — gājiens līdz tai), piem. vilcienā līdz Rīgai (+10 min), nevis izkāpt Torņakalnā (+31 min)
    timeWalks(legs);
    const last = legs[legs.length - 1], final = last.arr + TW[last.to];
    for (let i = 0; i < legs.length; i++) {
      const L = legs[i];
      if (L.type !== 'ride') continue;
      const T = trips[L.trip], off = L.off * 1440;
      let bk = -1, bh = INF;
      for (let k = L.k1 + 1; k <= L.k2; k++) if (isT[T.s[k]]) { const h = T.arr[k] + off + TW[T.s[k]]; if (h < bh) { bh = h; bk = k; } }
      if (bk < 0 || (bk === L.k2 && i === legs.length - 1) || bh > final) continue;
      L.k2 = bk; L.to = T.s[bk]; L.arr = T.arr[bk] + off; legs.length = i + 1;
      return legs;
    }
    return legs;
  }
  function timeWalks(legs) {
    for (let i = 0; i < legs.length; i++) {
      const L = legs[i];
      if (L.type !== 'walk') continue;
      if (i > 0) { L.dep = legs[i - 1].arr; L.arr = L.dep + L.w; }
      else if (legs[1]) { L.arr = legs[1].dep; L.dep = L.arr - L.w; }
      else { L.dep = L.arr - L.w; }
    }
  }
  function finalize(legs) {
    if (!legs.length) return null;
    trimAtTarget(legs);
    shortcut(legs);
    timeWalks(legs);
    const rides = legs.filter(l => l.type === 'ride');
    return { legs, dep: legs[0].dep, arr: legs[legs.length - 1].arr, transfers: Math.max(0, rides.length - 1), rides: rides.length };
  }

  function bestTarget(targets) {
    let b = -1;
    for (const t of targets) if (S[t] < INF && (b < 0 || S[t] + TW[t] < S[b] + TW[b])) b = t;
    return b;
  }

  // ---------- Mazāk pārsēšanos: agrākā ierašanās ar ne vairāk kā K braucieniem (CSA pa līmeņiem) ----------
  // Pamatmeklēšana optimizē tikai ierašanos, tāpēc var ieteikt divus vilcienus un gājienu minūtes ieguvuma dēļ.
  // Ja ir variants ar mazāk pārsēšanos, kas ierodas ne vairāk kā FEWER_SLACK min vēlāk, to rāda virs ātrākā.
  const KMAX = 4, FEWER_SLACK = 5, LN = nS * (KMAX + 1);
  const LS = new Int32Array(LN), LB = new Int32Array(LN), LC = new Int32Array(LN), LE = new Int32Array(LN),
    LF = new Int32Array(LN), LK = new Int8Array(LN), TK = new Int8Array(nT * 3), TE = new Int32Array(nT * 3);
  function scanLim(q, K) {
    const { day, t0, origins, targets, maxT, minChange = 5, radius = 500 } = q;
    curMC = minChange;
    setHubs(q);
    const C = conns(day), F = foot(radius), n = nS;
    LS.fill(INF); LB.fill(INF); LC.fill(-1); LE.fill(-1); LF.fill(-1); TK.fill(0); isT.fill(0);
    for (const t of targets) isT[t] = 1;
    const relax = (s, a, k, ride) => {
      for (let j = F.start[s]; j < F.start[s + 1]; j++) {
        const x = k * n + F.to[j], t = a + F.w[j];
        if (t < LS[x] && t <= maxT) { LS[x] = t; LB[x] = a + (ride ? chg(F, j, minChange) : Math.max(F.w[j], minChange)); LC[x] = -1; LF[x] = s; }
      }
    };
    for (let k = 0; k <= K; k++) for (const o of origins) { const x = k * n + o, t = t0 + OW[o]; if (t < LS[x]) { LS[x] = t; LB[x] = t; LF[x] = -2; } }
    for (let k = 0; k <= K; k++) for (const o of origins) if (LF[k * n + o] === -2) relax(o, LS[k * n + o], k);
    let lo = 0, hi = C.n;
    while (lo < hi) { const m = (lo + hi) >> 1; if (C.dep[m] < t0) lo = m + 1; else hi = m; }
    for (let i = lo; i < C.n; i++) {
      const d = C.dep[i];
      if (d > maxT) break;
      const ti = C.inst[i], u = C.from[i];
      if (skipT(q, ti)) continue;
      // mazākais braucienu skaits, ar kuru var iekāpt šajā reisā (vēlākā pieturā var būt mazāks)
      for (let k = 0; k < K && (!TK[ti] || k + 1 < TK[ti]); k++) if (LB[k * n + u] <= d) { TK[ti] = k + 1; TE[ti] = i; break; }
      if (!TK[ti]) continue;
      const a = C.arr[i], v = C.to[i], kr = TK[ti];
      if (a > maxT) continue;
      for (let k = kr; k <= K; k++) {
        const x = k * n + v;
        if (a < LS[x]) { LS[x] = a; LB[x] = a + minChange; LC[x] = i; LE[x] = TE[ti]; LF[x] = -1; LK[x] = kr - 1; relax(v, a, k, true); }
      }
    }
    let tg = -1;
    for (const t of targets) if (LS[K * n + t] + TW[t] <= maxT && (tg < 0 || LS[K * n + t] + TW[t] < LS[K * n + tg] + TW[tg])) tg = t;
    if (tg < 0) return null;
    const legs = [];
    let s = tg, k = K, g = 0;
    while (LF[k * n + s] !== -2 && g++ < 80) {
      const x = k * n + s;
      if (LF[x] >= 0) {
        const p = LF[x];
        let m = 0, w = 0;
        for (let j = F.start[p]; j < F.start[p + 1]; j++) if (F.to[j] === s) { m = F.dm[j]; w = F.w[j]; break; }
        legs.push({ type: 'walk', from: p, to: s, m, w, arr: LS[x] });
        s = p;
      } else if (LC[x] >= 0) {
        const c = LC[x], e = LE[x], inst = C.inst[c];
        legs.push({ type: 'ride', trip: (inst / 3) | 0, off: (inst % 3) - 1, k1: C.k[e], k2: C.k[c] + 1, from: C.from[e], to: s, dep: C.dep[e], arr: C.arr[c] });
        s = C.from[e]; k = LK[x];
      } else return null;
    }
    legs.reverse();
    return finalize(legs);
  }
  // variants ar pēc iespējas mazāk braucieniem nekā j, izbraucot ne agrāk kā t0 un ierodoties līdz maxT
  function fewerAlt(q, j, t0, maxT) {
    for (let K = 1; K < Math.min(j.rides, KMAX + 1); K++) {
      const a = hubWalks(scanLim({ ...q, t0, maxT }, K), q);
      if (a && a.rides && a.rides < j.rides && a.arr <= maxT) return a;
    }
    return null;
  }
  // ātrākā varianta vietā sarakstā: vispirms variants ar mazāk pārsēšanos (sk — kārtošanas atslēga, `fewer` — par cik min sliktāks)
  function withAlts(out, arrMode) {
    const res = [];
    for (const j of out) {
      const a = j.alt;
      delete j.alt;
      // tikpat ātrs (vai ātrāks) ar mazāk pārsēšanos — vienkārši labāks variants, rāda to vietā
      if (a && a.arr <= j.arr && a.dep >= j.dep) { a.sk = a.dep; res.push(a); continue; }
      j.sk = j.dep;
      if (a && !out.some(o => o !== j && o.dep === a.dep && o.arr === a.arr)) {
        a.fewer = Math.max(0, arrMode ? j.dep - a.dep : a.arr - j.arr);
        a.sk = j.dep + (arrMode ? 0.5 : -0.5);
        res.push(a);
      }
      res.push(j);
    }
    return res.sort((a, b) => a.sk - b.sk);
  }

  // Līdz `count` brauciena variantiem, sākot no t0; atmet dominētos (vēlāk ierodas un agrāk izbrauc).
  function plan(q, count = 5) {
    let t = q.t0, out = [];
    const tr = q.via === 'rail';
    for (let n = 0; n < count + 4 && out.length < count; n++) {
      let j;
      if (tr) {
        j = hubWalks(scanTr({ ...q, t0: t }), q);
        if (!j || !j.rides) break;
        if (j.loop) { t = j.dep + 1; continue; }
        const j2 = hubWalks(scanTrArr({ ...q, tA: j.arr }), q);
        if (j2 && j2.rides && !j2.loop && j2.arr <= j.arr && j2.dep > j.dep) j = j2;
      } else {
        const { C, F, best } = scan({ ...q, t0: t });
        if (best >= INF) break;
        const tg = bestTarget(q.targets);
        j = hubWalks(extract(C, F, tg), q);
        if (!j || !j.rides) break;
        // vēlākā izbraukšana ar to pašu ierašanos — citādi mēģinājumi aiziet uz dominētiem variantiem (05:30, 09:30, 10:00 → visi 14:52)
        const r = scanArr({ ...q, tA: j.arr });
        let o = -1;
        for (const x of q.origins) if (Dd[x] > -INF && (o < 0 || Dd[x] - OW[x] > Dd[o] - OW[o])) o = x;
        if (o >= 0 && Dd[o] - OW[o] > j.dep) { const j2 = hubWalks(extractArr(r.C, r.F, o), q); if (j2 && j2.rides && j2.arr <= j.arr && j2.dep > j.dep) j = j2; }
      }
      if (j.rides > 1 && !q.noAlt && !tr) j.alt = fewerAlt(q, j, j.dep, j.arr + FEWER_SLACK);
      out = out.filter(o => !(o.arr >= j.arr && o.dep <= j.dep));
      if (!out.some(o => o.dep === j.dep && o.arr === j.arr)) out.push(j);
      t = j.dep + 1;
    }
    return withAlts(out.sort((a, b) => a.dep - b.dep), false);
  }

  // ---------- "Ierasties līdz": apgrieztais CSA — vēlākā izbraukšana, lai ierastos līdz tA ----------
  const Dd = new Int32Array(nS), Aa = new Int32Array(nS), pDc = new Int32Array(nS), pDe = new Int32Array(nS), pDf = new Int32Array(nS),
    pAc = new Int32Array(nS), pAe = new Int32Array(nS), pAf = new Int32Array(nS), isO = new Uint8Array(nS),
    Bd = new Int32Array(nS), pBc = new Int32Array(nS), pBe = new Int32Array(nS);
  function byArr(C) {
    if (C.byArr) return C.byArr;
    return (C.byArr = sortBy(sortBy(seq(C.n), C.dep, true), C.arr, true));
  }
  // Dd[s] — vēlākais laiks, kad var izbraukt/iziet no s, sākot braucienu tur; Aa[s] — vēlākā ierašanās s ar autobusu, lai turpinātu (ar pārsēšanās laiku)
  function scanArr(q) {
    const { day, tA, origins, targets, minChange = 5, radius = 500 } = q;
    curMC = minChange;
    setHubs(q);
    const C = conns(day), F = foot(radius), O = byArr(C), NEG = -INF;
    Dd.fill(NEG); Aa.fill(NEG); Bd.fill(NEG); pBc.fill(-1); pBe.fill(-1); pDc.fill(-1); pDe.fill(-1); pDf.fill(-1); pAc.fill(-1); pAe.fill(-1); pAf.fill(-1);
    isO.fill(0); isT.fill(0); Tbuf.fill(-1);
    for (const o of origins) isO[o] = 1;
    let best = NEG;
    for (const t of targets) { isT[t] = 1; Dd[t] = tA - TW[t]; Aa[t] = tA - TW[t]; if (isO[t]) best = Math.max(best, Dd[t] - OW[t]); }
    for (const t of targets) for (let j = F.start[t]; j < F.start[t + 1]; j++) {
      const q = F.to[j], v = tA - TW[t] - F.w[j];
      if (v > Dd[q]) { Dd[q] = v; pDf[q] = t; pDc[q] = -1; if (isO[q] && v - OW[q] > best) best = v - OW[q]; }
      if (v > Aa[q]) { Aa[q] = v; pAf[q] = t; pAc[q] = -1; }
    }
    let lo = 0, hi = C.n;
    while (lo < hi) { const m = (lo + hi) >> 1; if (C.arr[O[m]] > tA) lo = m + 1; else hi = m; }
    for (let j = lo; j < C.n; j++) {
      const c = O[j];
      if (C.arr[c] <= best) break;
      const ti = C.inst[c];
      if (skipT(q, ti)) continue;
      if (Tbuf[ti] < 0) { if (C.arr[c] <= Aa[C.to[c]]) Tbuf[ti] = c; else continue; }
      const d = C.dep[c], s = C.from[c], e = Tbuf[ti];
      if (d > Dd[s]) { Dd[s] = d; pDc[s] = c; pDe[s] = e; pDf[s] = -1; if (isO[s] && d - OW[s] > best) best = d - OW[s]; }
      if (d > Bd[s]) { Bd[s] = d; pBc[s] = c; pBe[s] = e; }
      if (d - minChange > Aa[s]) { Aa[s] = d - minChange; pAc[s] = c; pAe[s] = e; pAf[s] = -1; }
      for (let k = F.start[s]; k < F.start[s + 1]; k++) {
        const q = F.to[k], w = F.w[k], vD = d - w, vA = d - chg(F, k, minChange);
        if (vD > Dd[q]) { Dd[q] = vD; pDf[q] = s; pDc[q] = -1; if (isO[q] && vD - OW[q] > best) best = vD - OW[q]; }
        if (vA > Aa[q]) { Aa[q] = vA; pAf[q] = s; pAc[q] = -1; }
      }
    }
    return { C, F, best };
  }
  function extractArr(C, F, origin) {
    const legs = [];
    let s = origin, lvl = 'D', g = 0;
    while (!isT[s] && g++ < 80) {
      // B līmenis: pēc kājāmgājiena vienmēr iekāpj reisā (lai nebūtu divu kājāmgājienu pēc kārtas)
      const c = lvl === 'D' ? pDc[s] : lvl === 'A' ? pAc[s] : pBc[s], e = lvl === 'D' ? pDe[s] : lvl === 'A' ? pAe[s] : pBe[s], f = lvl === 'D' ? pDf[s] : lvl === 'A' ? pAf[s] : -1;
      if (f >= 0) {
        let m = 0, w = 0;
        for (let j = F.start[s]; j < F.start[s + 1]; j++) if (F.to[j] === f) { m = F.dm[j]; w = F.w[j]; break; }
        legs.push({ type: 'walk', from: s, to: f, m, w, arr: 0 });
        s = f; lvl = 'B';
      } else if (c >= 0 && e >= 0) {
        const inst = C.inst[c];
        legs.push({ type: 'ride', trip: (inst / 3) | 0, off: (inst % 3) - 1, k1: C.k[c], k2: C.k[e] + 1, from: s, to: C.to[e], dep: C.dep[c], arr: C.arr[e] });
        s = C.to[e]; lvl = 'A';
      } else return null;
    }
    if (!isT[s]) return null;
    // pēdējais kājāmgājiens bez sekojoša reisa: laiki no iepriekšējā reisa ierašanās
    const j = finalize(legs);
    if (j) for (let i = 0; i < legs.length; i++) if (legs[i].type === 'walk' && i === 0 && !legs[1]) { legs[i].arr = Dd[origin] + legs[i].w; legs[i].dep = Dd[origin]; }
    return j && { ...j, dep: legs[0].dep, arr: legs[legs.length - 1].arr };
  }
  // Līdz `count` variantiem, kas ierodas līdz tA; katrs nākamais ierodas agrāk.
  function planArr(q, count = 5) {
    let t = q.tA, out = [];
    const tr = q.via === 'rail';
    for (let n = 0; n < count + 4 && out.length < count; n++) {
      let j;
      if (tr) {
        j = hubWalks(scanTrArr({ ...q, tA: t }), q);
        if (j && j.rides && j.loop) { t = j.arr - 1; continue; }
      } else {
        const { C, F, best } = scanArr({ ...q, tA: t });
        if (best <= -INF) break;
        let o = -1;
        for (const x of q.origins) if (Dd[x] > -INF && (o < 0 || Dd[x] - OW[x] > Dd[o] - OW[o])) o = x;
        j = hubWalks(extractArr(C, F, o), q);
      }
      if (!j || !j.rides) break;
      if (j.rides > 1 && !q.noAlt && !tr) j.alt = fewerAlt(q, j, j.dep - FEWER_SLACK, t);
      out = out.filter(x => !(x.arr >= j.arr && x.dep <= j.dep));
      if (!out.some(x => x.dep === j.dep && x.arr === j.arr)) out.push(j);
      t = j.arr - 1;
    }
    return withAlts(out.sort((a, b) => a.dep - b.dep), true);
  }

  // ---------- Filtrs "Ar vilcienu": braucieni ar vismaz vienu vilcienu (CSA divos slāņos) ----------
  // Slānis 0 — vēl nav braukts ar vilcienu, slānis 1 — vilciens jau bijis. Autobuss slāni nemaina, vilciens pārceļ uz 1.
  // Galamērķis derīgs tikai 1. slānī. Tā atrod arī jauktus savienojumus (vilciens līdz Skrīveriem + autobuss),
  // ko bieža autobusu maršrutā 5 ātrākie varianti aizsedz. Vilciens skaitās tikai no TR_MIN min brauciena — citādi
  // ātrākais "variants ar vilcienu" ir autobuss + 3–6 min vilciens (Rīga → Zemitāni, Jugla → Šmerlis) + autobuss.
  const TE1 = new Int32Array(nT * 3), TR_MIN = 15;
  function scanTr(q) {
    const { day, t0, origins, targets, maxT = INF, minChange = 5, radius = 500 } = q;
    curMC = minChange;
    setHubs(q);
    const C = conns(day), F = foot(radius), n = nS, N2 = 2 * n;
    LS.fill(INF, 0, N2); LB.fill(INF, 0, N2); LC.fill(-1, 0, N2); LE.fill(-1, 0, N2); LF.fill(-1, 0, N2);
    Tbuf.fill(-1); TE1.fill(-1); isT.fill(0);
    for (const t of targets) isT[t] = 1;
    let best = INF;
    const relax = (s, a, k, ride) => {
      for (let j = F.start[s]; j < F.start[s + 1]; j++) {
        const v = F.to[j], x = k * n + v, t = a + F.w[j];
        if (t < LS[x] && t <= maxT) {
          LS[x] = t; LB[x] = a + (ride ? chg(F, j, minChange) : Math.max(F.w[j], minChange)); LC[x] = -1; LF[x] = s;
          if (k && isT[v] && t + TW[v] < best) best = t + TW[v];
        }
      }
    };
    const upd = (k, v, a, i, e, kb) => {
      const x = k * n + v;
      if (a >= LS[x]) return;
      LS[x] = a; LB[x] = a + minChange; LC[x] = i; LE[x] = e; LF[x] = -1; LK[x] = kb;
      if (k && isT[v] && a + TW[v] < best) best = a + TW[v];
      relax(v, a, k, true);
    };
    for (const o of origins) { const t = t0 + OW[o]; if (t < LS[o]) { LS[o] = t; LB[o] = t; LF[o] = -2; } }
    for (const o of origins) if (LF[o] === -2) relax(o, LS[o], 0, false);
    let lo = 0, hi = C.n;
    while (lo < hi) { const m = (lo + hi) >> 1; if (C.dep[m] < t0) lo = m + 1; else hi = m; }
    for (let i = lo; i < C.n; i++) {
      const d = C.dep[i];
      if (d >= best || d > maxT) break;
      const ti = C.inst[i], u = C.from[i];
      if (Tbuf[ti] < 0 && LB[u] <= d) Tbuf[ti] = i;
      if (TE1[ti] < 0 && LB[n + u] <= d) TE1[ti] = i;
      if (Tbuf[ti] < 0 && TE1[ti] < 0) continue;
      const a = C.arr[i], v = C.to[i];
      if (a > maxT) continue;
      const b0 = Tbuf[ti], b1 = TE1[ti];
      if (b0 >= 0) upd(tRail[(ti / 3) | 0] && a - C.dep[b0] >= TR_MIN ? 1 : 0, v, a, i, b0, 0);
      if (b1 >= 0) upd(1, v, a, i, b1, 1);
    }
    let tg = -1;
    for (const t of targets) if (LS[n + t] < INF && (tg < 0 || LS[n + t] + TW[t] < LS[n + tg] + TW[tg])) tg = t;
    if (tg < 0) return null;
    const legs = [];
    let s = tg, k = 1, g = 0;
    while (LF[k * n + s] !== -2 && g++ < 80) {
      const x = k * n + s;
      if (LF[x] >= 0) {
        const p = LF[x];
        let m = 0, w = 0;
        for (let j = F.start[p]; j < F.start[p + 1]; j++) if (F.to[j] === s) { m = F.dm[j]; w = F.w[j]; break; }
        legs.push({ type: 'walk', from: p, to: s, m, w, arr: LS[x] });
        s = p;
      } else if (LC[x] >= 0) {
        const c = LC[x], e = LE[x], inst = C.inst[c];
        legs.push({ type: 'ride', trip: (inst / 3) | 0, off: (inst % 3) - 1, k1: C.k[e], k2: C.k[c] + 1, from: C.from[e], to: s, dep: C.dep[e], arr: C.arr[c] });
        s = C.from[e]; k = LK[x];
      } else return null;
    }
    if (k !== 0) return null;
    legs.reverse();
    return finalizeTr(legs);
  }
  // apgrieztais variants ("ierasties līdz" un vēlākā izbraukšana ar to pašu ierašanos); slānis 1 — atlikušajā ceļā ir vilciens
  const N2 = 2 * nS, RD = new Int32Array(N2), RA = new Int32Array(N2), RB = new Int32Array(N2),
    rDc = new Int32Array(N2), rDe = new Int32Array(N2), rDf = new Int32Array(N2), rDk = new Int8Array(N2),
    rAc = new Int32Array(N2), rAe = new Int32Array(N2), rAf = new Int32Array(N2), rAk = new Int8Array(N2),
    rBc = new Int32Array(N2), rBe = new Int32Array(N2), rBk = new Int8Array(N2);
  function scanTrArr(q) {
    const { day, tA, origins, targets, minChange = 5, radius = 500 } = q;
    curMC = minChange;
    setHubs(q);
    const C = conns(day), F = foot(radius), O = byArr(C), NEG = -INF, n = nS;
    RD.fill(NEG); RA.fill(NEG); RB.fill(NEG); rDc.fill(-1); rDe.fill(-1); rDf.fill(-1); rAc.fill(-1); rAe.fill(-1); rAf.fill(-1); rBc.fill(-1); rBe.fill(-1);
    isO.fill(0); isT.fill(0); Tbuf.fill(-1); TE1.fill(-1);
    for (const o of origins) isO[o] = 1;
    let best = NEG;
    for (const t of targets) { isT[t] = 1; RD[t] = tA - TW[t]; RA[t] = tA - TW[t]; }
    for (const t of targets) for (let j = F.start[t]; j < F.start[t + 1]; j++) {
      const v = F.to[j], w = tA - TW[t] - F.w[j];
      if (w > RD[v]) { RD[v] = w; rDf[v] = t; rDc[v] = -1; }
      if (w > RA[v]) { RA[v] = w; rAf[v] = t; rAc[v] = -1; }
    }
    const upd = (k, s, d, c, e, ke) => {
      const x = k * n + s;
      if (d > RD[x]) { RD[x] = d; rDc[x] = c; rDe[x] = e; rDk[x] = ke; rDf[x] = -1; if (k && isO[s] && d - OW[s] > best) best = d - OW[s]; }
      if (d > RB[x]) { RB[x] = d; rBc[x] = c; rBe[x] = e; rBk[x] = ke; }
      if (d - minChange > RA[x]) { RA[x] = d - minChange; rAc[x] = c; rAe[x] = e; rAk[x] = ke; rAf[x] = -1; }
      for (let j = F.start[s]; j < F.start[s + 1]; j++) {
        const v = F.to[j], y = k * n + v, vD = d - F.w[j], vA = d - chg(F, j, minChange);
        if (vD > RD[y]) { RD[y] = vD; rDf[y] = s; rDc[y] = -1; if (k && isO[v] && vD - OW[v] > best) best = vD - OW[v]; }
        if (vA > RA[y]) { RA[y] = vA; rAf[y] = s; rAc[y] = -1; }
      }
    };
    let lo = 0, hi = C.n;
    while (lo < hi) { const m = (lo + hi) >> 1; if (C.arr[O[m]] > tA) lo = m + 1; else hi = m; }
    for (let j = lo; j < C.n; j++) {
      const c = O[j];
      if (C.arr[c] <= best) break;
      const ti = C.inst[c], v = C.to[c];
      if (Tbuf[ti] < 0 && C.arr[c] <= RA[v]) Tbuf[ti] = c;
      if (TE1[ti] < 0 && C.arr[c] <= RA[n + v]) TE1[ti] = c;
      if (Tbuf[ti] < 0 && TE1[ti] < 0) continue;
      const d = C.dep[c], s = C.from[c];
      const e0 = Tbuf[ti], e1 = TE1[ti];
      if (e0 >= 0) upd(tRail[(ti / 3) | 0] && C.arr[e0] - d >= TR_MIN ? 1 : 0, s, d, c, e0, 0);
      if (e1 >= 0) upd(1, s, d, c, e1, 1);
    }
    let o = -1;
    for (const x of origins) if (RD[n + x] > NEG && (o < 0 || RD[n + x] - OW[x] > RD[n + o] - OW[o])) o = x;
    if (o < 0) return null;
    const legs = [];
    let s = o, k = 1, lvl = 'D', g = 0;
    while (!(isT[s] && k === 0) && g++ < 80) {
      const x = k * n + s;
      const c = lvl === 'D' ? rDc[x] : lvl === 'A' ? rAc[x] : rBc[x], e = lvl === 'D' ? rDe[x] : lvl === 'A' ? rAe[x] : rBe[x],
        f = lvl === 'D' ? rDf[x] : lvl === 'A' ? rAf[x] : -1, ke = lvl === 'D' ? rDk[x] : lvl === 'A' ? rAk[x] : rBk[x];
      if (f >= 0) {
        let m = 0, w = 0;
        for (let j = F.start[s]; j < F.start[s + 1]; j++) if (F.to[j] === f) { m = F.dm[j]; w = F.w[j]; break; }
        legs.push({ type: 'walk', from: s, to: f, m, w, arr: 0 });
        s = f; lvl = 'B';
      } else if (c >= 0 && e >= 0) {
        const inst = C.inst[c];
        legs.push({ type: 'ride', trip: (inst / 3) | 0, off: (inst % 3) - 1, k1: C.k[c], k2: C.k[e] + 1, from: s, to: C.to[e], dep: C.dep[c], arr: C.arr[e] });
        s = C.to[e]; k = ke; lvl = 'A';
      } else return null;
    }
    if (!isT[s] || k !== 0) return null;
    const j = finalizeTr(legs);
    if (j && legs.length === 1 && legs[0].type === 'walk') { legs[0].dep = RD[n + o]; legs[0].arr = legs[0].dep + legs[0].w; }
    return j && { ...j, dep: legs[0].dep, arr: legs[legs.length - 1].arr };
  }
  // kā finalize, bet saīsināšana nedrīkst izmest (vai saīsināt) vienīgo vilcienu
  // `loop` — brauciens atgriežas jau apmeklētā pieturā (vilciens Rīga → Imanta → Rīga tikai tāpēc, lai būtu vilciens)
  function finalizeTr(legs) {
    const keep = legs.map(L => ({ ...L }));
    let j = finalize(legs);
    if (!(j && j.legs.some(L => L.type === 'ride' && tRail[L.trip] && L.arr - L.dep >= TR_MIN))) {
      timeWalks(keep);
      const rides = keep.filter(l => l.type === 'ride');
      j = rides.length ? { legs: keep, dep: keep[0].dep, arr: keep[keep.length - 1].arr, transfers: rides.length - 1, rides: rides.length } : null;
    }
    if (j) { const seen = new Set([j.legs[0].from]); for (const L of j.legs) { if (seen.has(L.to)) { j.loop = true; break; } seen.add(L.to); } }
    return j;
  }

  // Sasniedzamība: agrākais ierašanās laiks katrā pieturā līdz maxT.
  function reach(q) {
    scan(q);
    return { S: Int32Array.from(S), journeyTo: target => { const { C, F } = scan({ ...q, targets: [target] }); return hubWalks(extract(C, F, target), q); } };
  }

  // Apgrieztā sasniedzamība: vēlākā izbraukšana no katras pieturas, lai ierastos kādā no q.targets līdz q.tA
  // (-INF — nevar). Statistikai "līdz novada centram līdz 9:00".
  function reachArr(q) {
    scanArr({ ...q, origins: [] });
    return Int32Array.from(Dd);
  }

  // Kurās dienās (no `day`) caur vietas pieturām kursē reisi
  let stopTrips = null;
  function serviceDays(stopsList, day, n = 14) {
    if (!stopTrips) {
      stopTrips = Array.from({ length: nS }, () => []);
      trips.forEach((T, t) => { for (const s of T.s) stopTrips[s].push(t); });
    }
    const set = new Set();
    for (const s of stopsList) for (const t of stopTrips[s]) set.add(t);
    const res = [];
    for (let d = day; d < Math.min(N.days, day + n); d++) {
      let c = 0;
      for (const t of set) if (masks[trips[t].m][d]) c++;
      res.push({ day: d, trips: c });
    }
    return res;
  }

  // ---------- biļešu cenas ----------
  let FR = null;
  function setFares(F) {
    const bin = atob(F.data), data = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
    FR = { pal: F.pal, data, routes: F.routes.map(r => r && { stops: r[0], off: r[1], pos: null }) };
  }
  // Cena centos braucienam ar reisu `t` no pieturas k1 līdz k2 (indeksi reisa secībā); null, ja nav zināma.
  function legPrice(t, k1, k2) {
    if (!FR) return null;
    const T = trips[t], R = FR.routes[T.r];
    if (!R) return null;
    if (!R.pos) { R.pos = new Map(); R.stops.forEach((s, i) => R.pos.set(s, i)); }
    const a = R.pos.get(T.s[k1]), b = R.pos.get(T.s[k2]);
    if (a == null || b == null) return null;
    const v = FR.data[R.off + a * R.stops.length + b];
    return v === 255 ? null : FR.pal[v];
  }

  // pirmās meklēšanas sagatavošana pa daļām (lapa starp tām atlaiž pārlūku); rezultāti paliek kešā
  const warm = (day, radius) => [() => conns(day), () => byArr(conns(day)), () => foot(radius)];

  return { INF, nS, warm, planArr, setFares, legPrice, hasFares: () => !!FR, lat, lon, placeOf, wk, placeWk, trips, masks, isRail, stationR, dist, plan, reach, reachArr, scan, serviceDays };
}
if (typeof module !== 'undefined') module.exports = { makeEngine, unpackNetwork };
