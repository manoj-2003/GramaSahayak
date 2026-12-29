# GramaSahayak

A voice-first assistant that helps people in rural India understand government welfare schemes. Ask in Telugu, Hindi, Tamil, Kannada or English and get a short answer as voice and text, with the documents needed and the steps to apply. You can also photograph a letter or form and have it explained.

![Main screens](docs/sketches/main-screen-flow-english.png)

New users see a short spoken guide in their own language. The written version is in the [user guide](docs/USER_GUIDE.md) (Telugu, Hindi, Tamil, Kannada, English).

## Run it

You need Node.js 22.9 or newer and a [Sarvam AI](https://dashboard.sarvam.ai) API key. There are no packages to install.

```sh
cp .env.example .env   # then add your key to .env
npm start              # http://localhost:3000
npm test               # uses a fake Sarvam server, so it costs nothing
```

Browsers allow the microphone only on `localhost` or HTTPS, so testing on a phone needs an HTTPS address.

## How it works

| Step | Sarvam service |
| --- | --- |
| Speech to text | `saaras:v4` |
| Answer | `sarvam-105b` |
| Text to speech | `bulbul:v3` |
| Reading a photo or PDF | Document AI |

When the checked data cannot answer, and `SERPAPI_KEY` is set, the app searches Google through [SerpApi](https://serpapi.com), keeps only official sites such as `gov.in`, answers from those extracts and links to them. `search.mjs` holds the list of allowed sites.

- `server.mjs`: web server, input checks and rate limit. The API key stays here.
- `sarvam.mjs`: Sarvam API client.
- `assistant.mjs`: prompts and reply checks.
- `search.mjs`: optional web search, official sites only.
- `data/*.json`: the scheme facts, each with its sources and the date it was checked. Every JSON file in this folder is loaded. Above 20 entries, a first model call picks the relevant ones.
- `public/`: the web app. `voice.js` ends the recording about 2 seconds after the speaker stops. `tour.js` is the first-visit guide; its voice files are made by `tools/make-guide-audio.mjs`.

For the schemes in `data/schemes.json`, the model is told to use only those facts. Other questions, such as ration cards, get general guidance that is labelled and spoken as unverified. Official links and helplines are taken directly from that file, not from the model. Every number of two or more digits in a reply must also appear in the source text; otherwise the server asks the model again, because it sometimes garbles dates and amounts. Answers not based on a scheme in the data may not state amounts of money, and long ID numbers from a photographed document are hidden.

## Limits

- Only 15 schemes and the post office savings products have checked facts so far. Other questions are answered from short search extracts of official sites, which can be old or incomplete.
- Post office interest rates are for October to December 2026. Check them again in January 2027.
- Some scheme details could not be confirmed on official pages. Each entry's `uncertain` field says which; Annadata Sukhibhava is the weakest. Review the data before real use, and again in January 2027.
- The number check cannot catch wrong numbers written as words, or a real number used in the wrong place.
- The Telugu, Hindi, Tamil and Kannada wording has not been reviewed by a native speaker.
- The checked data covers central schemes and those of Andhra Pradesh and Telangana. Questions about Tamil Nadu and Karnataka schemes are answered from official websites found by search, so they need `SERPAPI_KEY`.
- Scheme rules change. The app gives guidance, not an official decision, so confirm at the government office.
- Voice, photos and questions are sent to Sarvam AI, and some questions are searched on Google through SerpApi. This server does not store them. Sarvam's documentation says document jobs are kept for 8 days.
- The rate limit is per server process and there are no user accounts. Add stronger limits before a public launch.
