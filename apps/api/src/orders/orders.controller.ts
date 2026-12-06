import {
  Body,
  Controller,
  Get,
  Param,
  Post,
} from '@nestjs/common';
import type { CreateOrderDto, Order } from './order.types.js';
import { OrdersService } from './orders.service.js';

@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get()
  list(): Promise<Order[]> {
    return this.ordersService.list();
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
  confirm(@Param('id') id: string): Promise<Order> {
    return this.ordersService.confirm(id);
  }

  @Post(':id/reject')
  reject(@Param('id') id: string): Promise<Order> {
    return this.ordersService.reject(id);
  }
}
