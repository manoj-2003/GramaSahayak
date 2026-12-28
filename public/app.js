import { STRINGS } from './strings.js';
import { initTour } from './tour.js';
import { STEP_MS, speechState } from './voice.js';
const $ = id => document.getElementById(id);
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';
const player = new Audio();
const bars = Array.from({ length: 25 }, () => $('bars').appendChild(document.createElement('i')));
let lang = 'te-IN', history = [], documentText = '', recorder = null, busy = false, session = 0, toastTimer;
try { const saved = localStorage.getItem('lang'); if (STRINGS[saved]) lang = saved; } catch { /* storage blocked */ }
const t = k => STRINGS[lang][k];

function el(tag, text, cls) { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; }
function render() {
  document.documentElement.lang = lang.slice(0, 2); $('lang').value = lang;
  document.querySelectorAll('[data-t]').forEach(e => { e.textContent = t(e.dataset.t); });
  document.querySelectorAll('[data-label]').forEach(e => e.setAttribute('aria-label', t(e.dataset.label)));
  document.querySelectorAll('[data-ph]').forEach(e => { e.placeholder = t(e.dataset.ph); e.setAttribute('aria-label', t(e.dataset.ph)); });
}
function show(name) {
  for (const s of ['home', 'listen', 'chat']) $(s).hidden = s !== name;
  $('back').hidden = name === 'home'; $('ask').hidden = name === 'listen'; $('talk2').hidden = name !== 'chat';
}
function toast(msg) { $('toast').textContent = msg; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 6000); }
function fail(e) { toast(t(['unreadable', 'slow_down', 'noSpeech'].includes(e.message) ? e.message : 'error')); }

async function post(url, body, type) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': type ?? 'application/json' }, body: type ? body : JSON.stringify(body) });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? 'error');
  return r;
}
// Phones only allow sound that starts from a tap, so unlock the player during the tap.
function unlock() { player.src = SILENCE; player.play().catch(() => {}); }
const spoken = new Map();
async function speak(text) {
  const mine = session, key = lang + text;
  try {
    if (!spoken.has(key)) {
      const blob = await (await post('/api/speak', { text, lang })).blob();
      if (spoken.size >= 20) { const [old, u] = spoken.entries().next().value; URL.revokeObjectURL(u); spoken.delete(old); }
      spoken.set(key, URL.createObjectURL(blob));
    }
    if (mine !== session || recorder) return;
    player.src = spoken.get(key); await player.play();
  } catch (e) { if (e.name !== 'NotAllowedError' && e.name !== 'AbortError') fail(e); }
}

// People who cannot read must hear the warning too.
const caution = r => r.sources.length ? t('fromWeb') : r.verified ? '' : t('unverified');
const aloud = r => `${r.answer} ${caution(r)}`.trim();

