/**
 * A grace period for approval decisions: a click on Approve or Reject is held
 * here for UNDO_WINDOW_MS before it reaches the server, so a mistaken click can
 * be undone. A decision cannot be reverted once sent (the requesting agent is
 * woken at once), so the only safe undo is not sending it yet.
 *
 * The queue lives outside React: a decision is still sent if the card that made
 * it unmounts (the inbox row closes, the user moves to another page). When the
 * page goes away inside the window, every held decision is sent right then,
 * with a keepalive request, so closing the tab never loses a decision.
 */

export const UNDO_WINDOW_MS = 10_000;

export type QueuedDecision = 'approve' | 'reject';

type Entry = {
  decision: QueuedDecision;
  timer: ReturnType<typeof setTimeout>;
  send: (keepalive: boolean) => Promise<unknown>;
};

const queued = new Map<string, Entry>();
const listeners = new Set<() => void>();
let listening = false;

function notify() {
  for (const fn of listeners) fn();
}

function fire(id: string, keepalive: boolean) {
  const entry = queued.get(id);
  if (!entry) return;
  clearTimeout(entry.timer);
  queued.delete(id);
  notify();
  entry.send(keepalive).catch(() => {});
}

function onPageHide() {
  for (const id of Array.from(queued.keys())) fire(id, true);
}

/**
 * Holds `send` for `ms` and returns the undo: true if it cancelled the
 * decision, false if it had already been sent. `send` gets `keepalive` = true
 * when it runs because the page is going away. A second decision on the same
 * id replaces the first.
 */
export function queueDecision(
  id: string,
  decision: QueuedDecision,
  send: (keepalive: boolean) => Promise<unknown>,
  ms: number = UNDO_WINDOW_MS,
): () => boolean {
  if (!listening && typeof window !== 'undefined') {
    window.addEventListener('pagehide', onPageHide);
    listening = true;
  }
  const previous = queued.get(id);
  if (previous) clearTimeout(previous.timer);
  const entry: Entry = { decision, send, timer: setTimeout(() => fire(id, false), ms) };
  queued.set(id, entry);
  notify();
  return () => {
    if (queued.get(id) !== entry) return false;
    clearTimeout(entry.timer);
    queued.delete(id);
    notify();
    return true;
  };
}

/** The decision held for `id`, if any. */
export function queuedDecision(id: string): QueuedDecision | null {
  return queued.get(id)?.decision ?? null;
}

/** Cancels the decision held for `id`. True if there was one. */
export function undoDecision(id: string): boolean {
  const entry = queued.get(id);
  if (!entry) return false;
  clearTimeout(entry.timer);
  queued.delete(id);
  notify();
  return true;
}

/** Called whenever a decision is queued, sent or undone. Returns the unsubscribe. */
export function subscribeQueuedDecisions(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
