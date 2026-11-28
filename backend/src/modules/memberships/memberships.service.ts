import { Injectable } from '@nestjs/common';
import type { MembershipTier } from 'database';
import { PrismaService } from '../../prisma/prisma.service.js';
import { RazorpayService } from '../../common/razorpay/razorpay.service.js';
import type { MembershipCheckoutDto } from './dto/membership.dto.js';

// Mirrors the prices shown in frontend/src/components/PricingSection.tsx —
// no separate source of truth, so keep these in sync if that copy changes.
const TIER_PRICE_RUPEES: Record<MembershipTier, number> = {
  PRO: 99,
  PREMIUM: 199,
};

@Injectable()
export class MembershipsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly razorpay: RazorpayService,
  ) {}

  async checkout(userId: string, dto: MembershipCheckoutDto) {
    const amount = TIER_PRICE_RUPEES[dto.tier];
    const purchase = await this.prisma.membershipPurchase.create({
      data: { userId, tier: dto.tier, amount, status: 'CREATED' },
    });
    try {
      const order = await this.razorpay.createOrder(amount, purchase.id);
      await this.prisma.membershipPurchase.update({
        where: { id: purchase.id },
        data: { providerOrderId: order.id },
      });
      return { purchaseId: purchase.id, razorpayOrderId: order.id, razorpayKeyId: this.razorpay.publicKeyId(), amount };
    } catch (err) {
      // Order creation failed — don't leave a dangling CREATED row around.
      await this.prisma.membershipPurchase.delete({ where: { id: purchase.id } });
      throw err;
    }
  }

  async current(userId: string) {
    const profile = await this.prisma.customerProfile.findUnique({
      where: { userId },
      select: { membershipTier: true, membershipExpiresAt: true },
    });
    if (!profile?.membershipTier) return null;
    return { tier: profile.membershipTier, expiresAt: profile.membershipExpiresAt };
  }
}
