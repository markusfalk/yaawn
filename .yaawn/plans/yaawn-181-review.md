# Review: #181

## Verdict

blocking: 1
findings: 33

- Correctness & robustness, cycle 1, part 1 of 2: The part wires Antigravity through the registry, lane command line, sign-in/preflight, resume, and failure classification and mostly follows the plan (the dropped `--continue` fallback is a recorded, justified deviation). One resume bug drops a line at the head/tail seam; two smaller robustness gaps remain.
- Correctness & robustness, cycle 1, part 2 of 2: The session, usage, step-usage and linker wiring for Antigravity is sound: resume is read before the transcript is truncated, shared Codex/Antigravity links survive deselecting either agent, and AGENTS.md follows the selection both ways. Three non-blocking gaps remain around the shared layout and AC-3.
- Correctness & robustness, cycle 1, whole-change pass: The handoffs between the parts line up: the resume reader and its transcript path, antigravityTokens in usage and step usage, the bridge files and the linker's AGENTS.md handling, and the registry defaults in the wizard. Two non-blocking gaps sit between the parts: failure classification and the own-AGENTS.md pointer.
- Security & privacy, cycle 1, part 1 of 3: Nothing to fix in this part. agy arguments are spawned without a shell, and settings values and resume ids are checked against strict patterns so none can be read as a flag. The transcript is read with no symlink following and no blocking, within a size cap. Probes discard credential output and SIGKILL at timeout, and sign-in fails closed. Good enough to ship from a security view.
- Security & privacy, cycle 1, part 2 of 3: The part handles untrusted agent output carefully. Session transcripts and brain folders are read without following symlinks, without blocking, and within size bounds. A resumed conversation id is checked against a pattern before it becomes an argument, the agy home is fixed, and stage agents from saved config are filtered through the registry. Security-wise it is good enough to ship.
- Security & privacy, cycle 1, part 3 of 3: Good enough to ship from a security view: the new Antigravity link groups use fixed paths and sources, link ownership and removal still go through the existing own-link and contained-path checks, and shared links stay in place (fail closed) while any kept agent uses them. No secrets, personal data, or unsafe input handling was added.
- Security & privacy, cycle 1, whole-change pass: The parts fit together securely. sessions.ts takes the resume id only from the lane's own transcript, and agent.ts checks it again against conversationIdPattern before it builds `--conversation`. agy error text only feeds failure classification. The bridge links go through the part 3 own-link checks, and no hooks file ships. Good enough to ship from a security view.
- API & contract design, cycle 1, part 1 of 3: The contracts in this part are consistent and additive: registry entry, agentBinary mapping, antigravityTokens shape, defaults files, and the agy argument checks. The one gap: SKILL.md's documented per-agent CLI contract leaves out the agy command line. Good enough to ship.
- API & contract design, cycle 1, part 2 of 3: The contracts in this part are additive and consistent: AGENT_ANTIGRAVITY and EFFORT_AGENTS, the AntigravitySession union member, the shared result-event reader, the null peak (which maps onto the existing "no data"), and the new linkSuperseded message key. The one gap is that the link messages now need `{readers}`, while LinkResult leaves it optional. Good enough to ship.
- API & contract design, cycle 1, part 3 of 3: The contracts in this part are additive and consistent: LINK_SUPERSEDED with the optional readers/outdated fields, linkedAgents' optional claimed parameter, the wizard agent choices and the new link messages. The only gap is that the --help text does not describe the new "replace the line" outcome. Good enough to ship.
- API & contract design, cycle 1, whole-change pass: The parts' contracts fit: registry ids, link statuses with readers/outdated, the unlink selection, linkedAgents' claimed stage agents, and the result-event helpers line up. One gap across parts: the linker does not honour part 1's promise that the Antigravity bridge serves Codex too. Good enough to ship.
- Performance & scalability, cycle 1, part 1 of 3: Good enough to ship on performance. The resume reader reads at most a 64 KiB head and 1 MiB tail. Per-session argument building and token parsing are trivial. The only cost worth noting is the `agy models` network probe, which runs at every stage start in every lane.
- Performance & scalability, cycle 1, part 2 of 3: Good enough to ship from a performance view. The new Antigravity paths reuse the bounded, mtime-filtered, chunked readers the other agents already use. The new preflight check and resume lookup run once per launch or session. The stdout result-event check stays a cheap regex test before JSON.parse.
- Performance & scalability, cycle 1, part 3 of 3: The linker and uninstall changes run once per install or uninstall over a few dozen links and add no blocking cost; the only new scaling concern is a cubic scan in the uninstall listing, harmless at today's link count. Fine to ship from this perspective.
- Performance & scalability, cycle 1, whole-change pass: The parts fit well on performance: preflight runs the agy checks once per launch, the brain/ search reuses the mtime-filtered chunked reader, install calls linkedAgents once, and resume reads stay bounded. The parts' own findings (the per-stage agy models probe, the cubic listedOnce) cover the only costs. Good enough to ship.
- Accessibility, cycle 1, part 1 of 3: The user-facing parts of this part (index.html markup, README and SKILL.md tables, new terminal warnings and pre-flight messages) follow the page's existing accessible patterns and use plain-text terminal output with a fix in each message. Good enough to ship from this perspective.
- Accessibility, cycle 1, part 2 of 3: This part's user-facing output is plain terminal text: pre-flight WARN/FAIL lines, the login fix hint, the lane-log line for a resumed conversation, and the install report's kept/superseded lines. Each one keeps the existing text-prefix style, relies on no color or symbol alone, and names the fix. From the accessibility side it is good enough to ship.
- Accessibility, cycle 1, part 3 of 3: The user-facing parts of this part (the new wizard option label, the reworded `linkKept`/`linkReferenced` messages, the new `linkSuperseded` message and the extended `--help` text) are plain text that carries the experimental status in words, not colour, and fit the terminal. One wording nit: the new superseded message is hard to follow. Good enough to ship.
- Accessibility, cycle 1, whole-change pass: The parts fit: part 1's warnings print through part 2 as plain `WARN` lines, and part 3's link messages get `{readers}`/`{outdated}` from part 2 in words, not colour. Nothing new across parts; good enough to ship.
- Maintainability & clean code, cycle 1, part 1 of 3: Part 1 is clean and well named, its tests are readable, and the bridge copy follows design decision 6. The four findings are non-blocking structure and readability debt: related Antigravity code is spread across modules, a test checks several things at once, and two sibling helpers take their parameters in different orders. Good enough to ship.
- Maintainability & clean code, cycle 1, part 2 of 3: The part adds Antigravity as small, consistent branches beside the existing agents and is good enough to ship. The findings are non-blocking: a duplicated record check, a duplicated home path, a side effect hidden in an argument, repeated test fixtures, one overloaded test, and two unclear signatures or docblocks.
- Maintainability & clean code, cycle 1, part 3 of 3: The linker, uninstall and type changes are well named, typed as discriminated unions and documented. Nothing blocks the merge. What is left is small debt: the shared-link ownership rule is split across two modules, the status union is declared twice, a new helper is skipped where it applies, a wrapper is left over, and the Antigravity tests are harder to read than they need to be.
- Maintainability & clean code, cycle 1, whole-change pass: The three parts fit together cleanly, and the main debt across parts — the agy home path, the warnings split, the link-owner rule — is already in the part reports. Two small cross-part issues remain: a constant name that clashes between the linker and the config barrel it imports, and a report that spreads `readers` by hand per case. Good enough to ship.

