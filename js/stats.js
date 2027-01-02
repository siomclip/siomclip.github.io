// Ziyaret ve izlenme sayaçları. Tek kaynak yayın sunucusudur (/api/views);
// sunucunun güncel adresi streamer_url.txt dosyasından okunur.
window.SiomStats = (function () {
  const VIEW_WINDOW = 6 * 60 * 60 * 1000; // aynı içerik aynı tarayıcıda 6 saatte bir sayılır
  const VISIT_WINDOW = 30 * 60 * 1000;    // 30 dk ara verilirse yeni ziyaret
  let host = '';

  // Elle yazılmış eski başlangıç değerlerini tarayıcıdan temizle
  try {
    Object.keys(localStorage)
      .filter(k => k.startsWith('siom_views_') || k === 'siom_site_visits')
      .forEach(k => localStorage.removeItem(k));
  } catch (e) {}

  async function fetchTextSafe(url, opts, timeoutMs = 4000) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const tid = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const res = await fetch(url, { cache: 'no-store', ...(opts || {}), ...(ctrl ? { signal: ctrl.signal } : {}) });
      if (!res.ok) return '';
      const txt = (await res.text()).trim().replace(/\/+$/, '');
      return txt.startsWith('https://') ? txt : '';
    } catch (e) {
      return '';
    } finally {
      if (tid) clearTimeout(tid);
    }
  }

  async function isHostOnline(candidate, timeoutMs = 3500) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const tid = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const res = await fetch(candidate + '/', { cache: 'no-store', ...(ctrl ? { signal: ctrl.signal } : {}) });
      return res.ok;
    } catch (e) {
      return false;
    } finally {
      if (tid) clearTimeout(tid);
    }
  }

  async function resolveHost() {
    const bust = Date.now();
    // Same-origin GitHub Pages + zero-CDN GitHub API raw + raw.githubusercontent fallback
    const [pagesUrl, apiUrl, rawUrl] = await Promise.all([
      fetchTextSafe('streamer_url.txt?t=' + bust),
      fetchTextSafe('https://api.github.com/repos/siomclip/siomclip.github.io/contents/streamer_url.txt?t=' + bust, {
        headers: { Accept: 'application/vnd.github.raw+json' }
      }),
      fetchTextSafe('https://raw.githubusercontent.com/siomclip/siomclip.github.io/main/streamer_url.txt?t=' + bust)
    ]);

    const candidates = [];
    for (const u of [pagesUrl, apiUrl, rawUrl]) {
      if (u && !candidates.includes(u)) candidates.push(u);
    }
    if (candidates.length === 0) return host;
    if (candidates.length === 1) return (host = candidates[0]);

    // Multiple candidates during CDN propagation: pick the live reachable tunnel
    const checks = await Promise.all(candidates.map(async u => ({ u, ok: await isHostOnline(u) })));
    const alive = checks.find(c => c.ok);
    return (host = alive ? alive.u : candidates[0]);
  }

  const hostReady = resolveHost();

  async function api(path, options) {
    await hostReady;
    if (!host) return null;
    try {
      const res = await fetch(host + path, options);
      const data = await res.json();
      return res.ok && data.success ? data : null;
    } catch (e) {
      return null;
    }
  }

  // Aynı filmin farklı kopyaları (dönme dolap, koleksiyon) tek sayaçta toplanır
  function viewsId(id) {
    if (!id) return '';
    if (id.endsWith('-movie')) return id.replace(/-movie$/, '-single');
    if (/^m\d+f\d+$/.test(id)) return id + '-single';
    return id;
  }

  async function countOnce(key, windowMs, path) {
    const now = Date.now();
    try {
      if (now - Number(localStorage.getItem(key) || 0) < windowMs) return;
      localStorage.setItem(key, String(now));
    } catch (e) {}
    const ok = await api(path, { method: 'POST', keepalive: true });
    // Sunucuya ulaşmadıysa sayılmış gibi davranma
    if (!ok) try { localStorage.removeItem(key); } catch (e) {}
  }

  return {
    hostReady,
    resolveHost,
    viewsId,
    fetchStats: () => api('/api/views', { cache: 'no-store' }),
    countVisit: () => countOnce('siom_last_visit', VISIT_WINDOW, '/api/visits/increment'),
    countView: (id) => {
      const target = viewsId(id);
      return target ? countOnce('siom_seen_' + target, VIEW_WINDOW, '/api/views/' + encodeURIComponent(target) + '/increment') : Promise.resolve();
    },
    sendRequest: (type, title) => api('/api/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, title })
    })
  };
})();
