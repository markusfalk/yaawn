# Summary: #183 — Run summary always shows agent, timing, and tokens per stage and perspective; drop --debug

Every run that ends done or failed now always shows, in its result summary, which agent ran each stage and each review perspective, when it ran, and how many tokens it used — no flag needed — while the `--debug` option is gone from the launch options (old scripts that still pass it keep working, silently ignored) and stopped runs stay minimal.
