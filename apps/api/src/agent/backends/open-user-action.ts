import { spawn } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const AUTH_URL_HINT =
  /auth\.|oauth|authorize|login|accounts\.|signin|device.?auth/i;

/** URLs http(s) em texto (inclui escapes \u0026 do JSON). */
export function extractHttpUrls(text: string): string[] {
  if (!text) return [];
  const decoded = text
    .replace(/\\u0026/gi, '&')
    .replace(/\\u002f/gi, '/')
    .replace(/\\\//g, '/');
  const matches = decoded.match(/https?:\/\/[^\s\]\)"'<>`]+/gi) ?? [];
  const cleaned = matches.map((url) =>
    url
      .replace(/\\n$/g, '')
      .replace(/[.,;:!?)]+$/g, '')
      // JSON às vezes corta no meio; tira barra invertida residual
      .replace(/\\+$/g, ''),
  );
  return [...new Set(cleaned)];
}

/** Callback local (ex.: :1455/auth/callback) é do CLI — não abrir no browser. */
export function isOauthCallbackUrl(url: string): boolean {
  // Só callback de fato — não confundir com `code_challenge` nem token opaco.
  if (/\/auth\/callback\b/i.test(url)) return true;
  if (/[?&]code=[^&]+/i.test(url) && /\/callback\b/i.test(url)) return true;
  return false;
}

/** OAuth incompleto (sem query) gera missing_required_parameter no OpenAI. */
export function isCompleteAuthUrl(url: string): boolean {
  if (!/^https?:\/\//i.test(url)) return false;
  if (isOauthCallbackUrl(url)) return false;
  // Só abrir authorize https — nunca o servidor local de callback.
  if (/\/oauth\/authorize/i.test(url)) {
    // OpenAI / clássico: query OAuth completa.
    if (
      /[?&]response_type=/i.test(url) &&
      /[?&]client_id=/i.test(url) &&
      /[?&]redirect_uri=/i.test(url)
    ) {
      return true;
    }
    // Claude Code: `https://claude.ai/oauth/authorize?<token-opaco>`
    // (sem response_type/client_id — ainda assim é a URL de login).
    if (/claude\.ai\/oauth\/authorize\?/i.test(url)) {
      return url.includes('?') && url.length > 'https://claude.ai/oauth/authorize?'.length + 8;
    }
    return false;
  }
  if (!AUTH_URL_HINT.test(url)) return false;
  return url.startsWith('https://') && url.includes('?');
}

export function pickUserActionUrls(text: string): string[] {
  const urls = extractHttpUrls(text).filter(isCompleteAuthUrl);
  const authHttps = urls.filter(
    (url) => AUTH_URL_HINT.test(url) && url.startsWith('https://'),
  );
  return authHttps.slice(0, 1);
}

export function looksLikeInteractiveLogin(
  command: string | null | undefined,
): boolean {
  if (!command) return false;
  const lower = command.toLowerCase();
  return (
    /\blogin\b/.test(lower) ||
    /\bauth(enticate)?\b/.test(lower) ||
    /\boauth\b/.test(lower) ||
    /\bdevice-auth\b/.test(lower)
  );
}

/**
 * No Windows, `cmd /c start url` parte a URL no `&` → OAuth sem parâmetros.
 * `rundll32` recebe a URL como um único argv (sem reparse do cmd).
 */
export function openUrlInBrowser(url: string): boolean {
  try {
    if (process.platform === 'win32') {
      // explorer.exe + URL abre no browser padrão sem partir query no `&`.
      const explorer = spawn('explorer.exe', [url], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      });
      explorer.unref();
      // Reforço: Start-Process (janela do PowerShell pode aparecer 1 frame).
      const ps = spawn(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-WindowStyle',
          'Hidden',
          '-Command',
          `Start-Process -FilePath '${url.replace(/'/g, "''")}'`,
        ],
        {
          detached: true,
          stdio: 'ignore',
          windowsHide: true,
        },
      );
      ps.unref();
      return true;
    }
    if (process.platform === 'darwin') {
      const child = spawn('open', [url], { detached: true, stdio: 'ignore' });
      child.unref();
      return true;
    }
    const child = spawn('xdg-open', [url], {
      detached: true,
      stdio: 'ignore',
    });
    child.unref();
    return true;
  } catch {
    return false;
  }
}

export type UserActionOpener = {
  /** Abre URLs novas encontradas no texto; devolve as que abriu. */
  openFromText: (text: string) => string[];
  /** Lê logs de task do agy para achar URL de OAuth cedo. */
  pollAgyTaskLogs: (conversationId: string) => Promise<string[]>;
};

export function createUserActionOpener(): UserActionOpener {
  const opened = new Set<string>();

  function openFromText(text: string): string[] {
    const openedNow: string[] = [];
    for (const url of pickUserActionUrls(text)) {
      if (opened.has(url)) continue;
      // Uma URL de auth por fluxo — evita abrir localhost + authorize.
      if (opened.size > 0 && AUTH_URL_HINT.test([...opened][0]!)) {
        break;
      }
      if (openUrlInBrowser(url)) {
        opened.add(url);
        openedNow.push(url);
      }
    }
    return openedNow;
  }

  async function pollAgyTaskLogs(conversationId: string): Promise<string[]> {
    const id = conversationId.trim();
    if (!id) return [];
    const root = path.join(
      os.homedir(),
      '.gemini',
      'antigravity-cli',
      'brain',
      id,
      '.system_generated',
      'tasks',
    );
    try {
      const files = await readdir(root);
      const openedNow: string[] = [];
      for (const file of files) {
        if (!file.endsWith('.log')) continue;
        const body = await readFile(path.join(root, file), 'utf8');
        openedNow.push(...openFromText(body));
      }
      return openedNow;
    } catch {
      return [];
    }
  }

  return { openFromText, pollAgyTaskLogs };
}
