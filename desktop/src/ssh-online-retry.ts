// One explicit request per disconnected pane. An online event only indicates
// that the device has a network again, not that the SSH endpoint is reachable.
export function watchOnlineRetry(
  host: Window,
  page: Document,
  render: (offline: boolean, armed: boolean) => void,
  retry: () => void,
) {
  let armed = false;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function update() {
    clearTimeout(timer);
    if (stopped) return;
    const offline = host.navigator.onLine === false;
    render(offline, armed);
    if (!armed || offline || page.visibilityState !== 'visible') return;
    // Give Wi-Fi and VPN routes time to settle. A new offline event restarts
    // the wait, and a hidden window cannot pop up an authentication dialog.
    timer = setTimeout(() => {
      if (stopped || !armed || !host.navigator.onLine || page.visibilityState !== 'visible') return;
      armed = false;
      render(false, false);
      retry();
    }, 2000);
  }

  host.addEventListener('online', update);
  host.addEventListener('offline', update);
  page.addEventListener('visibilitychange', update);
  update();
  return {
    toggle() {
      if (stopped || (!armed && host.navigator.onLine)) return;
      armed = !armed;
      update();
    },
    cancel() {
      armed = false;
      update();
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      host.removeEventListener('online', update);
      host.removeEventListener('offline', update);
      page.removeEventListener('visibilitychange', update);
    },
  };
}
