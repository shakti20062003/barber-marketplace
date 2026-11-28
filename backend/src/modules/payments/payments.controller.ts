import { BadRequestException, Controller, Get, Headers, Post, Req } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { Public } from '../../common/decorators/public.decorator.js';
import { PaymentsService } from './payments.service.js';

@Controller('webhooks/razorpay')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Public()
  @Post()
  async handleWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-razorpay-signature') signature: string | undefined,
  ) {
    if (!req.rawBody || !signature) {
      throw new BadRequestException('Missing signature or body');
    }
    return this.payments.handleRazorpayWebhook(req.rawBody, signature);
  }
}

@Controller('payments')
export class PaymentsConfigController {
  constructor(private readonly payments: PaymentsService) {}

  // Publishable key id only — null means Razorpay isn't configured yet, so
  // the frontend can show a graceful "coming soon" state instead of a
  // broken checkout call.
  @Public()
  @Get('config')
  getConfig() {
    return this.payments.getPublicConfig();
  }
}
