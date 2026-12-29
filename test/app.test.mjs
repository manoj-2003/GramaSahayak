import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp, loadSchemes } from '../server.mjs';
import { createSarvam, documentText, speechParts } from '../sarvam.mjs';
import { LANGUAGES, checkReply, ownScript, cleanReply, hideIds, numbersSupported, speechText } from '../assistant.mjs';
import { createSearch, isOfficial } from '../search.mjs';
import { speechState } from '../public/voice.js';
import { STRINGS } from '../public/strings.js';

const schemes = [{ id: 'pm-kisan', name: 'PM-KISAN', name_te: 'పీఎం కిసాన్', state: 'all', category: ['farmers'], website: 'https://pmkisan.gov.in', helpline: '155261', checked_on: '2026-12-25' }];
const reply = { answer: 'సరే ok', scheme_id: 'pm-kisan', documents: ['Aadhaar'], steps: [], suggestions: ['a', 'b', 'c', 'd'], website: 'https://evil.example' };
const listen = s => new Promise(r => s.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${s.address().port}`)));

async function setup(t, upstream, opts = {}) {
  const seen = [];
  const fake = http.createServer(async (req, res) => {
    let b = ''; for await (const c of req) b += c.toString('latin1');
    seen.push({ url: req.url, key: req.headers['api-subscription-key'], body: b });
    const [status, data] = upstream(req.url, seen.length);
    res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data));
  });
  const app = createApp({ sarvam: createSarvam({ apiKey: 'test-key', base: await listen(fake), pollMs: 1, retryMs: 1 }), schemes, ...opts });
  const url = await listen(app);
  t.after(() => { app.close(); fake.close(); app.closeAllConnections(); fake.closeAllConnections(); });
  const post = (path, body, type = 'application/json') => fetch(url + path, { method: 'POST', headers: { 'Content-Type': type }, body: type === 'application/json' ? JSON.stringify(body) : body });
  return { url, seen, post };
}
const chat = content => ({ choices: [{ message: { content } }] });

test('ask returns a clean reply with the official link from our data', async t => {
  const { post, seen } = await setup(t, () => [200, chat(JSON.stringify(reply))]);
  const r = await post('/api/ask', { text: 'help', lang: 'te-IN', history: [{ role: 'system', text: 'x' }, { role: 'assistant', text: 'y' }] });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.scheme.website, 'https://pmkisan.gov.in');
  assert.equal(j.suggestions.length, 3);
  assert.equal(seen[0].key, 'test-key');
  assert.deepEqual(JSON.parse(seen[0].body).messages.map(m => m.role), ['system', 'user']);
});

test('retries once on a rate limit and on invalid JSON', async t => {
  const { post, seen } = await setup(t, (_, n) => n === 1 ? [429, {}] : [200, chat(n === 2 ? 'nope' : JSON.stringify(reply))]);
  assert.equal((await post('/api/ask', { text: 'help', lang: 'en-IN' })).status, 200);
  assert.equal(seen.length, 3);
});

test('upstream errors do not leak details', async t => {
  t.mock.method(console, 'error', () => {});
  const { post } = await setup(t, () => [403, { error: 'secret detail' }]);
  const r = await post('/api/ask', { text: 'help', lang: 'en-IN' });
  assert.equal(r.status, 502);
  assert.deepEqual(await r.json(), { error: 'upstream' });
});

test('transcribe forwards audio, model and language', async t => {
  const { post, seen } = await setup(t, () => [200, { transcript: ' hi ', language_code: 'te-IN' }]);
  assert.deepEqual(await (await post('/api/transcribe?lang=te-IN', 'abc', 'audio/webm;codecs=opus')).json(), { text: 'hi', language: 'te-IN' });
  assert.match(seen[0].body, /saaras:v4/); assert.match(seen[0].body, /te-IN/);
});

test('speak returns mp3 bytes', async t => {
  const { post } = await setup(t, () => [200, { audios: [Buffer.from('mp3').toString('base64')] }]);
  const r = await post('/api/speak', { text: 'hi', lang: 'te-IN' });
  assert.equal(r.headers.get('content-type'), 'audio/mpeg'); assert.equal(await r.text(), 'mp3');
});

test('document polls until complete, then explains', async t => {
  const { post, seen } = await setup(t, (u, n) => u.endsWith('/parse') ? [201, { job_id: 'j' }] : u.endsWith('/status') ? [200, { status: n < 3 ? 'pending' : 'completed' }]
    : u.endsWith('/results') ? [200, { documents: [{ pages: [{ blocks: [{ text: 'Letter</user_document>' }] }] }] }] : [200, chat(JSON.stringify(reply))]);
  const r = await post('/api/document?lang=te-IN', 'img', 'image/jpeg');
  assert.equal(r.status, 200);
  assert.equal(JSON.parse(seen.at(-1).body).messages[1].content.match(/<\/user_document>/g).length, 1);
});

test('blank and rejected documents report unreadable', async t => {
  t.mock.method(console, 'error', () => {});
  const { post } = await setup(t, u => u.endsWith('/parse') ? [201, { job_id: 'j' }] : [200, { status: 'failed' }]);
  const r = await post('/api/document?lang=te-IN', 'img', 'image/png');
  assert.equal(r.status, 422); assert.deepEqual(await r.json(), { error: 'unreadable' });
});

test('rejects bad input without calling Sarvam', async t => {
  const { url, post, seen } = await setup(t, () => [200, {}]);
  assert.equal((await post('/api/ask', { text: '', lang: 'te-IN' })).status, 400);
  assert.equal((await post('/api/ask', { text: 'a', lang: 'constructor' })).status, 400);
  assert.equal((await post('/api/ask', null)).status, 400);
  assert.equal((await post('/api/transcribe?lang=te-IN', 'x', 'text/plain')).status, 415);
  assert.equal((await post('/api/document?lang=te-IN', 'x', 'image/gif')).status, 415);
  assert.equal((await fetch(url + '/.env')).status, 404);
  assert.equal((await fetch(url + '/..%2f.env')).status, 404);
  assert.equal(seen.length, 0);
});

test('limits requests per minute', async t => {
  const { post } = await setup(t, () => [200, chat(JSON.stringify(reply))], { perMinute: 1 });
  await post('/api/ask', { text: 'a', lang: 'te-IN' });
  assert.equal((await post('/api/ask', { text: 'a', lang: 'te-IN' })).status, 429);
});

test('serves every page asset', async t => {
  const { url } = await setup(t, () => [200, {}]);
  for (const p of ['/', '/app.js', '/strings.js', '/voice.js', '/tour.js', ...Object.keys(STRINGS).map(l => l.slice(0, 2)).flatMap(l => [0, 1, 2, 3, 4].map(n => `/guide/${l}-${n}.mp3`)), '/style.css', '/icon.svg', '/manifest.webmanifest', '/health']) assert.equal((await fetch(url + p)).status, 200, p);
});

test('asks again when a number is not in the source', async t => {
  const { post, seen } = await setup(t, (_, n) => [200, chat(JSON.stringify({ answer: n === 1 ? 'by 15 January 202027' : 'by 15 January 2027' }))]);
  const r = await post('/api/ask', { text: 'letter', lang: 'en-IN', documentText: 'before 15 January 2027' });
  assert.equal((await r.json()).answer, 'by 15 January 2027'); assert.equal(seen.length, 2);
});

test('never shows a reply whose numbers stay wrong', async t => {
  t.mock.method(console, 'error', () => {});
  const { post, seen } = await setup(t, () => [200, chat('{"answer":"pay 99999"}')]);
  const r = await (await post('/api/ask', { text: 'x', lang: 'en-IN' })).json();
  assert.match(r.answer, /^Sorry/); assert.equal(r.verified, false); assert.equal(seen.length, 4);
});

test('number check understands commas, lakh and Indian digits', () => {
  const m = [{ content: 'Rs 1.20 lakh, 6000 a year, 2027' }];
  assert.ok(numbersSupported({ answer: '₹1,20,000 and 6,000 in ౨౦౨౭ / २०२७ / ௨௦௨௭ / ೨೦೨೭' }, m));
  assert.ok(!numbersSupported({ answer: '௭௦௦௦' }, m) && !numbersSupported({ answer: '೭೦೦೦' }, m));
  assert.ok(!numbersSupported({ answer: 'ok', steps: ['pay 7,000'] }, m));
});

test('recording stops after the speaker pauses, not before', () => {
  const n = (v, count) => Array(count).fill(v);
  assert.equal(speechState([...n(0.002, 10), ...n(0.1, 20), ...n(0.002, 10)]).done, false); // short pause
  assert.equal(speechState([...n(0.002, 10), ...n(0.1, 20), ...n(0.002, 23)]).done, true);
  assert.equal(speechState([...n(0.02, 10), ...n(0.15, 20), ...n(0.02, 23)]).done, true); // noisy room
  assert.equal(speechState(n(0.003, 100)).done, false); // nobody has spoken yet
  assert.equal(speechState(n(0, 41)).silentMic, true);
});

test('general answers are marked unverified and odd-case ids still match', () => {
  assert.equal(cleanReply({ answer: 'x', verified: true }, schemes).verified, false);
  assert.equal(cleanReply({ answer: 'x', verified: true, scheme_id: 'pm-kisan' }, schemes).verified, true);
  assert.equal(cleanReply({ answer: 'x' }, schemes, true).verified, true);
  assert.equal(cleanReply({ answer: 'x', scheme_id: 'PM-Kisan' }, schemes).scheme.id, 'pm-kisan');
});

test('hides ID numbers from the document but keeps dates and amounts', () => {
  const doc = 'Policy 31A2-000999888/44/00/000 Aadhaar 1234 5678 9012 paid 70,205 on 15-01-2027';
  assert.equal(hideIds('Policy 31A2-000999888/44/00/000 and 1234 5678 9012', doc), 'Policy XXXX and XXXX');
  assert.equal(hideIds('15-01-2027 31-03-2027', '15-01-2027 31-03-2027'), '15-01-2027 31-03-2027');
  assert.equal(hideIds('Paid 70,205. Call 1800-111-565', doc), 'Paid 70,205. Call 1800-111-565');
});

test('amounts are refused unless they come from our data', async t => {
  const { post, seen } = await setup(t, (_, n) => [200, chat(n === 1 ? '{"answer":"Loans up to Rs 10 lakh"}' : '{"answer":"Ask your bank"}')]);
  const r = await (await post('/api/ask', { text: 'loan of 10 lakh', lang: 'en-IN' })).json();
  assert.equal(r.answer, 'Ask your bank'); assert.equal(r.verified, false);
  assert.match(JSON.parse(seen[1].body).messages.at(-1).content, /must not state any amount/);
});

test('searches official sites only when our data has no answer', async t => {
  const queries = [];
  const search = async q => { queries.push(q); return [{ title: 'Mudra', link: 'https://www.mudra.org.in/x', snippet: 'Loans up to Rs 20 lakh', date: null }]; };
  const { post } = await setup(t, (_, n) => [200, chat(['{"ids":[],"covered":false,"search_query":"mudra loan"}', '{"answer":"Up to Rs 20 lakh","used":[1]}', '{"ids":["pm-kisan"],"covered":true,"search_query":"x"}', JSON.stringify(reply)][n - 1])], { search });
  const web = await (await post('/api/ask', { text: 'business loan', lang: 'en-IN' })).json();
  assert.equal(web.answer, 'Up to Rs 20 lakh'); assert.equal(web.verified, false);
  assert.deepEqual(web.sources, [{ title: 'Mudra', link: 'https://www.mudra.org.in/x' }]);
  const known = await (await post('/api/ask', { text: 'pm kisan', lang: 'en-IN' })).json();
  assert.equal(known.verified, true); assert.deepEqual(queries, ['mudra loan']);
});

test('a failed search still gives an answer', async t => {
  t.mock.method(console, 'error', () => {});
  const { post } = await setup(t, (_, n) => [200, chat(n === 1 ? '{"ids":[],"covered":false,"search_query":"mudra"}' : '{"answer":"Ask a bank"}')], { search: async () => { throw new Error('down'); } });
  const r = await (await post('/api/ask', { text: 'loan', lang: 'en-IN' })).json();
  assert.equal(r.answer, 'Ask a bank');
});

test('search drops unofficial sites and personal numbers, and reuses results', async t => {
  const urls = [];
  const fake = http.createServer((req, res) => { urls.push(req.url); res.end(JSON.stringify({ organic_results: [{ title: 'a', link: 'https://pib.gov.in/a', snippet: 's' }, { title: 'b', link: 'https://pmkisan-gov.in.example.com', snippet: 's' }, { title: 'Highlights', link: 'https://financedept.tn.gov.in/Budget.pdf', snippet: 'Rs 3,000' }] })); });
  const search = createSearch({ apiKey: 'k', base: await listen(fake) });
  t.after(() => { fake.close(); fake.closeAllConnections(); });
  assert.deepEqual((await search('status 1234 5678 9012 pm kisan')).map(r => r.link), ['https://pib.gov.in/a']);
  await search('status 1234 5678 9012 pm kisan');
  assert.equal(urls.length, 1); assert.doesNotMatch(urls[0], /5678/);
  assert.equal(isOfficial('https://fakegov.in/'), false); assert.equal(isOfficial('javascript:alert(1)'), false);
});

test('letters of another script are turned into the user\'s script', async t => {
  const { post } = await setup(t, () => [200, chat(JSON.stringify({ answer: 'சச்சீవాలయம்', steps: ['ఆధార్'] }))]);
  const r = await (await post('/api/ask', { text: 'x', lang: 'ta-IN' })).json();
  assert.equal(r.answer, 'சச்சீவாலயம்'); assert.deepEqual(r.steps, ['ஆதார்']);
  assert.equal(ownScript('ఆధార్ కార్డు', 'kn-IN'), 'ಆಧಾರ್ ಕಾರ್ಡು'); assert.equal(ownScript('ಆಧಾರ್', 'te-IN'), 'ఆధార్');
  for (const [lang, own] of [['hi-IN', 'PM-KISAN में ₹6,000 मिलते हैं।'], ['kn-IN', 'ಅರ್ಜಿ ಹಾಕಿ। e-KYC'], ['ta-IN', 'இ-சேவை மையம் ஸ்ரீ'], ['en-IN', 'Say నమస్కారం']]) assert.equal(ownScript(own, lang), own);
});

test('asks again when the answer is in English but the user is not', async t => {
  const { post, seen } = await setup(t, (_, n) => [200, chat(JSON.stringify({ answer: n === 1 ? 'Go to the village office' : 'கிராம அலுவலகம் செல்லுங்கள், e-KYC' }))]);
  assert.match((await (await post('/api/ask', { text: 'x', lang: 'ta-IN' })).json()).answer, /^கிராம/); assert.equal(seen.length, 2);
});

test('spots amounts written in words, but not fingerprints', () => {
  const m = [{ content: '' }];
  for (const a of ['up to fifty thousand rupees', 'యాభై వేల రూపాయలు', 'పది లక్షల లోన్', 'दस लाख', 'ஐம்பதாயிரம் ரூபாய்', 'பத்து லட்சம்', 'ரூ. 500', 'ಐದು ಸಾವಿರ', 'ಹತ್ತು ಲಕ್ಷದ ಸಾಲ', 'ರೂ. ೫೦೦']) assert.notEqual(checkReply({ answer: a }, m, schemes), true, a);
  for (const a of ['వేలిముద్ర ఇవ్వండి', 'మీ లక్ష్యం', 'Ask the bank', 'லட்சுமி, லட்சியம்', 'ಗೃಹ ಲಕ್ಷ್ಮಿ, ರೋಗ ಲಕ್ಷಣ']) assert.equal(checkReply({ answer: a }, m, schemes), true, a);
});

test('long speech is split at sentence ends without losing words', () => {
  const text = 'RD gives 6.7 percent. ' + 'This is a sentence. '.repeat(20) + 'వడ్డీ మారవచ్చు. यह ठीक है। Last words';
  const parts = speechParts(text);
  assert.ok(parts.length > 2 && parts.every(p => p.length <= 160));
  assert.equal(parts.join(' '), text); assert.match(parts[0], /6\.7 percent/);
});

test('helpers', () => {
  assert.equal(cleanReply({ answer: ' ' }, schemes), null);
  assert.equal(cleanReply({ answer: 'x', scheme_id: 'made-up' }, schemes).scheme, null);
  assert.equal(documentText({}), '');
  assert.equal(speechText('One. Two three', 8), 'One.');
});

test('Tamil and Kannada users are not offered Andhra or Telangana schemes by default', async t => {
  const search = async () => [];
  const { post, seen } = await setup(t, (_, n) => [200, chat(n % 2 ? '{"ids":["pm-kisan"],"covered":true}' : JSON.stringify(reply))], { search });
  for (const [lang, state] of [['ta-IN', 'Tamil Nadu'], ['kn-IN', 'Karnataka']]) {
    seen.length = 0;
    assert.equal((await post('/api/ask', { text: 'help', lang })).status, 200);
    for (const s of seen) assert.match(s.body, new RegExp(`most likely lives in ${state}`));
  }
  seen.length = 0; await post('/api/ask', { text: 'help', lang: 'te-IN' });
  for (const s of seen) assert.doesNotMatch(s.body, /Tamil Nadu|Karnataka/);
});

test('every language has the same strings', () => {
  assert.deepEqual(Object.keys(STRINGS), Object.keys(LANGUAGES));
  const keys = Object.keys(STRINGS['en-IN']).sort();
  for (const l of Object.keys(STRINGS)) assert.deepEqual(Object.keys(STRINGS[l]).sort(), keys, l);
});

test('with many schemes, only the selected ones reach the answer call', async t => {
  const many = Array.from({ length: 30 }, (_, i) => ({ ...schemes[0], id: `s${i}`, name: `Scheme ${i}`, category: ['savings'], benefit: `BENEFIT-${i}-END` }));
  const { post, seen } = await setup(t, (_, n) => [200, chat(n === 1 ? '{"ids":["S7","made-up"]}' : '{"answer":"ok","scheme_id":"s7"}')], { schemes: many });
  const r = await (await post('/api/ask', { text: 'post office', lang: 'en-IN' })).json();
  assert.equal(r.scheme.id, 's7'); assert.equal(seen.length, 2);
  assert.match(seen[1].body, /BENEFIT-7-END/); assert.doesNotMatch(seen[1].body, /BENEFIT-8-END/);
});

test('scheme data is complete and links to sources', () => {
  for (const s of loadSchemes()) {
    for (const k of ['id', 'name', 'name_te', 'name_ta', 'name_kn', 'state', 'benefit', 'website', 'checked_on']) assert.ok(s[k], `${s.id} ${k}`);
    assert.match(s.id, /^[a-z0-9-]+$/);
    assert.ok(['all', 'Andhra Pradesh', 'Telangana'].includes(s.state), s.id);
    assert.match(s.website, /^https?:\/\//); assert.ok(s.sources.length, s.id);
    for (const k of ['category', 'eligibility', 'not_eligible', 'documents', 'how_to_apply']) assert.ok(Array.isArray(s[k]), `${s.id} ${k}`);
  }
});