## Blocking findings

### 1. Resume reader loses the line that straddles the 64 KiB head/tail seam, so a finished session can be resumed

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/antigravity-resume.ts:78`
- **What is wrong:** For a transcript between 64 KiB and 64 KiB + 1 MiB, `tailStart` equals `headEnd`, so the head and tail windows are contiguous. `windowLines` drops the head's last partial line (`end < size`) and the tail's first line (`start > 0`) — the two halves of the same line — so the line crossing the 64 KiB boundary is read by neither window. When that line is the final `result` event (the comment notes it may carry the whole final answer; e.g. a 40 KiB result starting at 60 KiB in a 100 KiB file, with or without a trailing newline), `isSuccessResult` never sees it, `interruptedConversation` returns the init event's id, and the next session on the same path resumes a conversation that already finished instead of starting fresh. Fixed paths are reused: `summarizeTranscriptPath(issue, agent)` is one per issue, so a relaunched run's summarize reads the earlier successful one. Breaks AC-7 ("continues … instead of starting over" only for an interrupted run) and the reader's own "success → start fresh" rule; the 3 MiB test misses it because its tail starts past `headEnd`.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/antigravity-resume.ts`, read the file as one window when `size <= headBytes + tailBytes` (no seam), and only split into head and tail when they are disjoint; add a test in `antigravity-resume.test.ts` with a ~100 KiB transcript whose success `result` line starts before 64 KiB and ends after it, expecting `null`.
- **Action:** fixed — a transcript no larger than head+tail is read as one window and larger ones as a disjoint head and tail, so no line is lost at a seam; regression test for a ~100 KiB transcript with a success result crossing 64 KiB, `packages/workflow/agents/skills/yaawn-implement/scripts/antigravity-resume.ts`, `antigravity-resume.test.ts`

## Non-blocking findings

