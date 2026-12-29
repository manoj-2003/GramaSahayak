import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync, readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createSarvam, SarvamError } from './sarvam.mjs';
import { createSearch } from './search.mjs';
import { LANGUAGES, SELECT_ABOVE, selectMessages, selected, askMessages, documentMessages, cleanReply, hideIds, checkReply, checkWebReply, checkLanguage, ownScript, notFound, webMessages, webSources, speechText } from './assistant.mjs';

const PUBLIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/strings.js': ['strings.js', 'text/javascript; charset=utf-8'],
  '/tour.js': ['tour.js', 'text/javascript; charset=utf-8'],
  '/voice.js': ['voice.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/icon.svg': ['icon.svg', 'image/svg+xml'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'],
};
for (const l of Object.keys(LANGUAGES).map(l => l.slice(0, 2))) for (const n of [0, 1, 2, 3, 4]) PUBLIC[`/guide/${l}-${n}.mp3`] = [`guide/${l}-${n}.mp3`, 'audio/mpeg'];
const HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self'; media-src 'self' blob: data:; img-src 'self' blob: data:; frame-ancestors 'none'",
};

class HttpError extends Error { constructor(status, code) { super(code); this.status = status; this.code = code; } }

async function body(req, limit) {
  const chunks = []; let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new HttpError(413, 'too_large');
    chunks.push(c);
  }
  if (!size) throw new HttpError(400, 'empty');
  return Buffer.concat(chunks);
}
async function json(req) {
  let v;
  try { v = JSON.parse((await body(req, 100_000)).toString('utf8')); } catch (e) { throw e instanceof HttpError ? e : new HttpError(400, 'bad_json'); }
  if (!v || typeof v !== 'object') throw new HttpError(400, 'bad_json');
  return v;
}
const language = v => { if (!Object.hasOwn(LANGUAGES, v)) throw new HttpError(400, 'bad_language'); return v; };
const text = (v, max) => { if (typeof v !== 'string' || !v.trim() || v.length > max) throw new HttpError(400, 'bad_text'); return v.trim(); };

export function loadSchemes(dir = new URL('./data/', import.meta.url)) {
  const all = readdirSync(dir).filter(f => f.endsWith('.json')).sort().flatMap(f => JSON.parse(readFileSync(new URL(f, dir), 'utf8')));
  const ids = new Set(all.map(s => s.id));
  if (ids.size !== all.length) throw new Error('Two entries in data/ share an id');
  return all;
}

