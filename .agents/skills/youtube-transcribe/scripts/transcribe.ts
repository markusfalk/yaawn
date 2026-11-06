/* eslint-disable no-console */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchTranscript } from 'youtube-transcript';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const referencesDir = join(scriptDir, '..', 'references');

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const USAGE =
  'Usage: pnpm exec tsx transcribe.ts <URL_OR_ID>  (watch, youtu.be, /shorts/, /embed/, /live/, or bare video ID)';

// Accepts watch URLs, youtu.be short links, /shorts/, /embed/, /live/ URLs,
// and bare 11-character video IDs.
function extractVideoId(input: string): string {
  if (VIDEO_ID.test(input)) {
    return input;
  }
  try {
    const url = new URL(input);
    const host = url.hostname.replace(/^(www\.|m\.|music\.)/, '');
    if (host === 'youtu.be') {
      const id = url.pathname.split('/')[1] ?? '';
      if (VIDEO_ID.test(id)) return id;
    }
    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      if (url.pathname === '/watch') {
        const id = url.searchParams.get('v') ?? '';
        if (VIDEO_ID.test(id)) return id;
      }
      const pathMatch = url.pathname.match(/^\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{11})/);
      if (pathMatch) return pathMatch[1];
    }
  } catch {
    // not a URL — fall through to the usage error
  }
  console.error(`Error: not a YouTube video URL or video ID: ${input}`);
  console.error(USAGE);
  process.exit(1);
}

interface CaptionTrack {
  baseUrl: string;
  languageCode: string;
  kind?: string;
}

let selected: { languageCode: string; manual: boolean } | undefined;

// YouTube lists its auto-generated (ASR) track in the video's original
// language; uploaded tracks never carry `kind: 'asr'`. If no ASR track is
// listed, the first track is the original language.
function originalLanguageOf(tracks: CaptionTrack[]): string | undefined {
  return tracks.find((track) => track.kind === 'asr')?.languageCode ?? tracks[0]?.languageCode;
}

// Keep only one track in the video's original language: the uploaded one if it
// exists, otherwise the auto-generated (ASR) one. Translated tracks are never used.
function keepOriginalLanguageTrack(tracks: CaptionTrack[]): CaptionTrack[] {
  const originalLanguage = originalLanguageOf(tracks);
  const inOriginalLanguage = tracks.filter((track) => track.languageCode === originalLanguage);
  const manual = inOriginalLanguage.find((track) => track.kind !== 'asr');
  if (manual) {
    selected = { languageCode: manual.languageCode, manual: true };
    return [manual];
  }
  const asr = inOriginalLanguage.find((track) => track.kind === 'asr') ?? tracks[0];
  if (!asr) {
    return [];
  }
  selected = { languageCode: asr.languageCode, manual: false };
  return [asr];
}

// youtube-transcript picks the caption track itself (captionTracks[0] or the
// `lang` match), which may be a translated or auto-generated track. Intercept
// its player responses — the InnerTube JSON and the watch-page HTML fallback —
// and reduce the track list to a single original-language track.
function fetchOriginalLanguageOnly(
  input: Parameters<typeof fetch>[0],
  init?: Parameters<typeof fetch>[1],
): ReturnType<typeof fetch> {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  return fetch(input, init).then(async (response) => {
    if (url.includes('/youtubei/v1/player')) {
      const data = await response.json();
      const renderer = data?.captions?.playerCaptionsTracklistRenderer;
      if (renderer && Array.isArray(renderer.captionTracks)) {
        renderer.captionTracks = keepOriginalLanguageTrack(renderer.captionTracks);
        return new Response(JSON.stringify(data), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return response;
    }
    if (url.includes('youtube.com/watch')) {
      const html = await response.text();
      const marker = 'var ytInitialPlayerResponse = ';
      const start = html.indexOf(marker);
      if (start !== -1) {
        const jsonStart = start + marker.length;
        let depth = 0;
        let jsonEnd = -1;
        for (let i = jsonStart; i < html.length; i++) {
          if (html[i] === '{') depth += 1;
          else if (html[i] === '}') {
            depth -= 1;
            if (depth === 0) {
              jsonEnd = i + 1;
              break;
            }
          }
        }
        if (jsonEnd !== -1) {
          const playerResponse = JSON.parse(html.slice(jsonStart, jsonEnd));
          const renderer = playerResponse?.captions?.playerCaptionsTracklistRenderer;
          if (renderer && Array.isArray(renderer.captionTracks)) {
            renderer.captionTracks = keepOriginalLanguageTrack(renderer.captionTracks);
          }
          const rewritten = JSON.stringify(playerResponse);
          return new Response(html.slice(0, jsonStart) + rewritten + html.slice(jsonEnd), response);
        }
      }
      return new Response(html, response);
    }
    return response;
  });
}

const videoInput = process.argv[2];

if (!videoInput) {
  console.error(USAGE);
  process.exit(1);
}

const videoId = extractVideoId(videoInput);
const cacheFile = join(referencesDir, `${videoId}.md`);

if (existsSync(cacheFile)) {
  console.error(`Cached: ${cacheFile}`);
  console.log(readFileSync(cacheFile, 'utf-8'));
  process.exit(0);
}

fetchTranscript(videoId, { fetch: fetchOriginalLanguageOnly })
  .then((transcript) => {
    const text = transcript.map((entry) => entry.text).join(' ');
    mkdirSync(referencesDir, { recursive: true });
    writeFileSync(cacheFile, text, 'utf-8');
    console.error(
      `Captions: ${selected?.languageCode ?? 'unknown'} (${selected?.manual ? 'uploaded' : 'auto-generated'})`,
    );
    console.error(`Saved: ${cacheFile}`);
    console.log(text);
  })
  .catch((error: unknown) => {
    console.error(`Error: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
