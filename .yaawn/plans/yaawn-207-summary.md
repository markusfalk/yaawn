# Summary: #207 — Overnight runs change installed yaawn files that the next update overwrites

Overnight runs no longer edit yaawn's own built-in files, because the next yaawn update would overwrite that edit and hide the real bug; a problem caused by one of those files is now reported as a yaawn bug, and only its own target stops while the other targets keep running.
