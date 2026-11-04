---
name: youtube-transcribe
description: 'Transcribe YouTube videos into text. Use when: transcribing a YouTube URL, extracting spoken content from a video, creating notes or summaries from video content, getting a transcript to reference in a task.'
argument-hint: Provide a YouTube video URL to transcribe its audio content into text.
context: fork
---

# YouTube Transcribe

Transcribe the audio of a YouTube video into text using a local script.

## Procedure

1. Run the transcription script with the YouTube URL:
   ```bash
   pnpm exec tsx .agents/skills/youtube-transcribe/scripts/transcribe.ts <URL>
   ```
2. The script outputs the transcript to stdout. Use it silently or display it depending on the user's goal.
3. If the transcript is being used for further processing (summarization, notes, Q&A), pass it as context in your next step rather than printing it in full.

## Output Format

The script outputs plain text — one paragraph or sentence per line depending on the video's caption structure. No additional formatting is applied.

## Gotchas

- **Invalid or private videos**: If the script exits non-zero or outputs an error, report the error message to the user. Common causes: private video, age-restricted content, region block, or invalid URL.
- **Very long videos**: The script may time out for videos longer than ~1 hour. If it does, ask the user for a shorter clip or a specific timestamp range.
- **No captions available**: The script relies on available captions/subtitles. Auto-generated captions may contain errors for technical or non-English content — flag this to the user when accuracy matters.
- **Cached transcripts**: Previously transcribed videos are stored in `references/` (named by video ID). Check there before running the script again for the same video.
