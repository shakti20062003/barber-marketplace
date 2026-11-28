import { Body, Controller, Get, Post } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { RateLimit } from '../../common/rate-limit/rate-limit.js';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy.js';
import { MembershipsService } from './memberships.service.js';
import { membershipCheckoutSchema, type MembershipCheckoutDto } from './dto/membership.dto.js';

@Controller('memberships')
@Roles('CUSTOMER')
export class MembershipsController {
  constructor(private readonly memberships: MembershipsService) {}

  @Get('me')
  current(@CurrentUser() user: AuthenticatedUser) {
    return this.memberships.current(user.id);
  }

  @Post('checkout')
  @RateLimit({ name: 'membership-checkout', limit: 10, windowSeconds: 3600, by: 'user' })
  checkout(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(membershipCheckoutSchema)) dto: MembershipCheckoutDto,
  ) {
    return this.memberships.checkout(user.id, dto);
  }
}
