/** The error name every prompt's Ctrl+C cancellation carries, ours and the prompt libraries' alike. */
export const PROMPT_CANCELLED_NAME = 'ExitPromptError';

/** The error a prompt rejects with when Ctrl+C cancels it. */
export function promptCancelled(): Error {
  return Object.assign(new Error('cancelled'), { name: PROMPT_CANCELLED_NAME });
}
