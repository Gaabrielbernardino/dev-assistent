import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { interpretUtterance } from '../orchestrator/orchestrator.client.js';
import { ProjectsService } from '../projects/projects.service.js';
import type { CreateOrderDto, Order } from './order.types.js';
import { OrdersStore } from './orders.store.js';

@Injectable()
export class OrdersService {
  private readonly store = new OrdersStore();

  constructor(private readonly projectsService: ProjectsService) {}

  async list(): Promise<Order[]> {
    const orders = await this.store.readAll();
    return orders.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getById(id: string): Promise<Order> {
    const orders = await this.store.readAll();
    const order = orders.find((item) => item.id === id);
    if (!order) {
      throw new NotFoundException('Pedido não encontrado');
    }
    return order;
  }

  async create(dto: CreateOrderDto): Promise<Order> {
    const utterance = dto.utterance?.trim() ?? '';
    const source = dto.source ?? 'text';
    const now = new Date().toISOString();

    if (!utterance) {
      const order: Order = {
        id: randomUUID(),
        utterance: '',
        source,
        projectSlug: null,
        intent: null,
        confidence: 0,
        highImpact: false,
        status: 'error',
        confirmationPrompt: null,
        message: 'Pedido vazio',
        createdAt: now,
        updatedAt: now,
      };
      await this.append(order);
      return order;
    }

    const projects = await this.projectsService.list();
    const interpreted = await interpretUtterance({
      utterance,
      source,
      projects: projects.map((project) => ({
        slug: project.slug,
        name: project.name,
        speakableAlias: project.speakableAlias,
      })),
    });

    const order: Order = {
      id: randomUUID(),
      utterance,
      source: interpreted.source,
      projectSlug: interpreted.projectSlug,
      intent: interpreted.intent,
      confidence: interpreted.confidence,
      highImpact: interpreted.highImpact,
      status: interpreted.status,
      confirmationPrompt: interpreted.confirmationPrompt ?? null,
      message: interpreted.message ?? null,
      createdAt: now,
      updatedAt: now,
    };

    await this.append(order);
    return order;
  }

  async confirm(id: string): Promise<Order> {
    const orders = await this.store.readAll();
    const index = orders.findIndex((item) => item.id === id);
    if (index < 0) {
      throw new NotFoundException('Pedido não encontrado');
    }

    const current = orders[index];
    if (current.status !== 'needs_confirmation') {
      throw new ConflictException(
        'Só é possível confirmar pedidos em needs_confirmation',
      );
    }

    const updated: Order = {
      ...current,
      status: 'accepted_stub',
      confirmationPrompt: null,
      message: 'Confirmado pelo usuário (stub)',
      updatedAt: new Date().toISOString(),
    };
    orders[index] = updated;
    await this.store.writeAll(orders);
    return updated;
  }

  async reject(id: string): Promise<Order> {
    const orders = await this.store.readAll();
    const index = orders.findIndex((item) => item.id === id);
    if (index < 0) {
      throw new NotFoundException('Pedido não encontrado');
    }

    const current = orders[index];
    if (current.status !== 'needs_confirmation') {
      throw new ConflictException(
        'Só é possível rejeitar pedidos em needs_confirmation',
      );
    }

    const updated: Order = {
      ...current,
      status: 'rejected',
      confirmationPrompt: null,
      message: 'Rejeitado pelo usuário',
      updatedAt: new Date().toISOString(),
    };
    orders[index] = updated;
    await this.store.writeAll(orders);
    return updated;
  }

  private async append(order: Order): Promise<void> {
    const orders = await this.store.readAll();
    orders.push(order);
    await this.store.writeAll(orders);
  }
}
