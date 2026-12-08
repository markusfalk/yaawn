repaired
out-of-issue: raised the "behind main" describe timeout in target-run.test.ts from 20 s to 60 s, matching the file's other git-heavy blocks — its ~490-git-call tests (12–22 s each) time out under load on the committed code without #197 too; no assertion changed
out-of-issue: gave the "verifyTarget fix loop" describe in verify-stage.test.ts a 30 s timeout instead of the 5 s default — its real git/shell repair-loop tests take up to 6 s alone and timed out under load; no assertion changed
