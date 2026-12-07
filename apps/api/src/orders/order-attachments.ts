import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import type {
  CreateOrderAttachmentDto,
  OrderAttachment,
} from './order.types.js';

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
const defaultDataDir = path.resolve(moduleDir, '../../../data');

export const MAX_ORDER_ATTACHMENTS = 8;
export const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;
export const MAX_ATTACHMENTS_TOTAL_BYTES = 24 * 1024 * 1024;

const BLOCKED_EXTENSIONS = new Set([
  '.exe',
  '.bat',
  '.cmd',
  '.com',
  '.msi',
  '.scr',
  '.ps1',
  '.vbs',
]);

function attachmentsRoot(): string {
  const fromEnv = process.env.DEV_ASSISTENT_DATA_DIR?.trim();
  const dataDir = fromEnv ? path.resolve(fromEnv) : defaultDataDir;
  return path.join(dataDir, 'order-attachments');
}

function sanitizeFileName(name: string): string {
  const base = path.basename(name || 'anexo').replace(/[^\w.\- ()[\]]+/g, '_');
  const trimmed = base.trim() || 'anexo';
  return trimmed.slice(0, 120);
}

function decodeBase64(contentBase64: string): Buffer {
  const raw = contentBase64.includes(',')
    ? contentBase64.slice(contentBase64.indexOf(',') + 1)
    : contentBase64;
  try {
    return Buffer.from(raw, 'base64');
  } catch {
    throw new BadRequestException('Anexo inválido (base64).');
  }
}

export function formatAttachmentsPromptBlock(
  attachments: OrderAttachment[] | null | undefined,
): string[] {
  if (!attachments?.length) return [];
  return [
    '',
    'Anexos do usuário (leia estes arquivos no disco; caminhos absolutos):',
    ...attachments.map(
      (item) =>
        `- ${item.name} (${item.mimeType || 'application/octet-stream'}, ${item.size} bytes): ${item.path}`,
    ),
  ];
}

/** Relê anexos já salvos para reenviar num retry. */
export async function attachmentsToCreateDto(
  attachments: OrderAttachment[] | null | undefined,
): Promise<CreateOrderAttachmentDto[]> {
  if (!attachments?.length) return [];
  const out: CreateOrderAttachmentDto[] = [];
  for (const item of attachments) {
    try {
      const buffer = await readFile(item.path);
      out.push({
        name: item.name,
        mimeType: item.mimeType,
        contentBase64: buffer.toString('base64'),
      });
    } catch {
      // Arquivo sumiu — segue sem esse anexo.
    }
  }
  return out;
}

export async function saveOrderAttachments(
  orderId: string,
  inputs: CreateOrderAttachmentDto[] | null | undefined,
): Promise<OrderAttachment[]> {
  if (!inputs?.length) return [];
  if (inputs.length > MAX_ORDER_ATTACHMENTS) {
    throw new BadRequestException(
      `No máximo ${MAX_ORDER_ATTACHMENTS} anexos por pedido.`,
    );
  }

  const dir = path.join(attachmentsRoot(), orderId);
  await mkdir(dir, { recursive: true });

  const saved: OrderAttachment[] = [];
  let total = 0;

  for (const input of inputs) {
    const name = sanitizeFileName(input.name ?? 'anexo');
    const ext = path.extname(name).toLowerCase();
    if (BLOCKED_EXTENSIONS.has(ext)) {
      throw new BadRequestException(`Tipo de arquivo bloqueado: ${ext}`);
    }

    const buffer = decodeBase64(input.contentBase64 ?? '');
    if (buffer.length === 0) {
      throw new BadRequestException(`Anexo vazio: ${name}`);
    }
    if (buffer.length > MAX_ATTACHMENT_BYTES) {
      throw new BadRequestException(
        `Anexo muito grande (máx. ${MAX_ATTACHMENT_BYTES / (1024 * 1024)} MB): ${name}`,
      );
    }
    total += buffer.length;
    if (total > MAX_ATTACHMENTS_TOTAL_BYTES) {
      throw new BadRequestException(
        `Total de anexos excede ${MAX_ATTACHMENTS_TOTAL_BYTES / (1024 * 1024)} MB.`,
      );
    }

    const id = randomUUID();
    const storedName = `${id.slice(0, 8)}-${name}`;
    const absolutePath = path.join(dir, storedName);
    await writeFile(absolutePath, buffer);

    saved.push({
      id,
      name,
      mimeType: (input.mimeType || 'application/octet-stream').slice(0, 120),
      size: buffer.length,
      path: absolutePath,
    });
  }

  return saved;
}
