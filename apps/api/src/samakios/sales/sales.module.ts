import {
  endpoints,
  type CreateSaleSchema,
  type FulfilSaleSchema,
  type ListSalesQuerySchema,
} from '@blue/contracts';
import type { Id } from '@blue/primitives';
import { Body, Controller, Inject, Module, Param, Query, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { Endpoint } from '../../kernel/contract/endpoint.decorator.js';
import { ZodValidationPipe } from '../../kernel/validation/zod-validation.pipe.js';
import { assertPermission, RequirePermission } from '../../platform/access/access-policy.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { SalesService } from './sales.service.js';

const SAMAKIOS = { product: 'samakios' } as const;

@Controller()
export class SalesController {
  constructor(@Inject(SalesService) private readonly sales: SalesService) {}

  @RequirePermission('samakios.sales.read', SAMAKIOS)
  @Endpoint(endpoints.sales.list)
  list(
    @Query(new ZodValidationPipe(endpoints.sales.list.query))
    query: z.output<typeof ListSalesQuerySchema>,
  ) {
    return this.sales.list(query);
  }

  @RequirePermission('samakios.sales.read', SAMAKIOS)
  @Endpoint(endpoints.sales.get)
  get(@Param(new ZodValidationPipe(endpoints.sales.get.params)) params: { saleId: string }) {
    return this.sales.get(params.saleId as Id);
  }

  @RequirePermission('samakios.sales.manage', SAMAKIOS)
  @Endpoint(endpoints.sales.create)
  create(
    @Body(new ZodValidationPipe(endpoints.sales.create.body))
    body: z.output<typeof CreateSaleSchema>,
    @Req() request: FastifyRequest,
  ) {
    if (body.payment) assertPermission(request.blueAccess, 'samakios.payments.manage');
    return this.sales.create(body);
  }

  @RequirePermission('samakios.sales.manage', SAMAKIOS)
  @Endpoint(endpoints.sales.fulfil)
  fulfil(
    @Param(new ZodValidationPipe(endpoints.sales.fulfil.params)) params: { saleId: string },
    @Body(new ZodValidationPipe(endpoints.sales.fulfil.body))
    body: z.output<typeof FulfilSaleSchema>,
    @Req() request: FastifyRequest,
  ) {
    if (body.payment) assertPermission(request.blueAccess, 'samakios.payments.manage');
    return this.sales.fulfil(params.saleId as Id, body);
  }

  @RequirePermission('samakios.sales.manage', SAMAKIOS)
  @Endpoint(endpoints.sales.cancel)
  cancel(
    @Param(new ZodValidationPipe(endpoints.sales.cancel.params)) params: { saleId: string },
    @Body(new ZodValidationPipe(endpoints.sales.cancel.body)) body: { version: number },
  ) {
    return this.sales.cancel(params.saleId as Id, body.version);
  }
}

@Module({ imports: [PaymentsModule], controllers: [SalesController], providers: [SalesService] })
export class SalesModule {}
