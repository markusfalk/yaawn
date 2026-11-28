# Review: #181 — Performance & scalability, part 1 of 3

## Verdict

blocking: 0
findings: 1
judged: yes
reviewed: all

Good enough to ship on performance. The resume reader reads at most a 64 KiB head and 1 MiB tail. Per-session argument building and token parsing are trivial. The only cost worth noting is the `agy models` network probe, which runs at every stage start in every lane.

## Findings

### 1. The `agy models` sign-in smoke probe runs at every stage start in every lane, not just once at pre-flight

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts:323`
- **What is wrong:** `antigravitySignInFailure` is part of `agentToolFailure`. Pre-flight calls `agentToolFailure`, and so does `stageAgentFailure` in `target-run.ts` at every stage start. When the `~/.gemini/antigravity-cli` folder exists, each call spawns `agy models`. That spawn is a full CLI start plus an authenticated network round-trip to list models, and it can wait up to 10 s before SIGKILL. An overnight run with L lanes and T targets pays this up to 5 × T times per lane, and L of these probes can hit Google's API at the same moment. Each probe delays its stage by seconds. The other agents' stage-start checks mostly test for a local file or keychain item, or run a version probe, with no network call. The cost grows linearly with targets and lanes and buys little: a sign-in that expires mid-run is already caught by the cause classifier, which stops the lane with the login fix.
- **Suggested change:** in `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`, keep the `agy models` smoke probe for the pre-flight check only. For example, give `agentToolFailure` an option (or add a pre-flight-only variant) that `preflight.ts` uses to call `antigravityAuthSmokeFailure`. The stage-start check would then rely on the cheap folder/ADC signal plus the classifier's expired-login handling. Another option is to memoise a passing probe result for the lifetime of the run process.

## Digest

- Part 1 adds Antigravity to the agent registry (`yaawn-agents.json`/`.ts`). It maps the agent to its `agy` binary (`agentBinary`, `agentOfRenamedBinary`) and adds model and effort defaults per stage.
- `yaawn-processes.ts` finds leftover `agy` processes by binary name and ignores processes merely named `antigravity`.
- `yaawn-tokens.ts` adds `antigravityTokens`. It reads a Gemini-style `usage`: input includes cache reads, and thinking tokens are added to output.
- `agent.ts` builds the `agy -p … --output-format stream-json` command line. That includes the model/effort word checks, `--effort` only for slugs without an effort suffix, `--print-timeout` from the lane timeout, and `--conversation <id>` for a resume.
- `agent.ts` also adds the Antigravity sign-in check (home folder or `AGY_ADC_AUTH`, confirmed with `agy models`) and the install check by `agy` binary. It splits the version helpers into `firstVersion`/`isVersionBelow`.
- `antigravity-resume.ts` reads a transcript's 64 KiB head and 1 MiB tail without following symlinks or blocking. It returns the last conversation id when no successful result event exists.
- `antigravity-warnings.ts` returns pre-flight advisories: a quota warning on every launch, and a version recommendation probed with `--version`, then `--help`.
- `failure-causes.ts` adds Antigravity's login fix. The docs (`README.md`, `SKILL.md`, `index.html`, the instructions files, the glossary) describe the new agent.
- Expects from other parts: `sessions.ts` to call `interruptedConversation` before the transcript is truncated, and `preflight.ts` to print the warnings. It also expects `session-usage.ts`/`usage.ts` to pick the last `result` event for `antigravityTokens`, and the CLI/link parts to install the Antigravity instructions.
