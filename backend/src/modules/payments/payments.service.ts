import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service.js';
import { RazorpayService } from '../../common/razorpay/razorpay.service.js';

// One-time charge per period, not real recurring auto-billing — the
// customer buys again once this lapses (see PricingSection.tsx / CLAUDE.md
// "Membership" for the scope call behind this).
const MEMBERSHIP_DAYS = 30;

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly razorpay: RazorpayService,
  ) {}

  /** The publishable key id only (never the secret) — null means "not configured yet". */
  getPublicConfig(): { keyId: string | null } {
    return { keyId: this.razorpay.publicKeyId() };
  }

  private verifySignature(rawBody: Buffer, signature: string): boolean {
    const secret = this.config.get<string>('RAZORPAY_WEBHOOK_SECRET', '');
    if (!secret) {
      this.logger.warn('RAZORPAY_WEBHOOK_SECRET not set — rejecting webhook (see §10 security requirements)');
      return false;
    }
    const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
    const expectedBuf = Buffer.from(expected);
    const signatureBuf = Buffer.from(signature);
    return expectedBuf.length === signatureBuf.length && timingSafeEqual(expectedBuf, signatureBuf);
  }

  async handleRazorpayWebhook(rawBody: Buffer, signature: string) {
    if (!this.verifySignature(rawBody, signature)) {
      throw new BadRequestException('Invalid webhook signature');
    }

    const event = JSON.parse(rawBody.toString('utf8'));

    // Expected flow per §7.3: payment.captured -> mark Payment PAID +
    // Booking CONFIRMED. A providerOrderId is used for exactly one of a
    // booking Payment or a MembershipPurchase, never both — try the
    // booking path first (the more common case), then membership.
    if (event.event === 'payment.captured') {
      const providerOrderId = event.payload?.payment?.entity?.order_id;
      if (!providerOrderId) return { ok: true };

      const payment = await this.prisma.payment.findFirst({ where: { providerOrderId } });
      if (payment) {
        await this.prisma.$transaction([
          this.prisma.payment.update({ where: { id: payment.id }, data: { status: 'PAID' } }),
          this.prisma.booking.update({ where: { id: payment.bookingId }, data: { status: 'CONFIRMED' } }),
        ]);
        // TODO: enqueue confirmation notification (job queue not wired yet).
        return { ok: true };
      }

      const membershipPurchase = await this.prisma.membershipPurchase.findFirst({ where: { providerOrderId } });
      if (membershipPurchase) {
        const expiresAt = new Date(Date.now() + MEMBERSHIP_DAYS * 24 * 60 * 60 * 1000);
        await this.prisma.$transaction([
          this.prisma.membershipPurchase.update({ where: { id: membershipPurchase.id }, data: { status: 'PAID' } }),
          this.prisma.customerProfile.upsert({
            where: { userId: membershipPurchase.userId },
            create: { userId: membershipPurchase.userId, membershipTier: membershipPurchase.tier, membershipExpiresAt: expiresAt },
            update: { membershipTier: membershipPurchase.tier, membershipExpiresAt: expiresAt },
          }),
        ]);
      }
    }

    return { ok: true };
  }
}