### 2. A configured Antigravity effort is silently ignored for every shipped model slug

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts:619`
- **What is wrong:** `antigravityEffortArgs` drops `--effort` whenever the slug ends in `-low|-medium|-high|-xhigh|-max`, and every shipped default (`gemini-4-neon-high`, `gemini-3.8-flash-medium`) does. Setup still asks for an Antigravity effort per stage and saves it, so a user who picks `low` for `review` gets `high` with no warning in the session tail or preflight. Design Decision 7 names `--effort <level>` on the command line; the deviation is recorded in the progress log and SKILL.md, but the run never tells the user their setting had no effect.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`, when the slug names an effort and a configured effort (stage or per-model setting) differs from it, surface one warning (e.g. through the lane's tail or `readLaneTimeouts`-style warnings) naming the slug's effort that wins; cover it with a test in `agent.test.ts`.
- **Action:** fixed — pre-flight prints one WARN per Antigravity stage whose saved effort differs from the effort its model slug names, saying the slug's effort wins; never blocks, silent when they match or no effort is saved, `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`, `preflight.ts`

### 3. The agy version probe can hang the preflight on a process that ignores SIGTERM

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/antigravity-warnings.ts:30`
- **What is wrong:** `probedVersion` runs `agy --version`, then `agy --help` — flags the plan (Question 3) calls undocumented — with `execFile`'s default `killSignal` SIGTERM and stdin left as an open pipe. If agy treats the unknown flag as an interactive start and ignores SIGTERM, the promise never settles and the advisory-only warning blocks the whole launch. This part switched every sign-in probe to `killSignal: "SIGKILL"` for exactly this reason ("a probe ignoring SIGTERM never hangs the pre-flight"), but not this probe.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/antigravity-warnings.ts`, pass `killSignal: "SIGKILL"` and an ignored stdin (e.g. spawn with `stdio: ["ignore", "pipe", "ignore"]`, or `input: ""`) to the `execFileAsync` call.
- **Action:** fixed — the agy version probe kills with SIGKILL at its timeout and closes the child's stdin, like the sign-in probes, `packages/workflow/agents/skills/yaawn-implement/scripts/antigravity-warnings.ts`

### 4. An Antigravity-only install is reported as Codex plus Antigravity, so the next setup pre-checks Codex

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/link/uninstall.ts:38`
- **What is wrong:** `findInstalledLinks` keeps each shared `.agents/skills/yaawn-*` link only under the first agent in registry order, which is always Codex. For a project that installed Antigravity alone, `linkedAgents` therefore returns `[codex, antigravity]`, and `repoAgentsPreselection` in the wizard pre-checks Codex on the next install/update. A user who accepts the shown answers (enter, or → which keeps shown answers) ends up with Codex checked and offered for every overnight stage, though they never picked it. The disk cannot tell "Antigravity only" from "both" (both leave AGENTS.md → the antigravity file plus the same skill links), and `link.test.ts` ("reports antigravity, next to codex whose links it shares, after installing antigravity only") locks the wrong answer in. The uninstall listing also labels Antigravity's skill links as Codex's.
- **Suggested change:** In `packages/workflow/cli/src/link/uninstall.ts`, have `linkedAgents` attribute the shared `.agents/skills` links to Codex only when the root AGENTS.md links the codex instructions (or no AGENTS.md link exists); when AGENTS.md links the antigravity file, report Antigravity alone (the wizard can still add Codex from the saved stage agents). Change the `antigravity only` case in `packages/workflow/cli/src/link/link.test.ts` to expect `[AGENT_ANTIGRAVITY]`.
- **Action:** fixed — shared skill links are listed under the agent whose own bridge the root AGENTS.md links, so an Antigravity-only install reports Antigravity alone; saved stage agents keep Codex pre-checked for a both-checked user with Codex on a stage (one with Codex on no stage is now pre-checked Antigravity only — identical links, nothing on disk tells them apart), `packages/workflow/cli/src/link/uninstall.ts`, `packages/workflow/cli/src/cli/install.ts`

### 5. With Codex and Antigravity both checked, every shared skill link is reported twice and a skipped one counts as two failures

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/link/install.ts:31`
- **What is wrong:** `linkAgents` runs `linker.link` for Codex and then for Antigravity, and both layouts hold the same `AGENTS_SKILLS` group. Each `.agents/skills/yaawn-*` entry is placed twice: the report prints "Created" then "Existed" for every skill. When `.agents/skills` is taken by something yaawn does not own, `recordGroup(LINK_SKIPPED)` runs once per agent, so each entry's warning and `ln -s` command print twice and `countLinkFailures` doubles the number in "{count} agent link(s) could not be set up". No test covers the results of a combined install with a blocked `.agents/skills`.
- **Suggested change:** In `packages/workflow/cli/src/link/install.ts`, place a group shared by two selected agents once — e.g. skip a group in `linker.link` (in `packages/workflow/cli/src/link/linker.ts`) whose path an earlier selected agent already linked in this run, or drop results whose `path` already appeared before returning from `linkAgents`; add a test in `link.test.ts` that a combined install with a foreign `.agents/skills` symlink reports each entry once.
- **Action:** fixed — a group shared by two selected agents is placed only by the first one, so each link is reported once and a blocked `.agents/skills` counts each failure once, `packages/workflow/cli/src/link/linker.ts`

### 6. AC-3: setup still finishes without Antigravity installed or signed in

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/config/wizard.json:58`
- **What is wrong:** AC-3 says that when Antigravity is picked without the tool or sign-in, "the setup does not finish and tells me exactly what is missing". The installer adds Antigravity to the pickers but runs no readiness check; the check lives only in the overnight pre-flight (`agentToolFailure`). The progress log records this as an open question for the human, and Design Decision 9 places the probe in pre-flight, so this follows the plan — hence non-blocking — but AC-3 as worded is not met by setup itself, and AC-1's "confirms Antigravity is ready" likewise has no setup-side confirmation.
- **Suggested change:** Either have the human confirm in `/yaawn-verify` that the pre-flight check satisfies AC-3 and AC-1, or add a readiness step after the agent pick in the installer (configured from `packages/workflow/config/wizard.json`) that reuses the pre-flight probe for a checked `antigravity` and fails setup naming the missing `agy` binary or sign-in.
- **Action:** unresolved — not applied — the plan puts the readiness check in pre-flight (Design Decision 9, Step 5) and the installer checks no agent's readiness; the human should confirm in /yaawn-verify that the pre-flight check satisfies AC-1 and AC-3 (listed under manual checks in the progress log)

### 7. agy's stdout result event is captured but never classified, so a quota or sign-in error reported only there goes unrecognised

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.ts:260`
- **What is wrong:** Part 2 now watches agy's stdout `result` event in `sessions.ts` (`resultEventAgents`) and passes it on as `output.resultEvent`. Part 1's resume reader expects agy to end a failed session with a non-success `result` event ("an ERROR result resumes too"). But part 1's `sessionEvidence` reads only stderr for antigravity. It reads a result event's error only for Claude (`claudeResultError`). Suppose agy reports `authentication required`, `RESOURCE_EXHAUSTED`, or "exhausted your quota" only in that stream-json result event, the way Claude does in stream-json mode. Then the new patterns never see it. The lane gets no "run `agy` and sign in again" message (AC-10), and a quota hit gets no usage-limit wait and same-path rerun, so the resume that AC-7 relies on inside a run never happens. The tests cover the stderr case only. The agy schema is undocumented and stderr may carry the message too, so this is non-blocking.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.ts`, add an antigravity branch to `sessionEvidence`. When `output.resultEvent` has a `status` other than `success`, add its error text (its `error`/`message`/`result` string fields) to `lines`, ahead of `errorLines`. Add a case to the `classifySession for antigravity` table in `session-retry.test.ts` with the error only in the result event.
- **Action:** fixed — a non-success agy result event's error/message/result text is classified ahead of stderr, so auth and quota errors reported only there are recognised; success and status-less events are never read, `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.ts`

### 8. With Codex and Antigravity both checked, an own AGENTS.md already pointing to the Codex bridge is told to add a second bridge line, so Codex loads every instruction twice

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/link/linker.ts:405`
- **What is wrong:** In part 2, with both agents checked, the Codex `AGENTS.md` group yields. Only the Antigravity group checks the project's own `AGENTS.md`. If that file already holds the Codex line (``Codex only: read `.yaawn/instructions/yaawn-codex.instructions.md` …``, which this repo's own `AGENTS.md` has), the installer reports `linkKept` and tells the user to *add* the "Codex or Antigravity only" line. Part 1's two bridges each skip the other only in their listing step. A Codex session that follows both lines in `AGENTS.md` runs both bridges and reads every instruction file twice. This is the double load both bridges warn against.
- **Suggested change:** In `packages/workflow/cli/src/link/linker.ts`, when the Antigravity group checks an own `AGENTS.md` that already names the Codex bridge, report that the existing Codex line should be *replaced* by the Antigravity line, not joined by it. Use a new message next to `linkKept` in `packages/workflow/config/wizard.json`. Cover the case in `link.test.ts`.
- **Action:** fixed — an own AGENTS.md naming the Codex bridge while Antigravity is checked gets a new warning to replace (or delete) the Codex line instead of adding a second one, `packages/workflow/cli/src/link/linker.ts`, `packages/workflow/config/wizard.json`

