--- summary

#84 done
# Summary: #84 — Keep the computer awake during overnight runs on Linux

Think of a "do not disturb" sign on a hotel door. Until now, yaawn only knew how to hang that sign on a Mac. On Linux, the computer could doze off and the overnight run would stop. Now yaawn knows how to hang the sign on Linux too.

## What changed

- **One module, two platforms.** The old `caffeinate.ts` is now `keep-awake.ts`. It checks which system it runs on. On a Mac it runs `caffeinate`, the same way as before. On Linux it runs `systemd-inhibit`, a tool that ships with most Linux systems. It tells the system "don't sleep, don't suspend when the lid closes."
- **The sign comes down when the run ends.** On Linux, a small cleanup step stops the `systemd-inhibit` process when the run finishes or when you press Ctrl+C. Then the machine can sleep again. On a Mac, `caffeinate -w` already does this by itself.
- **Clear refusal up front.** Before any work starts, both overnight flows check that the right tool exists. If it is missing, or the platform is not supported (for example Windows), the run stops right away. It says why, instead of failing later with a confusing error.
- **Honest banner.** The start message still says "The Mac stays awake until the run ends." on a Mac. On Linux it says "This Linux machine stays awake until the run ends." That text is split over two lines so it fits the box. The "Plug it in" advice stays on both.
- **Callers updated.** `overnight.ts` and `parallel.ts` (implement) and `overnight.ts` (verify) now use the new module and the platform-aware check.
- **Tests.** The new `keep-awake.test.ts` checks which tool each platform picks, the exact command arguments, the cleanup, the refusals, and the banner wording. It also checks that the Linux banner never mentions "Mac".
- **Docs.** Both SKILL.md files, the "Overnight run" glossary entry, and the website's prerequisites card now mention Linux. On Linux, the keep-awake also works on battery, so a laptop can drain overnight. That is why "Plug it in" stays.
- **Package copy.** Every change is mirrored under `packages/workflow/agents/`. `diff -r` shows the two copies match.

Nothing was committed, and no tests, builds or lint were run. That is left for `/yaawn-verify-executed-plan`.

## Manual checks for you

- Manual UI test (Definition of Done): the prerequisites card in `index.html` changed. Look at it in a browser.
- AC #1, #2: on a plugged-in Linux machine, start an overnight run. Leave it alone and close the lid. The machine must not sleep or suspend.
- AC #6: on Linux, let a run finish, and in a second test stop one with Ctrl+C. Each time, confirm the machine can sleep again (`systemd-inhibit --list` no longer shows yaawn).
- AC #5: on a machine without `systemd-inhibit`, confirm the run refuses at startup with a clear explanation.
- AC #7: on a Mac, confirm the overnight behavior and the banner are unchanged.
- Look at the Linux banner in a terminal. Its wording wraps over two lines ("This Linux machine stays awake" / "until the run ends.") and should still look right inside the box.
### Review

# Review: #84

## Verdict

blocking: 0

The working-tree changes outside `.yaawn/plans/` are in scope, align with the implementation plan (including design decisions and open-question answers), and stay consistent with the clean-code/instruction and OWASP review axes.

## Findings

No findings.

run result: all 1 targets done

worktree: /Users/markusfalk/Projekte/yaawn/yaawn-84-keep-the-computer-awake-during-overnight

branch: yaawn/84
