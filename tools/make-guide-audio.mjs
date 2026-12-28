// Records the guide voice into public/guide. Run again after changing a guide text:
//   node --env-file=.env tools/make-guide-audio.mjs
import { mkdir, writeFile } from 'node:fs/promises';
import { createSarvam } from '../sarvam.mjs';
import { STRINGS } from '../public/strings.js';

const dir = new URL('../public/guide/', import.meta.url);
const sarvam = createSarvam({ apiKey: process.env.SARVAM_API_KEY });
await mkdir(dir, { recursive: true });
await Promise.all(Object.keys(STRINGS).flatMap(lang => [0, 1, 2, 3, 4].map(async n => {
  const audio = await sarvam.speak(STRINGS[lang][`guide${n}`], lang);
  await writeFile(new URL(`${lang.slice(0, 2)}-${n}.mp3`, dir), audio);
  console.log(lang, n, audio.length);
})));
