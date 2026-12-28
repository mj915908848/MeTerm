import assert from 'node:assert/strict';
import test from 'node:test';
import {
  NATIVE_PASTE_FALLBACK_DELAY_MS,
  PASTE_GESTURE_TTL_MS,
  PasteGestureCoordinator,
} from '../src/ai-paste-gesture.ts';

test('paste event claims the keystroke before the native fallback fires', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const coordinator = new PasteGestureCoordinator<string>();
  const fallbacks: number[] = [];

  const gesture = coordinator.begin('inst-a', (g) => fallbacks.push(g.id));
  assert.equal(coordinator.activeFor('inst-a'), gesture);
  assert.equal(coordinator.activeFor('inst-b'), null);

  coordinator.claimByPasteEvent(gesture);
  assert.equal(gesture.pasteEventHandled, true);
  assert.equal(coordinator.activeFor('inst-a'), null);

  t.mock.timers.tick(NATIVE_PASTE_FALLBACK_DELAY_MS);
  assert.deepEqual(fallbacks, []);
});

test('without a paste event the native fallback runs exactly once', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const coordinator = new PasteGestureCoordinator<string>();
  const fallbacks: number[] = [];

  const gesture = coordinator.begin('inst-a', (g) => fallbacks.push(g.id));
  t.mock.timers.tick(NATIVE_PASTE_FALLBACK_DELAY_MS);
  assert.deepEqual(fallbacks, [gesture.id]);

  t.mock.timers.tick(PASTE_GESTURE_TTL_MS);
  assert.deepEqual(fallbacks, [gesture.id]);
  assert.equal(coordinator.activeFor('inst-a'), null);
});

test('text paste claims the gesture and suppresses the image fallback', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const coordinator = new PasteGestureCoordinator<string>();
  const fallbacks: number[] = [];

  const gesture = coordinator.begin('inst-a', (g) => fallbacks.push(g.id));
  coordinator.claimByPasteEvent(gesture);
  t.mock.timers.tick(NATIVE_PASTE_FALLBACK_DELAY_MS);

  assert.deepEqual(fallbacks, []);
});

test('a late paste event within the TTL still finds the gesture the fallback started', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const coordinator = new PasteGestureCoordinator<string>();
  const started: number[] = [];

  const gesture = coordinator.begin('inst-a', (g) => started.push(g.id));
  t.mock.timers.tick(NATIVE_PASTE_FALLBACK_DELAY_MS);
  assert.deepEqual(started, [gesture.id]);

  // The `paste` event arrived after the grace period; it can still see
  // the gesture and observe `attached` before queuing anything.
  assert.equal(coordinator.activeFor('inst-a'), gesture);
  coordinator.claimByPasteEvent(gesture);
  assert.equal(coordinator.activeFor('inst-a'), null);
});

test('gesture expires after the TTL when no paste event arrives', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const coordinator = new PasteGestureCoordinator<string>();

  coordinator.begin('inst-a', () => {});
  assert.notEqual(coordinator.activeFor('inst-a'), null);

  t.mock.timers.tick(PASTE_GESTURE_TTL_MS);
  assert.equal(coordinator.activeFor('inst-a'), null);
});

test('standalone gestures leave an active keydown gesture untouched', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const coordinator = new PasteGestureCoordinator<string>();

  const keydown = coordinator.begin('inst-a', () => {});
  const button = coordinator.standalone('inst-b');

  assert.notEqual(button, keydown);
  assert.equal(button.pasteEventHandled, true);
  assert.equal(coordinator.activeFor('inst-a'), keydown);
  assert.equal(coordinator.activeFor('inst-b'), null);
});

test('each keystroke gets its own gesture so rapid pastes queue both images', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const coordinator = new PasteGestureCoordinator<string>();
  const fallbacks: number[] = [];

  const first = coordinator.begin('inst-a', (g) => fallbacks.push(g.id));
  const second = coordinator.begin('inst-a', (g) => fallbacks.push(g.id));
  assert.notEqual(first.id, second.id);

  t.mock.timers.tick(NATIVE_PASTE_FALLBACK_DELAY_MS);
  assert.deepEqual(fallbacks, [first.id, second.id]);
});
