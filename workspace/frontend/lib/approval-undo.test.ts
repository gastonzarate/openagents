// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { queueDecision, queuedDecision, undoDecision, UNDO_WINDOW_MS } from './approval-undo';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it('sends a decision only after the undo window', () => {
  const send = vi.fn().mockResolvedValue(undefined);
  queueDecision('a1', 'approve', send);
  expect(queuedDecision('a1')).toBe('approve');
  vi.advanceTimersByTime(UNDO_WINDOW_MS - 1);
  expect(send).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(send).toHaveBeenCalledWith(false);
  expect(queuedDecision('a1')).toBeNull();
});

it('an undo inside the window cancels the decision; after it, there is nothing to undo', () => {
  const send = vi.fn().mockResolvedValue(undefined);
  const undo = queueDecision('a2', 'reject', send);
  vi.advanceTimersByTime(5_000);
  expect(undo()).toBe(true);
  vi.advanceTimersByTime(UNDO_WINDOW_MS);
  expect(send).not.toHaveBeenCalled();
  expect(undo()).toBe(false);
  expect(undoDecision('a2')).toBe(false);
});

it('a second decision on the same request replaces the first', () => {
  const first = vi.fn().mockResolvedValue(undefined);
  const second = vi.fn().mockResolvedValue(undefined);
  queueDecision('a3', 'approve', first);
  queueDecision('a3', 'reject', second);
  vi.advanceTimersByTime(UNDO_WINDOW_MS);
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledOnce();
});

it('sends every held decision with keepalive when the page goes away', () => {
  const send = vi.fn().mockResolvedValue(undefined);
  queueDecision('a4', 'approve', send);
  window.dispatchEvent(new Event('pagehide'));
  expect(send).toHaveBeenCalledWith(true);
  vi.advanceTimersByTime(UNDO_WINDOW_MS);
  expect(send).toHaveBeenCalledOnce();
});
