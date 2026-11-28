import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import * as https from 'node:https';

interface RazorpayOrder {
  id: string;
  amount: number;
  currency: string;
}

/**
 * Minimal Razorpay Orders API client using Node's core `https` module —
 * deliberately not `fetch` (undici), which this repo already found
 * unreliable for error reporting (see osm-import.service.ts's history: on
 * Render it threw a bare "TypeError: fetch failed" with no `.cause` at
 * all). No new npm dependency either way, consistent with this repo's
 * established minimal-dependency style.
 */
@Injectable()
export class RazorpayService {
  private get keyId(): string | undefined {
    return process.env.RAZORPAY_KEY_ID || undefined;
  }

  private get keySecret(): string | undefined {
    return process.env.RAZORPAY_KEY_SECRET || undefined;
  }

  isConfigured(): boolean {
    return !!(this.keyId && this.keySecret);
  }

  /** The publishable key id the frontend needs to open Checkout — never the secret. */
  publicKeyId(): string | null {
    return this.keyId ?? null;
  }

  /**
   * Creates a Razorpay order for `amountRupees` and returns its id. Throws
   * ServiceUnavailableException if Razorpay isn't configured yet (the
   * founder hasn't added test keys) or if the API call fails — callers
   * should let this propagate as a clear error, not swallow it.
   */
  createOrder(amountRupees: number, receipt: string): Promise<RazorpayOrder> {
    if (!this.keyId || !this.keySecret) {
      throw new ServiceUnavailableException('Online payment is not configured yet');
    }
    const keyId = this.keyId;
    const keySecret = this.keySecret;
    const body = JSON.stringify({
      amount: Math.round(amountRupees * 100),
      currency: 'INR',
      receipt,
    });
    const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');

    return new Promise((resolve, reject) => {
      const req = https.request(
        'https://api.razorpay.com/v1/orders',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(body),
            Authorization: `Basic ${auth}`,
          },
          timeout: 30_000,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8');
            if (res.statusCode == null || res.statusCode < 200 || res.statusCode >= 300) {
              reject(new ServiceUnavailableException(`Razorpay returned HTTP ${res.statusCode}: ${text.slice(0, 300)}`));
              return;
            }
            try {
              resolve(JSON.parse(text) as RazorpayOrder);
            } catch {
              reject(new ServiceUnavailableException(`Razorpay response was not valid JSON: ${text.slice(0, 300)}`));
            }
          });
        },
      );
      req.on('timeout', () => req.destroy(new Error('Razorpay order creation timed out after 30s')));
      req.on('error', (err: NodeJS.ErrnoException) => {
        reject(new ServiceUnavailableException(`${err.code ?? err.name ?? 'Error'}: ${err.message}`));
      });
      req.write(body);
      req.end();
    });
  }
}