export function createApp({ sarvam, schemes, search = null, trustProxy = false, perMinute = 40 }) {
  async function reply(messages, lang, documentText = '', fromDocument = false) {
    const raw = await sarvam.chatJson(messages, r => { const ok = checkReply(r, messages, schemes, documentText); return ok === true ? checkLanguage(r, lang) : ok; });
    const r = cleanReply(raw, schemes, fromDocument || Boolean(documentText && raw.from_document === true));
    for (const k of ['answer', 'documents', 'steps', 'suggestions']) r[k] = ownScript(hideIds(r[k], documentText), lang);
    return r;
  }
  async function webReply(question, lang, history, query) {
    try {
      const results = await search(query);
      if (!results.length) return null;
      const messages = webMessages({ text: question, language: lang, history, results });
      const raw = await sarvam.chatJson(messages, r => { const ok = checkWebReply(r, messages, results); return ok === true ? checkLanguage(r, lang) : ok; });
      const sources = webSources(raw, results);
      if (!sources.length) return null;
      const r = cleanReply(raw, []);
      for (const k of ['answer', 'documents', 'steps', 'suggestions']) r[k] = ownScript(r[k], lang);
      return { ...r, sources };
    } catch (e) { console.error('Web search:', e.message); return null; } // answer without the web instead
  }
  const hits = new Map();
  function limit(req) {
    const now = Date.now();
    if (hits.size > 5000) for (const [k, h] of hits) if (now - h.start > 60000) hits.delete(k);
    // The last entry is the one our own proxy added; earlier ones can be forged.
    const ip = (trustProxy && req.headers['x-forwarded-for']?.split(',').at(-1).trim()) || req.socket.remoteAddress;
    let h = hits.get(ip);
    if (!h || now - h.start > 60000) hits.set(ip, h = { start: now, n: 0 });
    if (++h.n > perMinute) throw new HttpError(429, 'slow_down');
  }

  const routes = {
    async '/api/transcribe'(req, url) {
      const type = req.headers['content-type'] ?? '';
      if (!/^(audio|video)\//.test(type)) throw new HttpError(415, 'bad_type');
      const lang = language(url.searchParams.get('lang'));
      return sarvam.transcribe(await body(req, 5_000_000), type, lang);
    },
    async '/api/ask'(req) {
      const b = await json(req);
      const history = (Array.isArray(b.history) ? b.history : []).slice(-6)
        .filter(h => h && ['user', 'assistant'].includes(h.role) && typeof h.text === 'string')
        .map(h => ({ role: h.role, text: h.text.slice(0, 2000) }));
      while (history.length && history[0].role !== 'user') history.shift();
      const question = text(b.text, 1000), lang = language(b.lang);
      const aboutDocument = typeof b.documentText === 'string' && b.documentText !== '';
      let relevant = schemes;
      if (schemes.length > SELECT_ABOVE || (search && !aboutDocument)) {
        const route = await sarvam.chatJson(selectMessages({ language: lang, text: question, history, schemes }), r => Array.isArray(r.ids));
        relevant = selected(route, schemes);
        if (search && !aboutDocument && route.covered !== true && typeof route.search_query === 'string') {
          const found = await webReply(question, lang, history, route.search_query);
          if (found) return found;
        }
      }
      const documentText = typeof b.documentText === 'string' ? b.documentText.slice(0, 12000) : '';
      return await reply(askMessages({
        text: question, language: lang, history, schemes: relevant,
        documentText,
      }), lang, documentText).catch(e => { if (e.rejected) return notFound(lang); throw e; });
    },
    async '/api/document'(req, url) {
      const type = (req.headers['content-type'] ?? '').split(';')[0];
      if (!['image/jpeg', 'image/png', 'application/pdf'].includes(type)) throw new HttpError(415, 'bad_type');
      const lang = language(url.searchParams.get('lang'));
      const documentText = (await sarvam.readDocument(await body(req, 10_000_000), type, lang)).slice(0, 12000);
      if (!documentText) throw new HttpError(422, 'unreadable');
      const explained = await reply(documentMessages({ documentText, language: lang, schemes }), lang, documentText, true);
      return { ...explained, documentText };
    },
    async '/api/speak'(req) {
      const b = await json(req);
      return sarvam.speak(speechText(text(b.text, 6000)), language(b.lang));
    },
  };

  return http.createServer(async (req, res) => {
    let url;
    const send = (status, type, data) => { res.writeHead(status, { ...HEADERS, 'Content-Type': type, 'Cache-Control': type.includes('json') || (type.startsWith('audio') && !url?.pathname.startsWith('/guide/')) ? 'no-store' : 'no-cache' }); res.end(data); };
    try {
      url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && Object.hasOwn(PUBLIC, url.pathname)) {
        const [file, type] = PUBLIC[url.pathname];
        return send(200, type, await readFile(new URL(`./public/${file}`, import.meta.url)));
      }
      if (req.method === 'GET' && url.pathname === '/health') return send(200, 'application/json', '{"ok":true}');
      if (req.method !== 'POST' || !Object.hasOwn(routes, url.pathname)) throw new HttpError(404, 'not_found');
      limit(req);
      const out = await routes[url.pathname](req, url);
      if (Buffer.isBuffer(out)) return send(200, 'audio/mpeg', out);
      send(200, 'application/json; charset=utf-8', JSON.stringify(out));
    } catch (e) {
      // Log the failure, never what the user said or photographed.
      if (!(e instanceof HttpError)) console.error(`${req.method} ${req.url.split('?')[0]}:`, e instanceof SarvamError ? `Sarvam ${e.status} ${e.message}` : e);
      const status = e instanceof HttpError ? e.status : e instanceof SarvamError ? (e.status === 422 ? 422 : e.status === 429 ? 429 : 502) : 500;
      const code = e instanceof HttpError ? e.code : status === 422 ? 'unreadable' : status === 429 ? 'slow_down' : 'upstream';
      if (status === 413) res.setHeader('Connection', 'close');
      if (!res.headersSent) send(status, 'application/json', JSON.stringify({ error: code }));
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.env.SARVAM_API_KEY) { console.error('SARVAM_API_KEY is missing. Copy .env.example to .env and add it.'); process.exit(1); }
  const schemes = loadSchemes();
  const port = Number(process.env.PORT) || 3000;
  createApp({ sarvam: createSarvam({ apiKey: process.env.SARVAM_API_KEY }), schemes, search: process.env.SERPAPI_KEY ? createSearch({ apiKey: process.env.SERPAPI_KEY }) : null, trustProxy: process.env.TRUST_PROXY === '1' })
    .listen(port, () => console.log(`GramaSahayak: http://localhost:${port} (${schemes.length} schemes, web search ${process.env.SERPAPI_KEY ? 'on' : 'off'})`));
}
