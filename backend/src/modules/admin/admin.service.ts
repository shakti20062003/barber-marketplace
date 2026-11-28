import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { CreateCategoryDto, CreateCityDto, VerifyBusinessDto } from './dto/verify-business.dto.js';

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  pendingBusinesses() {
    return this.prisma.business.findMany({
      where: { verificationStatus: 'PENDING' },
      orderBy: { createdAt: 'asc' },
      include: {
        owner: { select: { name: true, phone: true, email: true } },
        city: { select: { name: true } },
        media: true,
        services: true,
        staff: true,
      },
    });
  }

  verifiedBusinesses() {
    return this.prisma.business.findMany({
      where: { verificationStatus: 'VERIFIED' },
      orderBy: { name: 'asc' },
      include: { owner: { select: { name: true, phone: true } }, city: { select: { name: true } } },
    });
  }

  /** Any verification status — backs the clickable Pending/Verified/Rejected tiles. */
  businessesByStatus(status: 'PENDING' | 'VERIFIED' | 'REJECTED') {
    return this.prisma.business.findMany({
      where: { verificationStatus: status },
      orderBy: { createdAt: 'desc' },
      include: {
        owner: { select: { name: true, phone: true, email: true } },
        city: { select: { name: true } },
        media: { orderBy: { order: 'asc' } },
        services: true,
        staff: true,
        _count: { select: { bookings: true, reviews: true } },
      },
    });
  }

  users(role: 'CUSTOMER' | 'OWNER') {
    return this.prisma.user.findMany({
      where: { role },
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: {
        id: true,
        name: true,
        phone: true,
        email: true,
        createdAt: true,
        customerProfile: { select: { reliabilityScore: true, noShowCountRolling: true } },
        businesses: { select: { id: true, name: true, verificationStatus: true } },
        _count: { select: { bookingsAsCustomer: true } },
      },
    });
  }

  recentBookings() {
    return this.prisma.booking.findMany({
      orderBy: { slotStart: 'desc' },
      take: 200,
      select: {
        id: true,
        slotStart: true,
        status: true,
        business: { select: { id: true, name: true } },
        customer: { select: { name: true } },
        service: { select: { name: true } },
        payment: { select: { amount: true, status: true } },
      },
    });
  }

  async stats() {
    const [pendingCount, verifiedCount, rejectedCount, customerCount, ownerCount, bookingCount] =
      await Promise.all([
        this.prisma.business.count({ where: { verificationStatus: 'PENDING' } }),
        this.prisma.business.count({ where: { verificationStatus: 'VERIFIED' } }),
        this.prisma.business.count({ where: { verificationStatus: 'REJECTED' } }),
        this.prisma.user.count({ where: { role: 'CUSTOMER' } }),
        this.prisma.user.count({ where: { role: 'OWNER' } }),
        this.prisma.booking.count(),
      ]);
    return { pendingCount, verifiedCount, rejectedCount, customerCount, ownerCount, bookingCount };
  }

  async verifyBusiness(adminUserId: string, businessId: string, dto: VerifyBusinessDto) {
    const business = await this.prisma.business.findUnique({ where: { id: businessId } });
    if (!business) throw new NotFoundException('Business not found');

    const [updated] = await this.prisma.$transaction([
      this.prisma.business.update({
        where: { id: businessId },
        data: { verificationStatus: dto.decision },
      }),
      this.prisma.auditLog.create({
        data: {
          actorUserId: adminUserId,
          action: `BUSINESS_${dto.decision}`,
          entityType: 'Business',
          entityId: businessId,
          metadata: { reason: dto.reason },
        },
      }),
      // Exactly one VERIFIED badge while verified, none otherwise (re-verifying
      // used to stack duplicates; unlisting used to leave the badge behind).
      this.prisma.businessTrustBadge.deleteMany({ where: { businessId, badgeType: 'VERIFIED' } }),
      ...(dto.decision === 'VERIFIED'
        ? [
            this.prisma.businessTrustBadge.create({
              data: { businessId, badgeType: 'VERIFIED', source: 'ADMIN' },
            }),
          ]
        : []),
    ]);

    return updated;
  }

  /**
   * Cleanup for a bad OpenStreetMap import — scoped to `claimed: false`
   * only, so this route can never remove a real salon that has services,
   * staff, bookings or reviews attached.
   */
  async deleteUnclaimedBusiness(businessId: string) {
    const business = await this.prisma.business.findUnique({ where: { id: businessId } });
    if (!business) throw new NotFoundException('Business not found');
    if (business.claimed) {
      throw new ForbiddenException('Only unclaimed listings can be deleted this way');
    }
    await this.prisma.business.delete({ where: { id: businessId } });
    return { deleted: true };
  }

  createCity(dto: CreateCityDto) {
    return this.prisma.city.create({ data: dto });
  }

  listCities() {
    return this.prisma.city.findMany({ orderBy: { name: 'asc' } });
  }

  createCategory(dto: CreateCategoryDto) {
    return this.prisma.category.create({ data: dto });
  }

  listCategories() {
    return this.prisma.category.findMany({ orderBy: { name: 'asc' } });
  }

  flaggedReviews() {
    // TODO: reviews need a `flagged` field once the moderation flow is
    // built out — for now this just surfaces the newest reviews so support
    // staff have somewhere to look (§FR-7.3, lightweight MVP version).
    return this.prisma.review.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: { business: { select: { name: true } }, customer: { select: { name: true } } },
    });
  }
}