### 9. SKILL.md's "Agent command lines" contract leaves out Antigravity's command line, resume, and login fix

- **Perspective:** API & contract design
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/SKILL.md:217`
- **What is wrong:** SKILL.md documents for Claude, Vibe, and Codex the exact command line, transcript extension, usage source, and expired-login fix, and the Models paragraph (line 195) says how each agent gets its model. Antigravity is a fifth stage agent but appears in none of these: not the `agy -p … --output-format stream-json --dangerously-skip-permissions --model <slug> [--effort <level>] --print-timeout <n>m [--conversation <id>]` line built by `antigravityArgs` in `agent.ts`, the `.jsonl` transcript, usage from the `result` event, nor the login fix from `failure-causes.ts:81`. The gotchas "exit code (claude, vibe or codex)" (line 226) and "Do not use `--continue`/`--resume`" (line 229) still read as a closed list of three agents, and the latter now sits beside an automatic `--conversation` resume it never mentions. A session working from SKILL.md cannot tell how an Antigravity lane is invoked or resumed.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/SKILL.md`, add an "Antigravity (experimental) sessions run as …" paragraph after the Codex one in "Agent command lines" with the agy command line from `antigravityArgs`, the `.jsonl` transcript, usage from the stream-json `result` event, the automatic `--conversation <id>` resume of an interrupted conversation (and why there is no `--continue`), and the login fix. Add "Antigravity as `--model <name>`" to the Models paragraph, and name antigravity in the exit-code gotcha.
- **Action:** fixed — added an Antigravity (experimental) paragraph to "Agent command lines" (agy command line, `.jsonl` transcript, usage from the `result` event, automatic `--conversation <id>` resume and why no `--continue`, login fix), Antigravity's `--model <name>` in Models, antigravity named in the exit-code and `--continue` gotchas, `packages/workflow/agents/skills/yaawn-implement/SKILL.md`

### 10. linkKept and linkSuperseded need `{readers}`, but the report fills a missing `readers` with an empty string and prints a broken bridge line

- **Perspective:** API & contract design
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/cli/install-report.ts:124`
- **What is wrong:** `linkKept` used to name "Codex" in its own text. It now reads `So that {readers} can load … add this line to it:\n  {readers} only: read \`{target}\` …`, and the new `linkSuperseded` message uses the same line. The message contract therefore needs a reader name, but `LinkResult.readers` stays optional and `link()` fills it with `result.readers ?? ""`. Today both AGENTS.md groups set `readers`, so the output is correct. But the type does not enforce it. Suppose a future registry agent gets a file-link group without `readers`. The installer then tells the user to paste ` only: read \`.yaawn/instructions/…\` and follow it.`, a line no agent recognises as its own. Nothing fails loudly.
- **Suggested change:** In `packages/workflow/cli/src/cli/install-report.ts`, stop defaulting `readers` to `""` for `LINK_KEPT` and `LINK_SUPERSEDED`. Either fall through to `linkFailed` with a clear error when `result.readers` is missing, or make `readers` required for those two statuses, e.g. a discriminated `LinkResult` variant in `packages/workflow/cli/src/link/types.ts`, so the compiler enforces it.
- **Action:** fixed — `readers` is now required by the type for referenced/kept/superseded results (`LinkResult` = `LinkPlacementResult | OwnFileResult`) and for every "file" link group, and the report no longer defaults it to an empty string, `packages/workflow/cli/src/link/types.ts`, `packages/workflow/cli/src/link/linker.ts`, `packages/workflow/cli/src/cli/install-report.ts`

### 11. --help still says an own AGENTS.md pointing to the agent's bridge is left alone, but with Antigravity checked a Codex pointer now gets a "replace this line" report

- **Perspective:** API & contract design
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/config/wizard.json:198`
- **What is wrong:** The `help` message is the CLI's documented contract for how yaawn treats a project's own AGENTS.md. It says the installer names the line to add "unless the file already points to the agent's .yaawn/instructions file". This part adds a third outcome, `LINK_SUPERSEDED` / `linkSuperseded`. When Antigravity is checked, alone or with Codex, and the own AGENTS.md names `.yaawn/instructions/yaawn-codex.instructions.md`, the installer asks the user to replace or delete that line. Someone who reads `--help` and already has the Codex line, as this repo's own AGENTS.md does, cannot tell from the help that checking Antigravity asks them to change their file. "The agent's" file is also unclear once one AGENTS.md serves two agents.
- **Suggested change:** In `packages/workflow/config/wizard.json`, extend the `help` paragraph about an existing AGENTS.md. Add a sentence such as: "While Antigravity is checked, the file should point to .yaawn/instructions/yaawn-antigravity.instructions.md; when it still points to the Codex instructions, the installer names that line to replace, so the instructions are not loaded twice." Replace "the agent's .yaawn/instructions file" with the concrete file names.
- **Action:** fixed — the `help` paragraph names the concrete instruction files and says the installer names the Codex line to replace when Antigravity is checked (or both lines are present), `packages/workflow/config/wizard.json`

### 12. With Codex checked alone, an own AGENTS.md that names the Antigravity bridge is told to add the Codex line, though part 1's bridge already serves Codex

- **Perspective:** API & contract design
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/link/linker.ts:458`
- **What is wrong:** Part 1 defines `yaawn-antigravity.instructions.md` as a bridge for "OpenAI Codex or Google Antigravity", and the README tells users to add the line ``Codex or Antigravity only: read `.yaawn/instructions/yaawn-antigravity.instructions.md` …``. Part 3's `recordOwnFile` matches each group only against its own pointer and against files that group supersedes. `supersededPointers` only looks one way: from Antigravity's group to the Codex file. Take a project whose own `AGENTS.md` already holds the Antigravity line, and where the user then unchecks Antigravity and keeps Codex. The Codex group reports `LINK_KEPT`. The `linkKept` text says "So that Codex can load the yaawn instructions, add this line: Codex only: read `.yaawn/instructions/yaawn-codex.instructions.md` …". That claim is false, because the existing line already loads them for Codex. A user who follows it ends up with both bridge lines, so Codex loads every instruction twice. That is the double load that `LINK_SUPERSEDED` exists to prevent in the other direction. `link.test.ts` covers only the Antigravity-selected cases.
- **Suggested change:** In `packages/workflow/cli/src/link/linker.ts`, make `recordOwnFile` report `LINK_REFERENCED` for the Codex group when the own file names the pointer of the group it `yieldsTo`, i.e. the Antigravity bridge. That bridge serves both readers. Add a case to `packages/workflow/cli/src/link/link.test.ts`: with Codex selected alone and an own AGENTS.md that holds the Antigravity line, expect `LINK_REFERENCED`. In `packages/workflow/README.md`, add a sentence to the Codex bullet saying that an own AGENTS.md naming the Antigravity file also counts as pointing Codex to yaawn.
- **Action:** fixed — with Codex checked alone, an own AGENTS.md naming the Antigravity bridge is reported as referenced (naming both bridges asks to delete the Codex line); two link.test.ts cases and a README sentence, `packages/workflow/cli/src/link/linker.ts`

