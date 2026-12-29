// Google search through SerpApi, limited to official websites. Optional: used only when SERPAPI_KEY is set.
const OFFICIAL = ['gov.in', 'nic.in', 'rbi.org.in', 'mudra.org.in', 'sidbi.in', 'nabard.org', 'pfrda.org.in'];

export function isOfficial(link) {
  try {
    const { protocol, hostname } = new URL(link);
    return /^https?:$/.test(protocol) && OFFICIAL.some(d => hostname === d || hostname.endsWith('.' + d));
  } catch { return false; }
}

// Budget papers list totals and one-time payments, which were mistaken for the regular amount of a scheme.
const isBudget = r => /budget|financedept|\/IBS_|வரவு-செலவு|ಬಜೆಟ್|ఆయవ్యయ|బడ్జెట్|बजट/i.test(`${r.link} ${r.title}`);

export function createSearch({ apiKey, base = 'https://serpapi.com', keepMs = 6 * 3600_000 }) {
  const cache = new Map();
  return async function search(query) {
    // Never send long numbers (Aadhaar, phone, account) to a search engine.
    const q = query.replace(/\d[\d -]{5,}\d/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150);
    if (!q) return [];
    const key = q.toLowerCase(), old = cache.get(key);
    if (old && Date.now() - old.at < keepMs) return old.results;
    const params = new URLSearchParams({ engine: 'google', q: `${q} (site:gov.in OR site:nic.in OR site:rbi.org.in OR site:mudra.org.in)`, gl: 'in', hl: 'en', num: '10', api_key: apiKey });
    let res;
    // The URL holds the key, so errors must not include it.
    try { res = await fetch(`${base}/search.json?${params}`, { signal: AbortSignal.timeout(10000) }); } catch (e) { throw new Error(`Search failed: ${e.name}`); }
    if (!res.ok) throw new Error(`Search failed: HTTP ${res.status}`);
    const results = ((await res.json()).organic_results ?? [])
      .filter(r => isOfficial(r.link) && typeof r.snippet === 'string' && !isBudget(r))
      .slice(0, 8)
      .map(r => ({ title: String(r.title ?? '').slice(0, 200), link: r.link, snippet: r.snippet.slice(0, 600), date: r.date ?? null }));
    if (cache.size >= 500) cache.delete(cache.keys().next().value);
    cache.set(key, { at: Date.now(), results });
    return results;
  };
}
