// Sīkdatņu piekrišana + Google Tag Manager (Consent Mode v2, "basic"):
// GTM tiek ielādēts TIKAI pēc lietotāja piekrišanas; bez tās uz Google nekas netiek sūtīts.
// Lokāli (localhost) un iegultā skatā (iframe, piem. claude.ai artefakts) analītika ir izslēgta,
// lai nepiesārņotu datus. Testēšanai: ?ga=1 (ieslēgt) vai ?ga=test (viss, izņemot GTM ielādi).
(() => {
  const GTM_ID = 'GTM-MVTH89SJ', KEY = 'lvbus.consent';
  const q = new URLSearchParams(location.search).get('ga');
  const local = location.protocol === 'file:' || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  let framed = false;
  try { framed = window.top !== window; } catch (e) { framed = true; }
  const enabled = q === '1' || q === 'test' || (!local && !framed);

  window.dataLayer = window.dataLayer || [];
  function gtag() { dataLayer.push(arguments); }
  window.gtag = gtag;
  gtag('consent', 'default', {
    analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied',
    functionality_storage: 'granted', security_storage: 'granted'
  });
  // brauciena saitē (#planotajs?no=…&uz=…) ir meklētās vietas: analītikai nodod tikai sadaļu, bez tām
  const page = () => gtag('set', { page_location: location.href.replace(/(#[^?]*)\?.*$/, '$1') });
  page(); addEventListener('hashchange', page); addEventListener('popstate', page);
  gtag('js', new Date());

  const $ = s => document.getElementById(s);
  const banner = $('cookie'), setBtn = $('ckset');
  if (!enabled) { banner.remove(); setBtn.remove(); return; }

  // josla DOM sākumā: ar tastatūru to sasniedz pirmo, nevis tikai pēc visas lapas
  document.body.prepend(banner);
  const get = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } };
  const save = v => { try { localStorage.setItem(KEY, JSON.stringify({ v, at: new Date().toISOString() })); } catch (e) {} };

  let loaded = false;
  function loadGTM() {
    if (loaded) return;
    loaded = true;
    dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
    if (q === 'test') { console.log('[consent] GTM ielāde izlaista (?ga=test)', GTM_ID); return; }
    const s = document.createElement('script');
    s.async = true; s.src = 'https://www.googletagmanager.com/gtm.js?id=' + GTM_ID;
    document.head.appendChild(s);
  }
  // atsaucot piekrišanu, izdzēš Google Analytics sīkdatnes (_ga, _ga_XXXX)
  function clearGA() {
    const host = location.hostname, parts = host.split('.'), doms = [''];
    for (let i = 0; i < parts.length - 1; i++) { const d = parts.slice(i).join('.'); doms.push(d, '.' + d); }
    for (const c of document.cookie.split(';')) {
      const n = c.split('=')[0].trim();
      if (/^_ga|^_gid$|^_gat/.test(n)) for (const d of doms) document.cookie = `${n}=; Max-Age=0; path=/${d ? '; domain=' + d : ''}`;
    }
  }
  function apply(v) {
    if (v === 'granted') { gtag('consent', 'update', { analytics_storage: 'granted' }); loadGTM(); }
    else { gtag('consent', 'update', { analytics_storage: 'denied' }); clearGA(); }
  }

  let opener = null;
  // no iestatījumiem: parāda pašreizējo izvēli; fokuss uz virsrakstu, lai neviena poga netiktu izcelta
  function open(fromBtn) {
    opener = fromBtn ? setBtn : null;
    const c = get(), st = $('ckstate');
    st.hidden = !c;
    if (c) { $('cknowyes').hidden = c.v !== 'granted'; $('cknowno').hidden = c.v === 'granted'; }
    banner.hidden = false;
    // fokusēti elementi lapas apakšā nepaliek zem fiksētās joslas
    requestAnimationFrame(() => { document.documentElement.style.scrollPaddingBottom = banner.offsetHeight + 12 + 'px'; });
    if (fromBtn) $('ckh').focus();
  }
  function choose(v) {
    save(v); apply(v); banner.hidden = true;
    document.documentElement.style.scrollPaddingBottom = '';
    // fokuss nepazūd uz <body>: atpakaļ uz pogu, ar ko atvēra, vai uz lapas saturu
    (opener || $('main'))?.focus({ preventScroll: true });
  }
  $('ckyes').onclick = () => choose('granted');
  $('ckno').onclick = () => choose('denied');
  setBtn.onclick = () => open(true);
  banner.addEventListener('keydown', e => { if (e.key === 'Escape' && opener) { banner.hidden = true; document.documentElement.style.scrollPaddingBottom = ''; opener.focus(); } });

  const c = get();
  if (c && (c.v === 'granted' || c.v === 'denied')) apply(c.v); else open(false);
})();
