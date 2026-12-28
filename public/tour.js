// First-visit guide: pick a language, then see and hear what each part of the screen does.
const $ = id => document.getElementById(id);
// The first step explains what the app is for, so it highlights nothing.
const STEPS = [null, 'talk', 'topics', 'photoBox', 'helpArea'];
const voice = new Audio();
let step = 0, open = false, api;

const remember = () => { try { localStorage.setItem('guided', '1'); } catch { /* storage blocked */ } };
const seen = () => { try { return localStorage.getItem('guided') === '1'; } catch { return false; } };

function place() {
  if (!open || $('tour').dataset.view !== 'step') return;
  const s = $('spot').style, card = $('tourCard');
  if (!STEPS[step]) { s.left = s.top = '-20px'; s.width = s.height = '0'; card.classList.remove('top'); return; }
  const r = $(STEPS[step]).getBoundingClientRect();
  s.left = `${r.left - 8}px`; s.top = `${r.top - 8}px`; s.width = `${r.width + 16}px`; s.height = `${r.height + 16}px`;
  // Keep the card off the highlighted part.
  card.classList.toggle('top', innerHeight - r.bottom < card.offsetHeight + 24 && r.top > innerHeight - r.bottom);
}
function say() {
  voice.src = `/guide/${api.lang().slice(0, 2)}-${step}.mp3`;
  voice.play().catch(() => {}); // the text is on screen too
}
function showStep(n) {
  step = n; $('tour').dataset.view = 'step';
  $('tourText').textContent = api.t(`guide${n}`);
  $('tourTitle').textContent = api.t('guideTitle'); $('tourTitle').hidden = n !== 0;
  $('tourCount').textContent = `${n + 1} / ${STEPS.length}`;
  $('tourNext').textContent = api.t(n === STEPS.length - 1 ? 'guideStart' : 'guideNext');
  $('tourSkip').textContent = api.t('guideSkip');
  $('tourSay').setAttribute('aria-label', api.t('listen'));
  $('tourSkip').hidden = n === STEPS.length - 1;
  if (STEPS[n]) $(STEPS[n]).scrollIntoView({ block: n === 1 ? 'center' : 'start' });
  place(); $('tourNext').focus({ preventScroll: true }); say();
}
function close() {
  open = false; voice.pause(); remember();
  $('tour').hidden = true; for (const e of document.querySelectorAll('header, main, #ask')) e.inert = false;
  scrollTo(0, 0); $('talk').focus({ preventScroll: true });
}
export function startTour() {
  open = true; api.home();
  $('tour').hidden = false; $('tour').dataset.view = 'language';
  for (const e of document.querySelectorAll('header, main, #ask')) e.inert = true;
  $('tour').querySelector('[data-lang]').focus();
}
export function initTour(hooks) {
  api = hooks;
  document.querySelectorAll('#tour [data-lang]').forEach(b => { b.onclick = () => { api.setLang(b.dataset.lang); showStep(0); }; });
  $('tourNext').onclick = () => (step < STEPS.length - 1 ? showStep(step + 1) : close());
  $('tourSkip').onclick = close; $('tourSay').onclick = say; $('help').onclick = startTour;
  addEventListener('resize', place); addEventListener('scroll', place, { passive: true });
  addEventListener('keydown', e => { if (open && e.key === 'Escape') close(); });
  if (!seen()) startTour();
}
