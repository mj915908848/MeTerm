// A Web Lock lasts until the tab changes conversation or the WebView exits.
// The channel only carries focus requests, never chat content or host details.
export type ReleaseConversation = () => Promise<void>;
type Claim = ReleaseConversation | 'focused' | 'busy';

export function claimConversation(
  id: string,
  focus: () => Promise<boolean>,
  interactive: boolean,
  locks: LockManager | undefined = globalThis.navigator?.locks,
): Promise<Claim> {
  if (!locks || typeof BroadcastChannel === 'undefined') return Promise.resolve('busy');
  const name = 'meterm:chat-open:' + id;
  return new Promise<Claim>((resolve) => {
    const held = locks.request(name, { ifAvailable: true }, async lock => {
      if (!lock && !interactive) { resolve('busy'); return; }
      const channel = new BroadcastChannel(name);
      try {
        if (!lock) {
          const token = crypto.randomUUID();
          const answer = await new Promise<boolean>(reply => {
            const timer = setTimeout(() => reply(false), 2500);
            channel.onmessage = ({ data }) => {
              if (data?.reply !== token) return;
              clearTimeout(timer);
              reply(data.ok === true);
            };
            channel.postMessage({ focus: token });
          });
          resolve(answer ? 'focused' : 'busy');
          return;
        }
        await new Promise<void>(release => {
          channel.onmessage = async ({ data }) => {
            if (typeof data?.focus !== 'string') return;
            const ok = await focus().catch(() => false);
            if (channel.onmessage) channel.postMessage({ reply: data.focus, ok });
          };
          resolve(async () => { release(); await held; });
        });
      } finally {
        channel.onmessage = null;
        channel.close();
      }
    });
    void held.catch(() => resolve('busy'));
  });
}
