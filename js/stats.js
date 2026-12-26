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

  async function resolveHost() {
    const sources = [
      'https://raw.githubusercontent.com/siomclip/siomclip.github.io/main/streamer_url.txt?t=' + Math.floor(Date.now() / 15000),
      'streamer_url.txt'
    ];
    for (const src of sources) {
      try {
        const res = await fetch(src, { cache: 'no-store' });
        const url = res.ok ? (await res.text()).trim().replace(/\/+$/, '') : '';
        if (url.startsWith('https://')) return (host = url);
      } catch (e) {}
    }
    return host;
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
