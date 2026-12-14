import { readFile } from 'node:fs/promises';
import {
  listProjectTooling,
  type ProjectMcpInfo,
  type ProjectSkillInfo,
} from './project-tooling.js';

/** Orçamento por skill carregada por completo. */
export const ON_DEMAND_SKILL_BODY_MAX = 6000;
/** Orçamento total do bloco de skills no prompt. */
export const ON_DEMAND_SKILLS_TOTAL_MAX = 12_000;

export type ToolingIntent = {
  wantsSkills: boolean;
  wantsMcps: boolean;
  matchedSkills: ProjectSkillInfo[];
  matchedMcps: ProjectMcpInfo[];
};

export type OnDemandToolingBlocks = {
  skillsBlock: string | null;
  mcpsBlock: string | null;
};

/**
 * Detecta se a solicitação / contexto pede skills ou MCPs.
 * Só com solicitação explícita (palavra-chave ou nome) — nunca no caminho feliz.
 */
export function detectToolingIntent(
  utterance: string,
  sessionContext: string | null | undefined,
  skills: ProjectSkillInfo[],
  mcps: ProjectMcpInfo[],
): ToolingIntent {
  const haystack = [utterance, sessionContext ?? '']
    .filter(Boolean)
    .join('\n');
  const lower = haystack.toLowerCase();

  const matchedSkills = skills.filter((skill) => {
    const id = skill.id.toLowerCase();
    const name = skill.name.toLowerCase();
    return (
      (id.length >= 3 && lower.includes(id)) ||
      (name.length >= 3 && lower.includes(name))
    );
  });

  const matchedMcps = mcps.filter((mcp) => {
    const id = mcp.id.toLowerCase();
    return id.length >= 3 && lower.includes(id);
  });

  const wantsSkills =
    matchedSkills.length > 0 ||
    /\b(skills?|usar?\s+a?\s*skill|usa\s+a?\s*skill|use\s+(the\s+)?skill|seguir\s+a\s+skill|importar\s+skill)\b/i.test(
      haystack,
    );

  const wantsMcps =
    matchedMcps.length > 0 ||
    /\b(mcps?|servidor(?:es)?\s+mcp|use\s+(the\s+)?mcp|usar?\s+o?\s*mcp|ferramenta\s+mcp)\b/i.test(
      haystack,
    );

  return { wantsSkills, wantsMcps, matchedSkills, matchedMcps };
}

function formatMcpCatalog(items: ProjectMcpInfo[]): string {
  if (items.length === 0) return '(nenhum MCP configurado neste projeto/usuário)';
  return items
    .map((mcp) => {
      const detail = mcp.detail ? ` — ${mcp.detail}` : '';
      return `- ${mcp.id} (${mcp.transport}, ${mcp.scope})${detail} [${mcp.source}]`;
    })
    .join('\n');
}

function formatSkillIndex(items: ProjectSkillInfo[]): string {
  if (items.length === 0) {
    return '(nenhuma skill encontrada no projeto/usuário)';
  }
  return items
    .map((skill) => {
      const desc = skill.description ? ` — ${skill.description}` : '';
      return `- ${skill.id} (${skill.scope})${desc} [${skill.path}]`;
    })
    .join('\n');
}

async function loadSkillBodies(
  skills: ProjectSkillInfo[],
): Promise<string> {
  const parts: string[] = [];
  let used = 0;
  for (const skill of skills.slice(0, 3)) {
    if (used >= ON_DEMAND_SKILLS_TOTAL_MAX) break;
    let raw = '';
    try {
      raw = await readFile(skill.absPath, 'utf8');
    } catch {
      parts.push(`### skill:${skill.id}\n(não foi possível ler ${skill.path})`);
      continue;
    }
    const body =
      raw.trim().length <= ON_DEMAND_SKILL_BODY_MAX
        ? raw.trim()
        : `${raw.trim().slice(0, ON_DEMAND_SKILL_BODY_MAX - 1).trimEnd()}…`;
    const chunk = `### skill:${skill.id}\n${body}`;
    if (used + chunk.length > ON_DEMAND_SKILLS_TOTAL_MAX && parts.length > 0) {
      break;
    }
    parts.push(chunk);
    used += chunk.length;
  }
  return parts.join('\n\n');
}

/**
 * Resolve blocos de Skills/MCP para o prompt.
 * Retorna null em cada bloco quando o contexto não pediu.
 */
export async function resolveOnDemandTooling(
  localPath: string,
  utterance: string,
  sessionContext?: string | null,
): Promise<OnDemandToolingBlocks> {
  const cwd = localPath?.trim();
  if (!cwd) {
    return { skillsBlock: null, mcpsBlock: null };
  }

  const tooling = await listProjectTooling(cwd);
  const intent = detectToolingIntent(
    utterance,
    sessionContext,
    tooling.skills,
    tooling.mcps,
  );

  let skillsBlock: string | null = null;
  if (intent.wantsSkills) {
    if (intent.matchedSkills.length > 0) {
      const bodies = await loadSkillBodies(intent.matchedSkills);
      skillsBlock = [
        'Skills pedidas pelo contexto (conteúdo completo das correspondentes):',
        bodies || formatSkillIndex(intent.matchedSkills),
      ].join('\n');
    } else {
      skillsBlock = [
        'A solicitação menciona skills, mas sem nome específico. Índice disponível (não carregue todas — peça o id):',
        formatSkillIndex(tooling.skills),
      ].join('\n');
    }
  }

  let mcpsBlock: string | null = null;
  if (intent.wantsMcps) {
    const list =
      intent.matchedMcps.length > 0 ? intent.matchedMcps : tooling.mcps;
    mcpsBlock = [
      intent.matchedMcps.length > 0
        ? 'MCPs pedidos pelo contexto (catálogo sem secrets):'
        : 'A solicitação menciona MCP. Catálogo disponível (sem secrets; use só se necessário):',
      formatMcpCatalog(list),
    ].join('\n');
  }

  return { skillsBlock, mcpsBlock };
}
