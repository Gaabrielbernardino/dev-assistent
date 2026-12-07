import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import type { CreateOrderDto, Order } from './order.types.js';
import { OrdersService } from './orders.service.js';

@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get()
  list(
    @Query('projectSlug') projectSlug?: string,
    @Query('workSessionId') workSessionId?: string,
  ): Promise<Order[]> {
    return this.ordersService.list({
      projectSlug: projectSlug?.trim() || undefined,
      workSessionId: workSessionId?.trim() || undefined,
    });
  }

  @Get(':id')
  getById(@Param('id') id: string): Promise<Order> {
    return this.ordersService.getById(id);
  }

  @Post()
  create(@Body() body: CreateOrderDto): Promise<Order> {
    return this.ordersService.create(body);
  }

  @Post(':id/confirm')
  confirm(
    @Param('id') id: string,
    @Body() body: { projectSlug?: string | null } = {},
  ): Promise<Order> {
    return this.ordersService.confirm(id, body);
  }

  @Post(':id/reject')
  reject(@Param('id') id: string): Promise<Order> {
    return this.ordersService.reject(id);
  }

  @Post(':id/cancel')
  cancel(@Param('id') id: string): Promise<Order> {
    return this.ordersService.cancel(id);
  }

  @Post(':id/retry')
  retry(@Param('id') id: string): Promise<Order> {
    return this.ordersService.retry(id);
  }

  @Post(':id/undo')
  undo(@Param('id') id: string): Promise<Order> {
    return this.ordersService.undo(id);
  }
}