### 13. The `agy models` sign-in smoke probe runs at every stage start in every lane, not just once at pre-flight

- **Perspective:** Performance & scalability
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts:323`
- **What is wrong:** `antigravitySignInFailure` is part of `agentToolFailure`. Pre-flight calls `agentToolFailure`, and so does `stageAgentFailure` in `target-run.ts` at every stage start. When the `~/.gemini/antigravity-cli` folder exists, each call spawns `agy models`. That spawn is a full CLI start plus an authenticated network round-trip to list models, and it can wait up to 10 s before SIGKILL. An overnight run with L lanes and T targets pays this up to 5 × T times per lane, and L of these probes can hit Google's API at the same moment. Each probe delays its stage by seconds. The other agents' stage-start checks mostly test for a local file or keychain item, or run a version probe, with no network call. The cost grows linearly with targets and lanes and buys little: a sign-in that expires mid-run is already caught by the cause classifier, which stops the lane with the login fix.
- **Suggested change:** in `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`, keep the `agy models` smoke probe for the pre-flight check only. For example, give `agentToolFailure` an option (or add a pre-flight-only variant) that `preflight.ts` uses to call `antigravityAuthSmokeFailure`. The stage-start check would then rely on the cheap folder/ADC signal plus the classifier's expired-login handling. Another option is to memoise a passing probe result for the lifetime of the run process.
- **Action:** fixed — `agy models` runs only at pre-flight: `agentToolFailure` takes `{ authSmoke }` (default false), passed only by `preflight.ts`; stage starts check the folder/ADC signal only; test + SKILL.md note, `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`

### 14. listedOnce rescans every entry per entry per holder, so the link listing grows cubically with the shipped skills

- **Perspective:** Performance & scalability
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/link/uninstall.ts:88`
- **What is wrong:** `listedOnce` calls `listingAgent` for each of the n entries. `listingAgent` calls `holdersOf` (O(n)), then for each holder `holdsOwnLink` walks all n entries and calls `holdersOf` (O(n)) for each one. That makes it O(n³), and both `findInstalledLinks` and `linkedAgents` run it. n is about one link per skill per agent: Claude, Codex and Antigravity each link every skill, so n is about 75 today and grows three times as fast as the skill count. Today's cost is under a millisecond, but it grows cubically for no reason: the answer of `holdersOf` and of `holdsOwnLink` is the same for every entry and could be computed once.
- **Suggested change:** in `packages/workflow/cli/src/link/uninstall.ts`, build the holders once in `listedOnce`: a `Map<string, Agent[]>` from path to holding agents, and a `Set<Agent>` of agents that hold at least one path with a single holder. Then pick each path's listing agent from these two (`holders.find((agent) => soleHolders.has(agent)) ?? holders[0]`). `listingAgent` and `holdersOf` then only look things up instead of rescanning, and `listedOnce` runs in O(n).
- **Action:** fixed — `listedOnce` builds the path→holders map and the sole-holder agent set once, `listingAgent` only looks up (O(n)), `packages/workflow/cli/src/link/uninstall.ts`

### 15. The superseded AGENTS.md warning uses "its line / this line / that line / this one" in one long sentence

- **Perspective:** Accessibility
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/config/wizard.json:271`
- **What is wrong:** `linkSuperseded` gives the fix as one 40-word sentence that points at three lines only by "its line that names `{outdated}`", "this line", "that line" and "this one". The line it means by "this line" is printed after the sentence. A screen-reader user hears the sentence before the line it refers to, and a sighted reader has to work out which line is which. If they get it wrong, they may delete the wrong line and leave the agents without the yaawn instructions, or with them loaded twice. The `linkKept` message next to it gives one action and names its line ("add this line to it:"), so it is clear.
- **Suggested change:** In `packages/workflow/config/wizard.json`, split `linkSuperseded` into short steps that name each line by what it contains. For example: "Kept your own {path} untouched. It still names `{outdated}`, so {readers} would load the yaawn instructions twice. Delete the line that names `{outdated}`. If {path} does not have the line below yet, add it:\n  {readers} only: read `{target}` and follow it."
- **Action:** fixed — `linkSuperseded` now names each line by its content in short steps (delete the line that names `{outdated}`; add the bridge line below if missing), bridge line printed last, `packages/workflow/config/wizard.json`

### 16. Antigravity pre-flight advisories are split between agent.ts and antigravity-warnings.ts, which imports generic version helpers back from agent.ts

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts:668`
- **What is wrong:** The pre-flight advisories for Antigravity live in two modules. `antigravityEffortWarnings`, `antigravityEffortWarning` and `slugEffortOverride` (agent.ts:640–672) sit in the 895-line agent.ts, while the quota and version advisories sit in the new `antigravity-warnings.ts`. preflight.ts has to merge the two. `antigravity-warnings.ts` also imports the generic helpers `firstVersion` and `isVersionBelow` (agent.ts:135, 140) from agent.ts, so the small advisory module depends on the large session-command module just to parse a version. This breaks "Keep related code together" and SRP from the clean-code instructions: agent.ts now builds commands, checks sign-in, parses versions and writes advisory text.
- **Suggested change:** Move `firstVersion` and `isVersionBelow` out of `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts` into a small module, for example `scripts/versions.ts`, and import them from there in agent.ts and antigravity-warnings.ts. Move `antigravityEffortWarnings`, `antigravityEffortWarning` and `slugEffortOverride` into `antigravity-warnings.ts` next to `antigravityWarnings`. agent.ts then exports only what they read: `sessionModel`, plus a narrow accessor for the saved effort, since `configuredEffort` is private today.
- **Action:** fixed — `firstVersion`/`isVersionBelow` moved to new `scripts/versions.ts`; the Antigravity effort advisories (`antigravityEffortWarnings`, `antigravityEffortWarning`, `slugEffortOverride`) moved into `antigravity-warnings.ts` with their tests; agent.ts exports `configuredEffort` and a `slugEffort(model)` accessor, `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`, `antigravity-warnings.ts`, `versions.ts`, `preflight.ts`

