/* eslint-disable no-console */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchTranscript } from 'youtube-transcript';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const referencesDir = join(scriptDir, '..', 'references');

function extractVideoId(url: string): string {
  const parsed = new URL(url);
  const videoId = parsed.searchParams.get('v');
  if (!videoId) {
    console.error(`Error: Could not extract video ID from URL: ${url}`);
    process.exit(1);
  }
  return videoId;
}

const videoUrl = process.argv[2];

if (!videoUrl) {
  console.error(
    'Usage: pnpm exec tsx transcribe.ts <https://www.youtube.com/watch?v=VIDEO_ID>',
  );
  process.exit(1);
}

const videoId = extractVideoId(videoUrl);
const cacheFile = join(referencesDir, `${videoId}.md`);

if (existsSync(cacheFile)) {
  console.log(readFileSync(cacheFile, 'utf-8'));
  process.exit(0);
}

fetchTranscript(videoUrl).then((transcript) => {
  const text = transcript.map((entry) => entry.text).join(' ');
  mkdirSync(referencesDir, { recursive: true });
  writeFileSync(cacheFile, text, 'utf-8');
  console.log(text);
});
