---
name: youtube-transcribe
description: 'Transcribe YouTube videos into text from their captions in the original language. Use when: transcribing a YouTube URL, extracting spoken content from a video, creating notes or summaries from video content, getting a transcript to reference in a task.'
argument-hint: Provide a YouTube video URL or ID (watch, youtu.be, /shorts/, /embed/, /live/); its original-language captions are transcribed into text.
context: fork
---

# YouTube Transcribe

Read the captions of a YouTube video in its original language and transcribe them into text using a local script. Requires Node.js 18+ with `pnpm exec tsx` and the `youtube-transcript` package available.

**NOT for:** non-YouTube media, local audio/video files, or videos without captions.

## Always run in a subagent

This skill always runs in a subagent. When it is invoked, delegate the whole transcription to a subagent and report back only the outcome plus any stderr status lines — never run the script inline in the main session, so the main transcript stays clean.

## Procedure

1. Run the transcription script with the YouTube URL or video ID:
   ```bash
   pnpm exec tsx .agents/skills/youtube-transcribe/scripts/transcribe.ts <URL_OR_ID>
   ```
2. Validate the result: the script exits 0 and prints a non-empty transcript on stdout. On failure or warning, report the stderr message to the user (see Gotchas).
3. Done when stdout carries the transcript and stderr shows `Captions: <lang> (uploaded|auto-generated)` plus `Cached:` or `Saved:` with the cache path. Return to the caller the requested result (summary, notes, answer) and the cache file path — include the full transcript only when the caller asks for it.

## Output Format

- **stdout**: the transcript as a single block of plain text.
- **stderr**: status and diagnostics — `Captions: <lang> (uploaded|auto-generated)`, `Cached: <path>` / `Saved: <path>`, warnings, errors. Read stderr to know which caption track was used and where the transcript is cached.

## Gotchas

- **Original language only; ASR only as a warned fallback**: The script always uses the video's original language, preferring the uploaded caption track. If only auto-generated captions exist, stderr shows `Captions: <lang> (auto-generated)` — tell the user the transcript is auto-generated and may contain errors, especially for technical or non-English content.
- **Always run the script**: it checks the `references/` cache itself and reports `Cached: <path>` or `Saved: <path>` on stderr — never inspect the cache folder by hand.
