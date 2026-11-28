import { Module } from '@nestjs/common';
import { PaymentsController, PaymentsConfigController } from './payments.controller.js';
import { PaymentsService } from './payments.service.js';

@Module({
  controllers: [PaymentsController, PaymentsConfigController],
  providers: [PaymentsService],
})
export class PaymentsModule {}
