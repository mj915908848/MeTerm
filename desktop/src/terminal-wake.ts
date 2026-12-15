// A sleeping webview can resume without visibilitychange. Sample only while
// visible so background timer throttling cannot trigger a second recovery.
export function watchTerminalWake(
  page: Document, detectSuspension: boolean, recover: (longSleep: boolean) => void,
): () => void {
  const threshold = 30_000;
  const interval = 10_000;
  let hidden = page.visibilityState !== 'visible';
  let last = Date.now();
  let timer: ReturnType<typeof setInterval> | undefined;

  function start() {
    if (!detectSuspension || hidden) return;
    timer = setInterval(() => {
      const now = Date.now();
      const gap = now - last;
      last = now;
      if (gap > interval + threshold && page.visibilityState === 'visible') recover(true);
    }, interval);
  }

  function visibilityChanged() {
    const nextHidden = page.visibilityState !== 'visible';
    if (nextHidden === hidden) return;
    hidden = nextHidden;
    const now = Date.now();
    const gap = now - last;
    last = now;
    if (hidden) {
      clearInterval(timer);
    } else {
      start();
      recover(gap > threshold);
    }
  }

  start();
  page.addEventListener('visibilitychange', visibilityChanged);
  return () => {
    clearInterval(timer);
    page.removeEventListener('visibilitychange', visibilityChanged);
  };
}
