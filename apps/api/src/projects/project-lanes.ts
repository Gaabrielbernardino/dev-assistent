import { ConflictException, Injectable } from '@nestjs/common';
import path from 'node:path';

/** Quem está usando a pasta do projeto agora. */
export type LaneHolder =
  | { kind: 'order'; orderId: string; title: string }
  /** Operação curta da mesa: desfazer, trocar de branch, git. */
  | { kind: 'operation'; label: string };

/** Projetos que apontam para a mesma pasta dividem a mesma pista. */
export function projectLaneKey(
  localPath: string | null | undefined,
): string | null {
  const raw = localPath?.trim();
  if (!raw) return null;
  const resolved = path.resolve(raw);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * Um escritor por pasta de projeto. Fica em memória porque o processo do agente
 * também não sobrevive ao restart da API. A pista só é solta quando o processo
 * termina de verdade — não quando a solicitação muda de status (cancelar é
 * imediato na UI, mas o CLI ainda pode gravar por alguns segundos).
 */
@Injectable()
export class ProjectLanes {
  private readonly holders = new Map<string, LaneHolder>();
  private releaseListener: ((key: string) => void) | null = null;

  /** Chamado sempre que uma pista fica livre (puxa a próxima da fila). */
  onRelease(listener: (key: string) => void): void {
    this.releaseListener = listener;
  }

  holder(key: string | null): LaneHolder | null {
    return key ? (this.holders.get(key) ?? null) : null;
  }

  isHeldBy(key: string | null, orderId: string): boolean {
    const current = this.holder(key);
    return current?.kind === 'order' && current.orderId === orderId;
  }

  /**
   * `handoffFrom`: a solicitação que falhou por cota passa a pista direto para a
   * substituta, sem deixar a fila entrar no meio.
   */
  acquire(
    key: string,
    order: { orderId: string; title: string },
    options: { handoffFrom?: string | null } = {},
  ): boolean {
    if (this.holders.has(key)) {
      const from = options.handoffFrom;
      if (!from || !this.isHeldBy(key, from)) return false;
    }
    this.holders.set(key, { kind: 'order', ...order });
    return true;
  }

  /** Só solta se a pista ainda for desta solicitação. */
  release(key: string, orderId: string): void {
    if (!this.isHeldBy(key, orderId)) return;
    this.holders.delete(key);
    this.releaseListener?.(key);
  }

  /** Roda `work` com a pasta só para si; recusa (409) se houver alguém usando. */
  async runExclusive<T>(
    localPath: string,
    label: string,
    work: () => Promise<T>,
  ): Promise<T> {
    const key = projectLaneKey(localPath);
    if (!key) return work();
    const current = this.holders.get(key);
    if (current) throw new ConflictException(laneBusyMessage(current, label));
    const holder: LaneHolder = { kind: 'operation', label };
    this.holders.set(key, holder);
    try {
      return await work();
    } finally {
      if (this.holders.get(key) === holder) {
        this.holders.delete(key);
        this.releaseListener?.(key);
      }
    }
  }
}

export function laneBusyMessage(holder: LaneHolder, label: string): string {
  if (holder.kind === 'order') {
    return `Um agente está trabalhando neste projeto (“${holder.title}”). Espere terminar ou pare a execução para ${label}.`;
  }
  return `A mesa está ocupada neste projeto (${holder.label}). Tente ${label} de novo em instantes.`;
}
