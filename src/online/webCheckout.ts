/**
 * Buying on the web: Paddle's checkout (a window over the game; Paddle is the seller of record and takes the
 * payment). The game gets no payment details and does not believe the browser either: Paddle tells the server
 * that it was paid (server/shop.ts), and the bought change then shows up in the shop.
 * Paddle's script is loaded only when a player buys, and only from Paddle (its rule).
 */
export interface PaddleSetup {
  sandbox: boolean;
  /** Paddle's public client-side token. */
  token: string;
  price: string;
}

interface PaddleJs {
  Environment: { set(name: 'sandbox'): void };
  Initialize(o: { token: string; eventCallback(e: { name?: string }): void }): void;
  Checkout: { open(o: unknown): void; close(): void };
}

const SCRIPT = 'https://cdn.paddle.com/paddle/v2/paddle.js';
let ready: Promise<PaddleJs> | null = null;
let onEvent: (name: string) => void = () => {};

function load(o: PaddleSetup): Promise<PaddleJs> {
  ready ??= new Promise<PaddleJs>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SCRIPT;
    s.onerror = () => {
      s.remove();
      reject(new Error('blocked'));
    };
    s.onload = () => {
      const p = (window as unknown as { Paddle?: PaddleJs }).Paddle;
      if (!p) return reject(new Error('no_paddle'));
      if (o.sandbox) p.Environment.set('sandbox');
      p.Initialize({ token: o.token, eventCallback: (e) => onEvent(e.name ?? '') });
      resolve(p);
    };
    document.head.append(s);
  }).catch((e) => {
    ready = null; // the next try loads it again
    throw e;
  });
  return ready;
}

/** Opens the checkout for one change. 'paid': Paddle took the payment; 'failed': the checkout could not be opened. */
export async function buyOnWeb(o: PaddleSetup, player: string, locale: string): Promise<'paid' | 'closed' | 'failed'> {
  let paddle: PaddleJs;
  try {
    paddle = await load(o);
  } catch {
    return 'failed';
  }
  return new Promise((resolve) => {
    const end = (r: 'paid' | 'closed' | 'failed') => {
      onEvent = () => {};
      if (r !== 'closed') paddle.Checkout.close();
      resolve(r);
    };
    onEvent = (name) => {
      if (name === 'checkout.completed') end('paid');
      else if (name === 'checkout.closed') end('closed');
      else if (name === 'checkout.error') end('failed');
    };
    try {
      paddle.Checkout.open({
        items: [{ priceId: o.price, quantity: 1 }],
        customData: { player },
        settings: { displayMode: 'overlay', theme: 'dark', locale, showAddDiscounts: false },
      });
    } catch {
      end('failed');
    }
  });
}
