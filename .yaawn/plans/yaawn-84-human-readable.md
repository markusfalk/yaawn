Think of it like a nightlight that turns itself off when you wake up. Today, yaawn's overnight runs only know how to keep a Mac awake — they call a macOS tool called `caffeinate`. On Linux, there is no such call, so the run just stops when the machine dozes off.

This change teaches the same "stay awake" idea to Linux, using a different tool that ships with most Linux systems: `systemd-inhibit`. The module that used to be Mac-only (`caffeinate.ts`) gets renamed to `keep-awake.ts` and becomes a dispatcher: it looks at which platform it's running on and picks the right tool. On a Mac, nothing changes — the exact same `caffeinate` command runs as before. On Linux, it starts a `systemd-inhibit` process that tells the system "don't sleep, don't suspend when the lid closes."

#### How the pieces fit together

```mermaid
flowchart LR
    A[Overnight run starts] --> B{Which platform?}
    B -->|macOS| C[caffeinate -w pid<br/>unchanged from today]
    B -->|Linux| D[systemd-inhibit<br/>blocks sleep + lid close]
    B -->|other| E[Stop with clear message]
    C --> F[Run executes]
    D --> F
    F --> G[Run ends or Ctrl+C]
    G --> H[Inhibition released<br/>machine can sleep again]
```

#### The flow from today to the new state

**The module.** `caffeinate.ts` becomes `keep-awake.ts`. Its main function `keepAwakeWhileRunning()` checks `process.platform` and spawns the right tool. On macOS it spawns `caffeinate -ims -w <pid>` exactly as before. On Linux it spawns `systemd-inhibit --what=sleep:idle --who=yaawn --why=<reason> sleep infinity` as a detached background process.

**Cleanup.** On Linux, the inhibitor process would normally keep running after yaawn exits. A process exit handler kills it, so when the run finishes — or when you press Ctrl+C — the machine goes back to its normal power behavior and can sleep again. On macOS, `caffeinate -w <pid>` already cleans itself up when the watched process exits, so no extra handler is needed there.

**Preflight check.** Before any work starts, the module checks that the platform's tool exists (`which caffeinate` on macOS, `which systemd-inhibit` on Linux). If the tool is missing, or the platform isn't supported (like Windows), the run stops immediately with a clear explanation instead of failing later with an obscure error.

**The banner.** When the run starts, it prints a message telling you the machine will stay awake. The message names the actual platform — "The Mac stays awake" on macOS (byte-identical to today), "This Linux machine stays awake" on Linux. The "Plug it in — you can close the lid" advice stays on all platforms.

**The callers.** Three files import the keep-awake module: the implementation overnight orchestrator (`overnight.ts`), the parallel preflight check (`parallel.ts`), and the verification overnight orchestrator (`overnight.ts` in verify). All three get updated to use the renamed module, and the preflight checks become platform-aware.

**Tests.** A new `keep-awake.test.ts` covers the platform dispatch, the exact command arguments per platform, the missing-tool refusal, and the banner wording (making sure the Linux message never says "Mac").

**Docs and website.** Both SKILL.md files, the glossary entry for "Overnight run," and the website's prerequisites card get updated to mention Linux support alongside macOS.

**Packaging.** Every change is mirrored under `packages/workflow/agents/` so the published npm package stays in sync with the working copy.

#### What changes for the developer

- **Before:** Overnight runs only work on macOS. On Linux, the machine sleeps and the run stops.
- **After:** Overnight runs work on both macOS and Linux. The platform is detected automatically — no flags, no configuration. macOS behavior is completely unchanged.
