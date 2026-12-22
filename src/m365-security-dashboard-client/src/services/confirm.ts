/**
 * In-app confirmation dialogs, replacing native window.confirm().
 *
 * Native dialogs ignore the app theme, cannot be styled, are suppressible by the
 * browser ("prevent this page from creating additional dialogs"), and block the
 * event loop. For destructive actions in a security tool the prompt must always
 * appear and must state consequences clearly.
 *
 * Mirrors the toast.ts registration pattern: the host component registers a
 * handler, callers await a promise.
 */
export type ConfirmRequest = {
  title: string;
  message: string;
  /** Label for the confirming button. Say what happens: "Delete policy", not "OK". */
  confirmLabel?: string;
  cancelLabel?: string;
  /** Styles the confirm button as destructive. */
  danger?: boolean;
  /** Both labelled buttons go ahead, so the dialog also needs a way out. Set by chooseAction. */
  choice?: boolean;
};

/** null = dismissed: only possible when `choice` is set. */
export type ConfirmAnswer = boolean | null;

let _requestConfirm: ((r: ConfirmRequest) => Promise<ConfirmAnswer>) | null = null;

/** Ask the user to confirm. Resolves true when confirmed, false when cancelled. */
export async function confirmAction(request: ConfirmRequest): Promise<boolean> {
  return (await ask(request)) === true;
}

/**
 * Ask which of two ways to go ahead. Resolves true for confirmLabel, false for
 * cancelLabel, and null when the user backs out with Cancel, Escape or a click
 * outside: the caller must then do nothing.
 */
export function chooseAction(request: ConfirmRequest): Promise<ConfirmAnswer> {
  return ask({ ...request, choice: true });
}

function ask(request: ConfirmRequest): Promise<ConfirmAnswer> {
  if (!_requestConfirm) {
    // Host not mounted — fail closed rather than performing a destructive action.
    console.warn("Confirm system not initialized; denying action:", request.title);
    return Promise.resolve(null);
  }
  return _requestConfirm(request);
}

export function registerConfirmHandler(handler: (r: ConfirmRequest) => Promise<ConfirmAnswer>): () => void {
  _requestConfirm = handler;
  return () => { _requestConfirm = null; };
}