### 17. The binary-to-agent mapping is split between yaawn-agents.ts and yaawn-processes.ts

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/lib/yaawn-processes.ts:124`
- **What is wrong:** `yaawn-agents.ts` owns the rule "antigravity runs as agy" (`renamedBinaries`, `agentBinary`) and exports the raw inverse map `agentOfRenamedBinary`. `yaawn-processes.ts` then rebuilds a second set from it, `renamedAgents`, and keeps the rest of the rule in `agentNameOf`: a registry name whose agent has a renamed binary never counts as a binary. The comment "Agents whose binary is not named after the agent: Antigravity runs as agy" is repeated word for word in both files. The next renamed agent means editing the mapping in one file and checking the inverse logic in the other.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-agents.ts`, add `agentOfBinary(binary: string): AgentName | undefined` next to `agentBinary`. It returns the mapped agent for a renamed binary, `undefined` for a registry name that has a renamed binary, and the binary itself otherwise. Keep `agentOfRenamedBinary` private. In `packages/workflow/agents/lib/yaawn-processes.ts`, drop `renamedAgents` and the duplicated comment, and leave `agentNameOf` with only the codex release-binary case before it delegates to `agentOfBinary`.
- **Action:** fixed — new `agentOfBinary(binary)` next to `agentBinary`, `agentOfRenamedBinary` private; `agentNameOf` keeps only the codex release-binary case, `renamedAgents` and the duplicated comment dropped, `packages/workflow/agents/lib/yaawn-agents.ts`, `yaawn-processes.ts`

### 18. One test checks three behaviors with two acts

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts:978`
- **What is wrong:** "fails until agy signed in once, then passes with no version probe" acts twice and asserts three things: it fails without the folder, it passes once the folder exists, and it runs no version probe. A failure does not show which behavior broke. This breaks "One assert per test" and the AAA pattern from the clean-code instructions. The rest of the new antigravity tests keep to one behavior each.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts`, split the test into "passes once agy signed in" (create `agyHome`, expect `null`) and "runs no version probe for agy" (expect `execFileMock` not called). The not-signed-in case is already covered by "does not count a Gemini API key alone…" and the first test of the block.
- **Action:** fixed — split into "passes once agy signed in" and "runs no version probe for agy", `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts`

### 19. Sibling effort helpers take model and kind in opposite orders

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts:640`
- **What is wrong:** `antigravityEffortArgs(model, kind)` (agent.ts:636) and `slugEffortOverride(kind, model, effort)` (agent.ts:640) are neighbors that read the same slug pattern but take `model` and `kind` in opposite orders. Both are strings, so a swapped call type-checks and fails silently. Nearby helpers such as `configuredEffort(model, kind)` put `model` first.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`, change `slugEffortOverride` to `(model, kind, effort)` to match `antigravityEffortArgs` and `configuredEffort`, and update its one caller in `antigravityEffortWarning`.
- **Action:** fixed — `slugEffortOverride(model, kind, effort)` matches `antigravityEffortArgs`/`configuredEffort`, caller updated, `packages/workflow/agents/skills/yaawn-implement/scripts/antigravity-warnings.ts`

### 20. antigravityResultErrorLines re-implements the file's isRecord check inline and casts twice

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.ts:271`
- **What is wrong:** The new function checks `typeof event !== "object" || event === null || Array.isArray(event)`, then `event as Record<string, unknown>`, and runs the same check again by hand for `fields.error` with another cast. `session-retry.ts:648` already declares the `isRecord` type guard for exactly this. The duplicate check breaks DRY, and the casts hide what the guard would narrow for free.
- **Suggested change:** In `session-retry.ts`, start with `if (!isRecord(event)) return [];` and work on the narrowed `event`. Compute the nested message as `const nestedError = isRecord(event.error) ? event.error.message : undefined;` and drop both `as Record<string, unknown>` casts.
- **Action:** fixed — `antigravityResultErrorLines` uses the `isRecord` guard for the event and its nested error, both casts dropped, `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.ts`

### 21. The agy home path is hard-coded a second time instead of shared like codexHome()

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.ts:787`
- **What is wrong:** `path.join(homedir(), ".gemini", "antigravity-cli")` is written out here and again in `agent.ts:330` (the sign-in check). Codex keeps the same knowledge in one place, `codexHome()` in `codex-rollout.ts`. If agy moves its home, both literals have to change together. That is duplicated knowledge (DRY) and a magic path.
- **Suggested change:** In `step-usage.ts`, replace the inline `path.join(...)` with a named `antigravityHome()` helper, exported from one module (e.g. next to the other Antigravity helpers). Have the sign-in check in `agent.ts` call the same helper, so the path lives in one place.
- **Action:** fixed — one exported `antigravityHome()` (in `antigravity-resume.ts`) used by the sign-in check and the interactive-step usage reader, `packages/workflow/agents/skills/yaawn-implement/scripts/antigravity-resume.ts`, `agent.ts`, `step-usage.ts`

### 22. resumedConversation hides a tail write and an ordering constraint inside an argument expression

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.ts:111`
- **What is wrong:** `resumeConversation: resumedConversation(spec, tail)` sits inside the `agentCli` options literal, but it does two more things. It pushes a line to `tail`, which is a side effect in what reads as a query (command-query separation). It also must run before `writeTranscript` truncates the same file a few lines below. That temporal coupling is visible only from the comment above the helper, not from `startSession` itself, so moving the property or reordering `startSession` would silently break resume.
- **Suggested change:** In `sessions.ts`, hoist the call to the top of `startSession` as a named step: `const resumeConversation = resumedConversation(spec, tail); // before writeTranscript truncates the transcript`. Pass the const into `agentCli`, so the order and the side effect show at the orchestration site.
- **Action:** fixed — `startSession` resolves `resumeConversation` as its first named step with a comment on the ordering, then passes the const to `agentCli`, `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.ts`

