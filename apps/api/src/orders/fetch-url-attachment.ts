import { BadRequestException } from '@nestjs/common';
import { isIP } from 'node:net';
import path from 'node:path';
import { MAX_ATTACHMENT_BYTES } from './order-attachments.js';
import type { CreateOrderAttachmentDto } from './order.types.js';

const FETCH_TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 3;

/** Hosts/IPs locais ou de metadata — bloqueados (SSRF). */
function isBlockedHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '');
  if (
    host === 'localhost' ||
    host === 'metadata.google.internal' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }

  const ipVersion = isIP(host);
  if (ipVersion === 0) return false;

  if (ipVersion === 4) {
    const parts = host.split('.').map((p) => Number(p));
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    return false;
  }

  // IPv6: loopback, link-local, ULA, IPv4-mapped
  if (host === '::1' || host === '::') return true;
  if (host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) {
    return true;
  }
  if (host.startsWith('::ffff:')) {
    return isBlockedHostname(host.slice('::ffff:'.length));
  }
  return false;
}

function assertSafeHttpUrl(raw: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new BadRequestException('URL inválida.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new BadRequestException('Só http(s) é permitido.');
  }
  if (parsed.username || parsed.password) {
    throw new BadRequestException('URL com credenciais não é permitida.');
  }
  if (isBlockedHostname(parsed.hostname)) {
    throw new BadRequestException('Host da URL não é permitido.');
  }
  return parsed;
}

function guessName(url: URL, contentType: string | null): string {
  const base = path.basename(url.pathname) || 'pagina';
  const cleaned = base.replace(/[^\w.\- ()[\]]+/g, '_').slice(0, 100);
  if (cleaned.includes('.')) return cleaned || 'pagina.html';
  if (contentType?.includes('json')) return `${cleaned || 'dados'}.json`;
  if (contentType?.includes('markdown')) return `${cleaned || 'doc'}.md`;
  if (contentType?.includes('html')) return `${cleaned || 'pagina'}.html`;
  if (contentType?.startsWith('text/')) return `${cleaned || 'texto'}.txt`;
  return cleaned || 'anexo-web';
}

function guessMime(contentType: string | null, name: string): string {
  if (contentType) {
    const mime = contentType.split(';')[0]?.trim();
    if (mime) return mime.slice(0, 120);
  }
  const ext = path.extname(name).toLowerCase();
  if (ext === '.md') return 'text/markdown';
  if (ext === '.json') return 'application/json';
  if (ext === '.html' || ext === '.htm') return 'text/html';
  if (ext === '.txt') return 'text/plain';
  if (ext === '.pdf') return 'application/pdf';
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  return 'application/octet-stream';
}

async function readBodyLimited(
  res: Response,
  maxBytes: number,
): Promise<Buffer> {
  if (!res.body) {
    const ab = await res.arrayBuffer();
    const buf = Buffer.from(ab);
    if (buf.byteLength > maxBytes) {
      throw new BadRequestException(
        `Conteúdo acima de ${maxBytes / (1024 * 1024)} MB.`,
      );
    }
    return buf;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      try {
        await reader.cancel();
      } catch {
        // ignore
      }
      throw new BadRequestException(
        `Conteúdo acima de ${maxBytes / (1024 * 1024)} MB.`,
      );
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c)));
}

/**
 * Baixa uma URL pública e devolve no formato de anexo da solicitação.
 * Bloqueia hosts locais/privados (SSRF) e limita tamanho/timeout.
 */
export async function fetchUrlAsAttachment(
  rawUrl: string,
): Promise<CreateOrderAttachmentDto & { size: number; url: string }> {
  let current = assertSafeHttpUrl(rawUrl);
  let res: Response | null = null;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      res = await fetch(current.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          Accept: 'text/*,application/json,application/pdf,image/*,*/*',
          'User-Agent': 'DevAssistent-Desk/1.0',
        },
      });
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        throw new BadRequestException('Tempo esgotado ao baixar a URL.');
      }
      throw new BadRequestException(
        err instanceof Error ? err.message : 'Falha ao baixar a URL.',
      );
    } finally {
      clearTimeout(timer);
    }

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) {
        throw new BadRequestException('Redirect sem Location.');
      }
      const next = new URL(loc, current);
      current = assertSafeHttpUrl(next.toString());
      continue;
    }
    break;
  }

  if (!res) {
    throw new BadRequestException('Falha ao baixar a URL.');
  }
  if (!res.ok) {
    throw new BadRequestException(
      `URL respondeu ${res.status} ${res.statusText || ''}`.trim(),
    );
  }

  const contentType = res.headers.get('content-type');
  const declared = Number(res.headers.get('content-length') || 0);
  if (declared > MAX_ATTACHMENT_BYTES) {
    throw new BadRequestException(
      `Conteúdo acima de ${MAX_ATTACHMENT_BYTES / (1024 * 1024)} MB.`,
    );
  }

  const buffer = await readBodyLimited(res, MAX_ATTACHMENT_BYTES);
  if (buffer.byteLength === 0) {
    throw new BadRequestException('URL sem conteúdo.');
  }

  const name = guessName(current, contentType);
  return {
    name,
    mimeType: guessMime(contentType, name),
    contentBase64: buffer.toString('base64'),
    size: buffer.byteLength,
    url: current.toString(),
  };
}

export const fetchUrlAttachmentTestables = {
  assertSafeHttpUrl,
  isBlockedHostname,
  guessName,
};
