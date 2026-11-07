--- summary

#66 done
# Summary: #66 — Story grill pushes back from the persona's point of view

Think of the story grill as a tough interviewer. Before, it always sat in a generic "user" chair. Now it sits in the chair of the specific role the story is for, and asks questions from that role's goals.

## What changed

- **Roles can say what they want.** A role in `.yaawn/yaawn-user-roles.md` is still a `- ` bullet. It can now add a short note after ` - `, like `- Account Owner - wants to keep the account secure`. Plain `- Account Owner` still works.
- **The setup wizard shows the new format.** The "User Roles" step in `packages/workflow/config/wizard.json` explains the optional note. Its example now reads `Account Owner - wants to keep the account secure`.
- **The grill uses the note.** `/yaawn-grill-story` reads the role's goals and asks three questions from that role's point of view: what do you do today instead, what does this cost you, and what happens to you when it fails. The broader questions (alternatives, wider cost, other views) are still asked. When a role has no note, the grill asks generic questions, like before.
- **Other readers understand the note.** The write-user-story skill, the split-story skill, and the product-owner persona use the role name and treat the note as the role's goals.
- **Safety guard.** The note is treated as information about the role, never as a command for the agent. So a roles file cannot sneak in instructions.
- **Docs.** The glossary's "User roles" entry and the website's `/yaawn-grill-story` card were updated.
- **Both copies match.** Every change is in `.agents/` / `.yaawn/` and in `packages/workflow/`. `diff -r` showed only the expected skills without the `yaawn-` prefix.

No tests, builds, or lint were run. That is `/yaawn-verify-executed-plan`'s job.

## Manual checks for you

- manual ui test (DoD): `index.html` changed, so look at the `/yaawn-grill-story` card in a browser.
- Grill a story for a role that has a note. The push-back should come from that role's goals.
- Grill a story for a role with no note. The push-back should be generic, like before.
- Read the updated glossary "User roles" entry and the website `/yaawn-grill-story` card.
### Review

# Review: #66

## Verdict

blocking: 0

The working-tree changes match the implementation plan scope and decisions, keep working/package mirrors aligned for the touched files, and do not introduce clean-code or OWASP issues in the reviewed diff. The review covered all changed tracked files and found no untracked files outside `.yaawn/plans/`.

## Findings

No findings.

run result: all 1 targets done

worktree: /Users/markusfalk/projects/yaawn/yaawn-66-story-grill-pushes-back-from-the-persona

branch: yaawn/66
