# Summary: #200 — Overnight run fails the review stage with "the review wrote no valid report" when the change touches folders with parentheses in their name

Overnight runs now review changes to files in folders whose names have brackets or parentheses, instead of failing with a vague error; when a file name still cannot be reviewed, the run stops and tells you what to fix.
