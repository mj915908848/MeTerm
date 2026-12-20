import assert from 'node:assert/strict';
import test from 'node:test';
import { nextAgentRetry } from '../src/ai-agent-errors.ts';

test('transient failures retain their own backoff and retry limits', () => {
  for (const [category, maxAttempts, first, cap] of [
    ['network', 5, 1000, 10000],
    ['rate_limit', 10, 2000, 30000],
    ['server_error', 10, 5000, 60000],
  ] as const) {
    assert.deepEqual(nextAgentRetry(category, 0), { attempt: 1, maxAttempts, delayMs: first });
    assert.equal(nextAgentRetry(category, 1)?.delayMs, first * 2);
    assert.equal(nextAgentRetry(category, maxAttempts - 1)?.delayMs, cap);
    assert.equal(nextAgentRetry(category, maxAttempts), null);
  }
});

test('aborts, unknown errors and context overflow bypass timed retries', () => {
  for (const category of ['abort', 'unknown', 'context_overflow'] as const) {
    assert.equal(nextAgentRetry(category, 0), null);
  }
});