### 23. A third verbatim copy of the SessionHandle literal and the SessionSpec cast in the recordUsage tests

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-usage.test.ts:142`
- **What is wrong:** The new antigravity test repeats the same 11-line `SessionHandle` object (timeouts, AbortController, empty maps) and the `{ agent, target, label, usagePath } as unknown as SessionSpec` cast that the two tests above already spell out. Only `laneAgent` and the spec fields differ. The noise buries what the test varies and makes the fixtures change in three places (test readability, DRY).
- **Suggested change:** In `session-usage.test.ts`, extract `handleFor(laneAgent: AgentName): SessionHandle` and `specFor(agent, title, usagePath): SessionSpec` helpers at the top of the `recordUsage` describe, and use them in all three tests.
- **Action:** fixed — `specFor(agent, label, usagePath)` and `handleFor(laneAgent)` helpers used by all three `recordUsage` tests, `packages/workflow/agents/skills/yaawn-implement/scripts/session-usage.test.ts`

### 24. One Antigravity step-usage test packs four behaviours behind hand-summed expectations

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.test.ts:1147`
- **What is wrong:** The test checks the window bounds, skipping a non-JSON line, skipping a line without a timestamp, skipping a negative count, and the null peak, all in one fixture. The expected `4_000` / `2_400` / `120` make the reader find and add up the two in-window turns, among nine lines, to see which lines were dropped and why. That breaks the project rule "one assert per test / each test should verify one specific behavior" and is hard to read.
- **Suggested change:** In `step-usage.test.ts`, keep this test on the window (two in-window turns, one before, one after) and move the malformed-line cases (`"not json"`, no timestamp, `input_tokens: -1`) into a separate test named e.g. "skips malformed agy transcript lines without hiding the valid ones", with a single valid turn as the expected total.
- **Action:** fixed — the window test keeps only before/inside/after turns; a new test covers non-JSON, timestamp-less, negative-count and usage-less lines with a single valid turn as the total, `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.test.ts`

### 25. Installer.linkedAgents takes `readonly string[]` for values already narrowed to Agent, under a name that differs from the callee's

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/cli/install.ts:183`
- **What is wrong:** The caller at `install.ts:115` filters with `isAgent`, so the values are `Agent[]`, but the parameter widens them back to `string[]`. It is called `stageAgents` here and `claimed` in `link/uninstall.ts`'s `linkedAgents`, so one concept goes by two names across the call. The docblock ("counting each saved stage agent that holds a link it shares with another agent") also needs the implementation to make sense.
- **Suggested change:** In `install.ts`, type the parameter as `readonly Agent[]` and give it one name used on both sides (e.g. `savedStageAgents`). Name the filtered value at the call site (`const savedStageAgents = Object.values(previousAgents ?? {}).filter(isAgent);`). Reword the docblock as "…, also counting a shared link as held by every saved stage agent that places it".
- **Action:** fixed — `savedStageAgents: readonly Agent[]` named at the call site and used on both sides, docblock reworded, `packages/workflow/cli/src/cli/install.ts`, `packages/workflow/cli/src/link/uninstall.ts`

### 26. linkAgents docblock is hard to follow and wraps mid-sentence

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/link/install.ts:13`
- **What is wrong:** "gets the target of the agent the other yields to" names a yielding rule the reader cannot find in this file, and the run-on paragraph now breaks after "A failure is", leaving one orphaned clause per line. The comment explains less than it costs to read (comments rule: a comment must be clear and earn its place).
- **Suggested change:** In `link/install.ts`, split the docblock into short sentences and name the rule concretely. For example: "When Codex and Antigravity are both selected, AGENTS.md points to Antigravity's bridge, and shared links such as .agents/skills are placed and reported once." Then re-wrap the failure sentence as one paragraph.
- **Action:** fixed — docblock split into short paragraphs naming the Codex+Antigravity rule concretely, failure rules re-wrapped as one paragraph, `packages/workflow/cli/src/link/install.ts`

### 27. Which agent a shared link belongs to is decided in two modules, and uninstall relies on linker's filtering without saying so

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/link/uninstall.ts:77`
- **What is wrong:** `Linker.installed`/`ownsFileLink` (linker.ts:404–435) give the root AGENTS.md to one agent by its resolved target. `listedOnce`/`listingAgent` in uninstall.ts then give the shared `.agents/skills` links to "the holder that also holds a link no other agent holds". That heuristic only picks Antigravity because `installed()` has already removed AGENTS.md from Codex's entries. Nothing in either module states this dependency: change how `installed` lists file links and the skill-link listing silently flips. This is hidden coupling and low cohesion (clean-code: SRP, "keep related code together"; function-coupling instructions).
- **Suggested change:** in `packages/workflow/cli/src/link/uninstall.ts`, decide the owner of every shared path in one place. For example, let `Linker` expose an `owner(relative)` query (the agent whose file link is in place, else the first managing agent) and have `listedOnce` keep the entry whose agent equals that owner. Then drop the sole-holder heuristic, or at least name the dependency on `installed()` in `listedOnce`'s doc comment.
- **Action:** fixed — new `Linker.owner(relative)` decides the owner of every shared path in one place; `installed` and `listedOnce` both use it, the sole-holder heuristic is removed, `packages/workflow/cli/src/link/linker.ts`, `packages/workflow/cli/src/link/uninstall.ts`

### 28. The link status set is now declared twice and can drift

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/link/types.ts:24`
- **What is wrong:** `LinkStatus` still lists all eight statuses by hand. The same statuses are now listed a second time across `LinkPlacementResult.status`, `OwnFileKeptResult.status` and `OwnFileSupersededResult.status` (types.ts:71–100). A new status has to be added in two places, and nothing checks that the two lists agree (DRY).
- **Suggested change:** in `packages/workflow/cli/src/link/types.ts`, replace the hand-written `LinkStatus` union with `export type LinkStatus = LinkResult["status"];`, declared after `LinkResult`.
- **Action:** fixed — `LinkStatus` is derived as `LinkResult["status"]`, `packages/workflow/cli/src/link/types.ts`

