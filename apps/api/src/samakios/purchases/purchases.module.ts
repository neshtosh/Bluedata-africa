import {
  endpoints,
  type AdjustStockSchema,
  type CreatePurchaseSchema,
  type CreateStorageLocationSchema,
  type TransferStockSchema,
  type UpdateStorageLocationSchema,
  type ListBatchesQuerySchema,
  type ListPurchasesQuerySchema,
  type PayNowSchema,
} from '@blue/contracts';
import type { Id } from '@blue/primitives';
import { Body, Controller, Inject, Module, Param, Query, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { Endpoint } from '../../kernel/contract/endpoint.decorator.js';
import { ZodValidationPipe } from '../../kernel/validation/zod-validation.pipe.js';
import { assertPermission, RequirePermission } from '../../platform/access/access-policy.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { InventoryService } from './inventory.service.js';
import { PurchasesService } from './purchases.service.js';

const SAMAKIOS = { product: 'samakios' } as const;

@Controller()
export class PurchasesController {
  constructor(@Inject(PurchasesService) private readonly purchases: PurchasesService) {}

  @RequirePermission('samakios.purchases.read', SAMAKIOS)
  @Endpoint(endpoints.purchases.list)
  list(
    @Query(new ZodValidationPipe(endpoints.purchases.list.query))
    query: z.output<typeof ListPurchasesQuerySchema>,
  ) {
    return this.purchases.list(query);
  }

  @RequirePermission('samakios.purchases.manage', SAMAKIOS)
  @Endpoint(endpoints.purchases.create)
  create(
    @Body(new ZodValidationPipe(endpoints.purchases.create.body))
    body: z.output<typeof CreatePurchaseSchema>,
    @Req() request: FastifyRequest,
  ) {
    if (body.payment) assertPermission(request.blueAccess, 'samakios.payments.manage');
    return this.purchases.create(body);
  }

  @RequirePermission('samakios.purchases.manage', SAMAKIOS)
  @Endpoint(endpoints.purchases.confirm)
  confirm(
    @Param(new ZodValidationPipe(endpoints.purchases.confirm.params))
    params: { purchaseId: string },
    @Body(new ZodValidationPipe(endpoints.purchases.confirm.body))
    body: { version: number; storageLocationId?: string; payment?: z.output<typeof PayNowSchema> },
    @Req() request: FastifyRequest,
  ) {
    if (body.payment) assertPermission(request.blueAccess, 'samakios.payments.manage');
    return this.purchases.confirm(params.purchaseId as Id, body);
  }

  @RequirePermission('samakios.purchases.manage', SAMAKIOS)
  @Endpoint(endpoints.purchases.cancel)
  cancel(
    @Param(new ZodValidationPipe(endpoints.purchases.cancel.params))
    params: { purchaseId: string },
    @Body(new ZodValidationPipe(endpoints.purchases.cancel.body)) body: { version: number },
  ) {
    return this.purchases.cancel(params.purchaseId as Id, body.version);
  }
}

@Controller()
export class InventoryController {
  constructor(@Inject(InventoryService) private readonly inventory: InventoryService) {}

  @RequirePermission('samakios.inventory.read', SAMAKIOS)
  @Endpoint(endpoints.inventory.batches)
  batches(
    @Query(new ZodValidationPipe(endpoints.inventory.batches.query))
    query: z.output<typeof ListBatchesQuerySchema>,
  ) {
    return this.inventory.batches(query);
  }

  @RequirePermission('samakios.inventory.read', SAMAKIOS)
  @Endpoint(endpoints.inventory.summary)
  summary() {
    return this.inventory.summary();
  }

  @RequirePermission('samakios.inventory.read', SAMAKIOS)
  @Endpoint(endpoints.inventory.movements)
  movements(
    @Param(new ZodValidationPipe(endpoints.inventory.movements.params)) params: { batchId: string },
  ) {
    return this.inventory.movements(params.batchId as Id);
  }

  @RequirePermission('samakios.inventory.manage', SAMAKIOS)
  @Endpoint(endpoints.inventory.adjust)
  adjust(
    @Body(new ZodValidationPipe(endpoints.inventory.adjust.body))
    body: z.output<typeof AdjustStockSchema>,
  ) {
    return this.inventory.adjust(body);
  }

  @RequirePermission('samakios.inventory.manage', SAMAKIOS)
  @Endpoint(endpoints.inventory.transfer)
  transfer(
    @Body(new ZodValidationPipe(endpoints.inventory.transfer.body))
    body: z.output<typeof TransferStockSchema>,
  ) {
    return this.inventory.transfer(body);
  }

  @RequirePermission('samakios.inventory.read', SAMAKIOS)
  @Endpoint(endpoints.inventory.locations)
  locations() {
    return this.inventory.locations();
  }

  @RequirePermission('samakios.inventory.manage', SAMAKIOS)
  @Endpoint(endpoints.inventory.createLocation)
  createLocation(
    @Body(new ZodValidationPipe(endpoints.inventory.createLocation.body))
    body: z.output<typeof CreateStorageLocationSchema>,
  ) {
    return this.inventory.createLocation(body);
  }

  @RequirePermission('samakios.inventory.manage', SAMAKIOS)
  @Endpoint(endpoints.inventory.updateLocation)
  updateLocation(
    @Param(new ZodValidationPipe(endpoints.inventory.updateLocation.params))
    params: { locationId: string },
    @Body(new ZodValidationPipe(endpoints.inventory.updateLocation.body))
    body: z.output<typeof UpdateStorageLocationSchema>,
  ) {
    return this.inventory.updateLocation(params.locationId as Id, body);
  }
}

@Module({
  imports: [PaymentsModule],
  controllers: [PurchasesController, InventoryController],
  providers: [PurchasesService, InventoryService],
})
export class PurchasesModule {}
