const FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const FRAME_INTERVAL_MS = 80;
const CLEAR_LINE = "\r\u001b[2K";

/** The stream the spinner animates on. */
export interface SpinnerTarget {
  readonly isTTY?: boolean;
  write(text: string): boolean;
}

/**
 * Shows an animated line while task runs and clears it afterwards, whether
 * task succeeds or throws. Does nothing but run task when target is not a
 * terminal, so piped output stays free of carriage returns.
 */
export async function withSpinner<T>(target: SpinnerTarget, text: string, task: () => Promise<T>): Promise<T> {
  if (target.isTTY !== true) {
    return task();
  }
  const stop = startSpinner(target, text);
  try {
    return await task();
  } finally {
    stop();
  }
}

function startSpinner(target: SpinnerTarget, text: string): () => void {
  let frame = 0;
  const render = (): void => {
    target.write(`${CLEAR_LINE}${FRAMES[frame % FRAMES.length] ?? ""} ${text}`);
    frame++;
  };
  render();
  const timer = setInterval(render, FRAME_INTERVAL_MS);
  timer.unref();
  return () => {
    clearInterval(timer);
    target.write(CLEAR_LINE);
  };
}