function chip(label, onClick) { const b = el('button', label, 'chip'); b.type = 'button'; b.onclick = onClick; return b; }
function card(r) {
  const c = el('article', '', 'card');
  if (r.scheme) c.append(el('h2', lang === 'te-IN' ? r.scheme.name_te || r.scheme.name : r.scheme.name));
  if (caution(r)) c.append(el('p', caution(r), 'note unsure'));
  c.append(el('p', r.answer), chip('🔊 ' + t('listen'), () => { unlock(); speak(aloud(r)); }));
  for (const [key, items, tag] of [['docs', r.documents, 'ul'], ['steps', r.steps, 'ol']]) if (items.length) {
    const list = el(tag); items.forEach(i => list.append(el('li', i))); c.append(el('h3', t(key)), list);
  }
  if (r.sources.length) {
    const row = el('div', '', 'row');
    r.sources.forEach(s => { const a = el('a', '🔗 ' + new URL(s.link).hostname, 'chip'); a.href = s.link; a.title = s.title; a.target = '_blank'; a.rel = 'noopener noreferrer'; row.append(a); });
    c.append(el('h3', t('sources')), row);
  }
  if (r.scheme) {
    const row = el('div', '', 'row');
    if (/^https?:\/\//.test(r.scheme.website ?? '')) { const a = el('a', t('official'), 'chip'); a.href = r.scheme.website; a.target = '_blank'; a.rel = 'noopener noreferrer'; row.append(a); }
    const tel = r.scheme.helpline?.match(/\d[\d -]{2,}\d/)?.[0];
    if (tel) { const a = el('a', `📞 ${t('call')} ${tel}`, 'chip'); a.href = 'tel:' + tel.replace(/[ -]/g, ''); row.append(a); }
    c.append(row, el('p', t('confirm'), 'note'));
  }
  const next = el('div', '', 'row');
  if (r.scheme) next.append(chip(t('eligible'), () => ask(t('eligibleQ'))), chip(t('apply'), () => ask(t('apply'))));
  // For a list of schemes, offer each scheme by name instead of the model's guesses.
  r.related.forEach(s => { const n = lang === 'te-IN' ? s.name_te : s.name; next.append(chip(n, () => ask(n))); });
  if (!r.related.length) r.suggestions.forEach(s => next.append(chip(s, () => ask(s))));
  c.append(next);
  return c;
}
async function exchange(question, waiting, work) {
  if (busy) return;
  busy = true; const mine = session;
  unlock(); show('chat');
  const wait = el('p', t(waiting), 'note');
  // Tapping a question puts it in the text box, so a misheard word can be corrected.
  const mineEl = el('button', question + (waiting === 'thinking' ? ' ✎' : ''), 'me');
  if (waiting === 'thinking') { mineEl.setAttribute('aria-label', `${t('edit')}: ${question}`); mineEl.onclick = () => { $('text').value = question; $('text').focus(); }; }
  $('log').append(mineEl, wait); wait.scrollIntoView({ block: 'end' });
  try {
    const r = await work();
    if (mine !== session) return;
    history.push({ role: 'user', text: question }, { role: 'assistant', text: (r.scheme ? `[${r.scheme.name}] ` : '') + r.answer });
    history = history.slice(-6);
    wait.replaceWith(card(r)); mineEl.scrollIntoView({ block: 'start', behavior: 'smooth' });
    speak(aloud(r));
  } catch (e) { wait.remove(); if (mine === session) fail(e); } finally { if (mine === session) busy = false; }
}
const ask = text => exchange(text, 'thinking', async () => (await post('/api/ask', { text, lang, history, documentText })).json());

async function record() {
  if (busy || recorder) return;
  unlock();
  const audio = new AudioContext(); // must be created during the tap
  let stream;
  busy = true; const mine = session;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
  catch { audio.close(); if (mine === session) { busy = false; toast(t('noMic')); } return; }
  if (mine !== session) { audio.close(); stream.getTracks().forEach(x => x.stop()); return; }
  busy = false; player.pause();
  const chunks = [], rec = recorder = new MediaRecorder(stream);
  const timer = setTimeout(() => rec.state === 'recording' && rec.stop(), 27000); // Sarvam's limit is 30 seconds
  const meter = audio.createAnalyser(), wave = new Float32Array(meter.fftSize), levels = [];
  audio.createMediaStreamSource(stream).connect(meter);
  let silentMic = false;
  const watch = setInterval(() => {
    if (audio.state !== 'running') { audio.resume().catch(() => {}); return; }
    meter.getFloatTimeDomainData(wave);
    const level = Math.sqrt(wave.reduce((sum, x) => sum + x * x, 0) / wave.length);
    levels.push(level); $('level').style.setProperty('--v', Math.min(1, level * 8).toFixed(2));
    // The bars show the real sound level, newest on the right, so a dead microphone looks dead.
    bars.forEach((b, i) => b.style.setProperty('--h', Math.max(0.07, Math.min(1, Math.sqrt(levels[levels.length - bars.length + i] ?? 0) * 2.4)).toFixed(2)));
    const s = speechState(levels);
    silentMic = s.silentMic;
    $('listen').classList.toggle('silent', silentMic);
    const hint = t(silentMic ? 'silentMic' : s.heard ? 'hearing' : 'speakNow');
    if ($('hint').textContent !== hint) $('hint').textContent = hint;
    if (s.done && rec.state === 'recording') rec.stop();
  }, STEP_MS);
  rec.ondataavailable = e => chunks.push(e.data);
  rec.onstop = async () => {
    clearTimeout(timer); clearInterval(watch); audio.close(); stream.getTracks().forEach(x => x.stop()); recorder = null;
    if (mine !== session) return;
    if (silentMic) { show(history.length ? 'chat' : 'home'); toast(t('silentMic')); return; }
    busy = true; $('listen').querySelector('h1').textContent = t('thinking'); $('stop').hidden = true; $('hint').textContent = '';
    try {
      const type = rec.mimeType || 'audio/webm';
      const { text } = await (await post('/api/transcribe?lang=' + lang, new Blob(chunks, { type }), type)).json();
      if (mine !== session) return;
      busy = false;
      if (!text) throw new Error('noSpeech');
      ask(text);
    } catch (e) { if (mine === session) { busy = false; show(history.length ? 'chat' : 'home'); fail(e); } }
  };
  $('listen').querySelector('h1').textContent = t('listening'); $('stop').hidden = false;
  $('listen').classList.remove('silent'); $('hint').textContent = t('speakNow'); bars.forEach(b => b.style.setProperty('--h', '0.07'));
  show('listen'); rec.start();
}
async function shrink(file) {
  if (file.type === 'application/pdf') return file;
  const img = await createImageBitmap(file), k = Math.min(1, 2000 / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k;
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('unreadable')), 'image/jpeg', 0.88));
}
function reset() {
  session++; busy = false; player.pause(); history = []; documentText = '';
  if (recorder?.state === 'recording') recorder.stop();
  $('log').replaceChildren(); show('home');
}

function setLang(value) { lang = value; try { localStorage.setItem('lang', lang); } catch { /* storage blocked */ } reset(); render(); }
$('lang').onchange = e => setLang(e.target.value);
$('back').onclick = reset;
$('greet').onclick = () => { unlock(); speak(`${t('hello')} ${t('help')}`); };
$('talk').onclick = $('talk2').onclick = record;
$('stop').onclick = () => { unlock(); if (recorder?.state === 'recording') recorder.stop(); };
document.querySelectorAll('[data-q]').forEach(b => { b.onclick = () => ask(t(b.dataset.q)); });
$('ask').onsubmit = e => { e.preventDefault(); const v = $('text').value.trim(); if (v && !busy) { $('text').value = ''; ask(v); } };
$('photo').onchange = e => {
  const file = e.target.files[0]; e.target.value = '';
  if (file) exchange('📷 ' + t('photoQ'), 'reading', async () => {
    const mine = session;
    const img = await shrink(file).catch(() => { throw new Error('unreadable'); });
    const r = await (await post('/api/document?lang=' + lang, img, img.type)).json();
    if (mine === session) documentText = r.documentText;
    return r;
  });
};
render(); show('home');
initTour({ t, lang: () => lang, setLang, home: reset });
