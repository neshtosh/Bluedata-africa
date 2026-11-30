import {
  endpoints,
  type AllocatePaymentSchema,
  type CreatePaymentSchema,
  type ListPaymentsQuerySchema,
} from '@blue/contracts';
import type { Id } from '@blue/primitives';
import { Body, Controller, Inject, Module, Param, Query } from '@nestjs/common';
import type { z } from 'zod';
import { Endpoint } from '../../kernel/contract/endpoint.decorator.js';
import { ZodValidationPipe } from '../../kernel/validation/zod-validation.pipe.js';
import { RequirePermission } from '../../platform/access/access-policy.js';
import { PaymentsService } from './payments.service.js';

const SAMAKIOS = { product: 'samakios' } as const;

@Controller()
export class PaymentsController {
  constructor(@Inject(PaymentsService) private readonly payments: PaymentsService) {}

  @RequirePermission('samakios.payments.read', SAMAKIOS)
  @Endpoint(endpoints.payments.list)
  list(
    @Query(new ZodValidationPipe(endpoints.payments.list.query))
    query: z.output<typeof ListPaymentsQuerySchema>,
  ) {
    return this.payments.list(query);
  }

  @RequirePermission('samakios.payments.read', SAMAKIOS)
  @Endpoint(endpoints.payments.get)
  get(@Param(new ZodValidationPipe(endpoints.payments.get.params)) params: { paymentId: string }) {
    return this.payments.get(params.paymentId as Id);
  }

  @RequirePermission('samakios.payments.manage', SAMAKIOS)
  @Endpoint(endpoints.payments.create)
  create(
    @Body(new ZodValidationPipe(endpoints.payments.create.body))
    body: z.output<typeof CreatePaymentSchema>,
  ) {
    return this.payments.create(body);
  }

  @RequirePermission('samakios.payments.manage', SAMAKIOS)
  @Endpoint(endpoints.payments.allocate)
  allocate(
    @Param(new ZodValidationPipe(endpoints.payments.allocate.params)) params: { paymentId: string },
    @Body(new ZodValidationPipe(endpoints.payments.allocate.body))
    body: z.output<typeof AllocatePaymentSchema>,
  ) {
    return this.payments.allocate(params.paymentId as Id, body.allocations);
  }

  @RequirePermission('samakios.payments.manage', SAMAKIOS)
  @Endpoint(endpoints.payments.reverse)
  reverse(
    @Param(new ZodValidationPipe(endpoints.payments.reverse.params)) params: { paymentId: string },
    @Body(new ZodValidationPipe(endpoints.payments.reverse.body))
    body: { version: number; reason: string },
  ) {
    return this.payments.reverse(params.paymentId as Id, body);
  }

  @RequirePermission('samakios.payments.read', SAMAKIOS)
  @Endpoint(endpoints.payments.balances)
  balances() {
    return this.payments.balances();
  }

  @RequirePermission('samakios.payments.read', SAMAKIOS)
  @Endpoint(endpoints.payments.account)
  account(
    @Param(new ZodValidationPipe(endpoints.payments.account.params)) params: { partnerId: string },
  ) {
    return this.payments.account(params.partnerId as Id);
  }
}

@Module({
  controllers: [PaymentsController],
  providers: [PaymentsService],
  exports: [PaymentsService],
})
export class PaymentsModule {}
