// Razorpay Checkout is loaded at runtime from their CDN — same principle as
// the Style Finder's MediaPipe loader (lib/faceShape.ts): never bundled or
// npm-installed, so there's nothing to add to the lockfile.

const CHECKOUT_SRC = 'https://checkout.razorpay.com/v1/checkout.js';

interface RazorpayCheckoutOptions {
  key: string;
  order_id: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  handler: () => void;
  modal?: { ondismiss?: () => void };
  theme?: { color?: string };
}

interface RazorpayCheckoutInstance {
  open: () => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayCheckoutOptions) => RazorpayCheckoutInstance;
  }
}

let loadPromise: Promise<void> | null = null;

export function loadRazorpayCheckout(): Promise<void> {
  if (typeof window === 'undefined') return Promise.reject(new Error('Not in a browser'));
  if (window.Razorpay) return Promise.resolve();
  if (loadPromise) return loadPromise;

  loadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = CHECKOUT_SRC;
    script.onload = () => resolve();
    script.onerror = () => {
      loadPromise = null;
      reject(new Error('Could not load Razorpay Checkout'));
    };
    document.body.appendChild(script);
  });
  return loadPromise;
}

export function openRazorpayCheckout(opts: {
  keyId: string;
  orderId: string;
  amountRupees: number;
  name: string;
  description: string;
  onSuccess: () => void;
  onDismiss?: () => void;
}): void {
  if (!window.Razorpay) throw new Error('Razorpay Checkout did not load');
  const instance = new window.Razorpay({
    key: opts.keyId,
    order_id: opts.orderId,
    amount: Math.round(opts.amountRupees * 100),
    currency: 'INR',
    name: opts.name,
    description: opts.description,
    handler: opts.onSuccess,
    modal: opts.onDismiss ? { ondismiss: opts.onDismiss } : undefined,
    theme: { color: '#ea580c' },
  });
  instance.open();
}
