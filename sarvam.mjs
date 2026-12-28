// Thin client for the Sarvam AI REST APIs. The API key never leaves the server.
export class SarvamError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

export function createSarvam({ apiKey, base = 'https://api.sarvam.ai', pollMs = 5000, retryMs = 800, chatTimeoutMs = 12000 }) {
  async function call(path, { headers = {}, ...init } = {}, timeout = 30000, retryTimeout = false) {
    for (let attempt = 0; ; attempt++) {
      let res;
      try {
        res = await fetch(base + path, {
          ...init,
          headers: { 'api-subscription-key': apiKey, ...headers },
          signal: AbortSignal.timeout(timeout),
        });
      } catch (e) {
        if (retryTimeout && attempt < 1) continue;
        throw new SarvamError(504, `Sarvam request failed: ${e.name}`);
      }
      if (res.ok) return res.json();
      const body = await res.text();
      if ((res.status === 429 || res.status === 503) && attempt < 1) { await sleep(retryMs); continue; }
      throw new SarvamError(res.status, body.slice(0, 300));
    }
  }
  const postJson = (path, body, timeout, retryTimeout) => call(path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }, timeout, retryTimeout);

  async function speakPart(text, language) {
    const r = await postJson('/text-to-speech', {
      text, language_code: language, model: 'bulbul:v3', speaker: 'kavitha', pace: 0.95, output_audio_codec: 'mp3',
    });
    return Buffer.from(r.audios[0], 'base64');
  }

  return {
    async transcribe(audio, type, language = 'unknown') {
      const form = new FormData();
      const ext = /mp4|m4a|aac/.test(type) ? 'mp4' : /ogg/.test(type) ? 'ogg' : /wav/.test(type) ? 'wav' : /mpeg|mp3/.test(type) ? 'mp3' : 'webm';
      form.append('file', new Blob([audio], { type: `audio/${ext}` }), `speech.${ext}`);
      form.append('model', 'saaras:v4');
      form.append('mode', 'transcribe');
      form.append('language_code', language);
      const r = await call('/speech-to-text', { method: 'POST', body: form });
      return { text: (r.transcript ?? '').trim(), language: r.language_code ?? null };
    },

    // accept(value) returns true, or false or a reason (string) to ask the model again.
    async chatJson(messages, accept = () => true) {
      let retry = [];
      for (let attempt = 0; ; attempt++) {
        const r = await postJson('/v2/chat/completions', {
          model: 'sarvam-105b', reasoning_effort: 'low', temperature: 0.2, max_tokens: 4000,
          response_format: { type: 'json_object' }, messages: [...messages, ...retry],
        }, chatTimeoutMs, true);
        try {
          const value = JSON.parse(r.choices[0].message.content);
          if (value && typeof value === 'object' && !Array.isArray(value)) {
            const verdict = accept(value);
            if (verdict === true) return value;
            if (typeof verdict === 'string') retry = [{ role: 'assistant', content: JSON.stringify(value) }, { role: 'user', content: verdict }];
          }
        } catch { /* fall through to retry */ }
        if (attempt >= 3) throw Object.assign(new SarvamError(502, 'Model did not return an acceptable reply'), { rejected: true });
      }
    },

    async speak(text, language) {
      // Long texts sometimes came back with the last words missing, so speak them in parts and join the MP3s.
      const parts = await Promise.all(speechParts(text).map(part => speakPart(part, language)));
      return Buffer.concat(parts);
    },

    async readDocument(image, type, language) {
      const form = new FormData();
      const ext = type === 'application/pdf' ? 'pdf' : type === 'image/png' ? 'png' : 'jpg';
      form.append('file', new Blob([image], { type }), `document.${ext}`);
      form.append('language', language);
      form.append('output_format', 'md');
      const { job_id } = await call('/doc-ai/v1/job/parse', { method: 'POST', body: form }, 60000);
      const job = `/doc-ai/v1/job/${encodeURIComponent(job_id)}`;
      for (let i = 0; i < 12; i++) {
        await sleep(pollMs);
        const { status } = await call(`${job}/status`);
        if (status === 'completed' || status === 'partially_completed') return documentText(await call(`${job}/results`));
        if (status === 'failed' || status === 'rejected') throw new SarvamError(422, `Document ${status}`);
      }
      throw new SarvamError(504, 'Document reading timed out');
    },
  };
}

// Whole sentences, joined up to about `max` characters. Dots inside numbers (6.7) are not sentence ends.
export function speechParts(text, max = 160) {
  const parts = [];
  for (const sentence of text.split(/(?<=[.!?।])\s+/)) {
    if (!sentence.trim()) continue;
    const last = parts.at(-1);
    if (last && last.length + sentence.length < max) parts[parts.length - 1] = `${last} ${sentence}`;
    else parts.push(sentence);
  }
  return parts;
}

export function documentText(results) {
  return (results.documents ?? [])
    .flatMap(d => d.pages ?? []).flatMap(p => p.blocks ?? [])
    .map(b => b.text ?? b.content ?? b.markdown ?? '')
    .filter(t => typeof t === 'string' && t.trim()).join('\n').trim();
}