### 29. `linkGroup` still builds the .yaawn pointer inline next to the new `pointerOf`

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/link/linker.ts:465`
- **What is wrong:** The change adds `pointerOf(group)` (linker.ts:298) for `${YAAWN_DIR}/${group.source}` and uses it in `keepOwnFile`, `ownFileResult` and `recordOwnFile`. `linkGroup` still writes the same template literal by hand (DRY).
- **Suggested change:** in `packages/workflow/cli/src/link/linker.ts`, change `relativeTarget(group.path, \`${YAAWN_DIR}/${group.source}\`)` to `relativeTarget(group.path, pointerOf(group))`.
- **Action:** fixed — `linkGroup` (and `entryTarget`) build on `pointerOf(group)`, `packages/workflow/cli/src/link/linker.ts`

### 30. `managingAgent` survives only as a wrapper for a single undefined check

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/link/linker.ts:253`
- **What is wrong:** After the switch to `managingAgents`, the exported `managingAgent` has one caller, `removeLink` in uninstall.ts:128, and that caller only tests it for `undefined`. "The first agent" no longer means anything now that links are shared. The wrapper is extra public surface that hides the plural nature of the lookup (dead-code / needless indirection).
- **Suggested change:** in `packages/workflow/cli/src/link/linker.ts`, remove `managingAgent`. In `packages/workflow/cli/src/link/uninstall.ts:128`, test `managingAgents(entry.path).length === 0` instead.
- **Action:** fixed — `managingAgent` removed; `removeLink` checks `managingAgents(entry.path).length === 0`, `packages/workflow/cli/src/link/linker.ts`, `packages/workflow/cli/src/link/uninstall.ts`

### 31. The Antigravity link tests mix result shapes, repeat literals and hold listing tests

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/link/link.test.ts:615`
- **What is wrong:** The test-readability rule (clean-code: readable, focused tests) is broken in four places:
  - The first test asserts a spread of `linksBelow` plus an inline `lstat(...).isSymbolicLink() ? ["AGENTS.md"] : []` ternary, which is hard to read.
  - Some tests use the `install()` Map and others use `linkAgents()` with an inline `results.filter((result) => result.path === "AGENTS.md")` (lines 639 and 675). The same filter exists as `agentsFileResults`, but only inside the nested describe (line 734).
  - The Antigravity bridge line is spelled out twice (lines 689 and 705), although `ANTIGRAVITY_LINE` holds it at line 719.
  - The `findInstalledLinks`/`linkedAgents` tests (lines 829–935) sit here rather than in the existing `findInstalledLinks, linkedAgents and removeLink` describe.
- **Suggested change:** in `packages/workflow/cli/src/link/link.test.ts`:
  - Hoist `agentsFileResults` and `ANTIGRAVITY_LINE` to the `linkAgents: Antigravity` describe and use them at lines 639, 675, 689 and 705.
  - Assert the first test with `expectResult` and `expectLink`, as the Codex test does.
  - Move the listing tests into the `findInstalledLinks, linkedAgents and removeLink` describe.
- **Action:** fixed — `agentsFileResults`/`ANTIGRAVITY_LINE` hoisted and reused, first test asserted with `expectResult`/`expectLink`, listing tests moved into the `findInstalledLinks, linkedAgents and removeLink` describe, `packages/workflow/cli/src/link/link.test.ts`

### 32. linker.ts adds a local AGENTS_FILE = "AGENTS.md" while the config barrel it imports from exports AGENTS_FILE = "yaawn-agents.json"

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/link/linker.ts:110`
- **What is wrong:** Part 3 adds `const AGENTS_FILE = "AGENTS.md"` (the project's root instructions file) to linker.ts. linker.ts imports `AGENT_ANTIGRAVITY`, `Agent` and others from `../config/index.js`. That barrel also re-exports `AGENTS_FILE` from `config/agents.ts:16`, a part 2 file, where it means the agent registry `yaawn-agents.json`. The CLI now has two constants with the same name for two different files. A reader who searches for `AGENTS_FILE` finds both. Adding `AGENTS_FILE` to the linker's existing import from config would shadow one with the other or fail to compile. This breaks the clean-code naming rule "use intention-revealing names", because the same name means different things in two modules of one package. Neither part session could see both files.
- **Suggested change:** In `packages/workflow/cli/src/link/linker.ts`, rename the local constant to say what it is, for example `ROOT_AGENTS_MD` or `ROOT_INSTRUCTIONS_FILE`. Update its uses in `CODEX_AGENTS_FILE`, `ANTIGRAVITY_AGENTS_FILE` and the doc comment above it.
- **Action:** fixed — local constant renamed `ROOT_AGENTS_MD`, `packages/workflow/cli/src/link/linker.ts`

### 33. The install report spreads `readers` by hand in three cases, although part 3's OwnFileFields gives every own-file result the field

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/cli/install-report.ts:138`
- **What is wrong:** Part 3 adds `readers` to every own-file result through the shared `OwnFileFields` and groups those results as `OwnFileResult` (`link/types.ts:81–106`). Part 2's `InstallReport.link` ignores that grouping. It repeats `{ ...values, readers: result.readers }` in the `LINK_REFERENCED`, `LINK_KEPT` and `LINK_SUPERSEDED` cases, and only the last case adds `outdated`. When an own-file status or placeholder is added, each case has to be edited the same way. The switch also gets harder to scan: four one-line cases sit next to three nested multi-line literals. This breaks DRY and "keep related code together" from the clean-code instructions.
- **Suggested change:** In `packages/workflow/cli/src/cli/install-report.ts`, build the shared values once for own-file results. For example, add a small `ownFileValues(result: OwnFileResult)` helper that returns `{ path, target, command, readers }`, plus `outdated` when the status is `LINK_SUPERSEDED`. Call `fill(message, ownFileValues(result))` in the three cases. Alternatively, merge `LINK_REFERENCED` and `LINK_KEPT` into one case and pick the message and reporter level from the status.
- **Action:** fixed — `ownFileValues(result: OwnFileResult)` (plus `linkValues`) builds the shared values once; the three own-file cases call `fill(message, ownFileValues(result))`, `packages/workflow/cli/src/cli/install-report.ts`
