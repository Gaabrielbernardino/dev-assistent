import { access, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Capability } from './build.types.js';
import type { MethodologyStage, StageAllow } from './build-methodology.js';
import { sanitizeStages } from './methodology-store.js';

const ALL_ALLOWS: StageAllow[] = [
  'questions',
  'docs',
  'plan',
  'code',
  'recipes',
  'tests',
  'deploy',
];

const SECRET_RE =
  /\b(api[_-]?key|secret|password|token|private[_-]?key)\b\s*[:=]\s*['"]?[A-Za-z0-9_\-/+=]{12,}/i;

export type ParseResult = {
  id: string;
  label: string;
  stages: MethodologyStage[];
  warnings: string[];
  sourceExcerpt: string | null;
  structured: boolean;
};

function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
}

function parseAllows(raw: unknown): StageAllow[] {
  if (!Array.isArray(raw)) return ['questions', 'docs'];
  const out = raw
    .map((item) => String(item).trim().toLowerCase())
    .filter((item): item is StageAllow =>
      (ALL_ALLOWS as string[]).includes(item),
    );
  return out.length > 0 ? out : ['questions', 'docs'];
}

function parseCapability(raw: unknown): Capability | null {
  const value = String(raw ?? '').trim();
  const known: Capability[] = [
    'code',
    'review',
    'docs',
    'tests',
    'ui',
    'research',
    'git',
  ];
  return known.includes(value as Capability) ? (value as Capability) : null;
}

function stageFromUnknown(raw: unknown, index: number): MethodologyStage | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const label = String(item.label ?? item.name ?? item.title ?? '').trim();
  if (!label) return null;
  const id = String(item.id ?? (slugify(label) || `stage-${index + 1}`));
  return {
    id,
    label,
    description: String(item.description ?? '').trim(),
    allows: parseAllows(item.allows),
    exit: String(item.exit ?? item.exitCriteria ?? '').trim() || 'Critério a definir',
    requiresApprovalToLeave: Boolean(
      item.requiresApprovalToLeave ?? item.gate ?? false,
    ),
    extraGates: Array.isArray(item.extraGates)
      ? item.extraGates.map((g) => String(g))
      : [],
    defaultCapability: parseCapability(item.defaultCapability),
  };
}

/** Tenta JSON puro (methodology.json ou bloco). */
export function parseMethodologyJson(
  raw: string,
  fallbackId: string,
): ParseResult | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const root =
      parsed.methodology && typeof parsed.methodology === 'object'
        ? (parsed.methodology as Record<string, unknown>)
        : parsed;
    const stagesRaw = root.stages;
    if (!Array.isArray(stagesRaw) || stagesRaw.length === 0) return null;
    const stages = stagesRaw
      .map((item, i) => stageFromUnknown(item, i))
      .filter((item): item is MethodologyStage => Boolean(item));
    if (stages.length === 0) return null;
    const id = slugify(String(root.id ?? fallbackId)) || fallbackId;
    const label = String(root.label ?? root.name ?? id);
    return {
      id,
      label,
      stages: sanitizeStages(stages),
      warnings: [],
      sourceExcerpt: raw.slice(0, 400),
      structured: true,
    };
  } catch {
    return null;
  }
}

const META_HEADING_RE =
  /^(skill|overview|resumo|introducao|introduction|usage|uso|regras\s+inegociaveis|memoria(\s+do\s+projeto)?|fluxo|recursos|referencias?|como\s+a\s+ia|as\s+\d+\s+lentes|lentes\s+de\s+discernimento|progresso\s+do\s+projeto|builder\s+brief)\b/i;

const ETAPA_HEADING_RE =
  /^(?:etapa\s+)?(\d+)\s*[-–—.:>)]\s*(.+)$/i;

function stageShell(
  label: string,
  index: number,
  total: number,
): MethodologyStage {
  const progress = total <= 1 ? 0.5 : index / (total - 1);
  let allows: StageAllow[] = ['questions', 'docs'];
  if (progress >= 0.2) allows = [...allows, 'plan'];
  if (progress >= 0.45) allows = [...allows, 'code', 'recipes'];
  if (progress >= 0.65) allows = [...allows, 'tests'];
  if (progress >= 0.85) allows = [...allows, 'deploy'];
  return {
    id: slugify(label) || `stage-${index + 1}`,
    label,
    description: '',
    allows,
    exit: `Artefato da etapa “${label}” aprovado`,
    requiresApprovalToLeave: true,
    extraGates: [],
    defaultCapability: (progress < 0.4
      ? 'docs'
      : progress < 0.7
        ? 'code'
        : 'tests') as Capability,
  };
}

/** Preferência 1: headings “Etapa 0 - Concepção”. */
function extractEtapaHeadings(markdown: string): string[] {
  const found: Array<{ n: number; label: string }> = [];
  for (const line of markdown.split(/\r?\n/)) {
    const match = /^(#{1,4})\s+(.+?)\s*$/.exec(line.trim());
    if (!match) continue;
    const title = match[2].replace(/[#*_`]/g, '').trim();
    const etapa = ETAPA_HEADING_RE.exec(title);
    if (!etapa) continue;
    const n = Number(etapa[1]);
    let label = etapa[2].trim();
    // “Concepção (sempre primeiro)” → “Concepção”
    label = label.replace(/\s*\([^)]*\)\s*$/, '').trim() || label;
    if (!label || label.length > 60) continue;
    found.push({ n, label });
  }
  found.sort((a, b) => a.n - b.n);
  return [...new Map(found.map((item) => [item.n, item.label])).values()];
}

/** Preferência 2: checklist do Fluxo (`- [ ] 0 Concepção`). */
function extractChecklistStages(markdown: string): string[] {
  const labels: string[] = [];
  for (const line of markdown.split(/\r?\n/)) {
    const match =
      /^\s*[-*]\s*\[[ xX]\]\s*(?:\d+\s+)?(.+?)\s*$/.exec(line.trim()) ||
      /^\s*[-*]\s+(\d+)\s+([A-Za-zÀ-ÿ].+?)\s*$/.exec(line.trim());
    if (!match) continue;
    const label = (match[2] ?? match[1]).replace(/\s*\([^)]*\)\s*$/, '').trim();
    if (!label || label.length > 60) continue;
    if (META_HEADING_RE.test(label)) continue;
    if (/^(manter|corrigir|encerrar)\b/i.test(label)) continue;
    labels.push(label);
  }
  return [...new Set(labels)].slice(0, 12);
}

/**
 * Extrai etapas de markdown quando não há bloco estruturado.
 * Ordem: headings “Etapa N” → checklist do fluxo → headings filtrados.
 */
export function extractStagesFromMarkdown(
  markdown: string,
  fallbackId: string,
): ParseResult {
  let labels = extractEtapaHeadings(markdown);
  let source = 'headings Etapa N';
  if (labels.length < 2) {
    const fromCheck = extractChecklistStages(markdown);
    if (fromCheck.length >= 2) {
      labels = fromCheck;
      source = 'checklist do fluxo';
    }
  }
  if (labels.length < 2) {
    const headings: string[] = [];
    for (const line of markdown.split(/\r?\n/)) {
      const match = /^(#{1,3})\s+(.+?)\s*$/.exec(line.trim());
      if (!match) continue;
      const title = match[2].replace(/[#*_`]/g, '').trim();
      if (!title || title.length > 60) continue;
      if (META_HEADING_RE.test(title)) continue;
      headings.push(title);
    }
    labels = [...new Set(headings)].slice(0, 12);
    source = 'títulos do markdown';
  }

  const stages = labels.map((label, i) => stageShell(label, i, labels.length));

  const warnings = [
    `A skill não tinha bloco \`methodology\` estruturado: etapas foram extraídas (${source}). Revise antes de confirmar.`,
  ];
  if (stages.length === 0) {
    warnings.push('Nenhuma etapa encontrada no markdown.');
  }

  return {
    id: slugify(fallbackId) || 'imported-skill',
    label: fallbackId,
    stages: sanitizeStages(stages),
    warnings,
    sourceExcerpt: markdown.slice(0, 400),
    structured: false,
  };
}

function stripFrontmatter(markdown: string): { fm: string | null; body: string } {
  const text = markdown.replace(/^\uFEFF/, '');
  if (!text.startsWith('---')) return { fm: null, body: text };
  const end = text.indexOf('\n---', 3);
  if (end < 0) return { fm: null, body: text };
  return {
    fm: text.slice(3, end),
    body: text.slice(end + 4),
  };
}

/**
 * YAML mínimo: procura `methodology:` e um array `stages:` com objetos `- id:` / `label:`.
 * Não é um parser YAML completo — cobre o bloco documentado no brief.
 */
export function parseMethodologyFrontmatter(
  frontmatter: string,
  fallbackId: string,
): ParseResult | null {
  // Se o frontmatter for JSON:
  const asJson = parseMethodologyJson(frontmatter.trim(), fallbackId);
  if (asJson) return asJson;

  if (!/\bmethodology\s*:/i.test(frontmatter)) return null;

  const idMatch = frontmatter.match(/^\s*id\s*:\s*["']?([^\n"']+)/im);
  const labelMatch = frontmatter.match(/^\s*label\s*:\s*["']?([^\n"']+)/im);
  const stages: MethodologyStage[] = [];
  const stageBlocks = frontmatter.split(/^\s*-\s+id\s*:/im).slice(1);
  for (const [i, block] of stageBlocks.entries()) {
    const id = block.match(/^\s*["']?([^\n"']+)/)?.[1]?.trim();
    const label = block.match(/^\s*label\s*:\s*["']?([^\n"']+)/im)?.[1]?.trim();
    if (!id || !label) continue;
    const allowsLine = block.match(/^\s*allows\s*:\s*\[([^\]]*)\]/im)?.[1];
    const allows = allowsLine
      ? parseAllows(
          allowsLine.split(',').map((part) => part.replace(/['"]/g, '').trim()),
        )
      : (['questions', 'docs'] as StageAllow[]);
    const exit =
      block.match(/^\s*exit\s*:\s*["']?([^\n"']+)/im)?.[1]?.trim() ||
      'Critério a definir';
    const requiresApprovalToLeave = /^\s*requiresApprovalToLeave\s*:\s*true/im.test(
      block,
    );
    stages.push({
      id: id.trim(),
      label: label.trim(),
      description: '',
      allows,
      exit,
      requiresApprovalToLeave,
      extraGates: [],
      defaultCapability: null,
    });
  }
  if (stages.length === 0) return null;
  return {
    id: slugify(idMatch?.[1] ?? fallbackId) || fallbackId,
    label: (labelMatch?.[1] ?? fallbackId).trim(),
    stages: sanitizeStages(stages),
    warnings: [],
    sourceExcerpt: frontmatter.slice(0, 400),
    structured: true,
  };
}

export function scanSecrets(text: string): string[] {
  const warnings: string[] = [];
  if (SECRET_RE.test(text)) {
    warnings.push(
      'O conteúdo importado parece ter segredo (chave/token). Remova antes de confirmar; a mesa não grava o trecho suspeito no snapshot.',
    );
  }
  return warnings;
}

export async function parseSkillMarkdown(
  markdown: string,
  fallbackId: string,
): Promise<ParseResult> {
  const warnings = scanSecrets(markdown);
  const { fm, body } = stripFrontmatter(markdown);
  if (fm) {
    const fromFm = parseMethodologyFrontmatter(fm, fallbackId);
    if (fromFm) {
      return {
        ...fromFm,
        warnings: [...warnings, ...fromFm.warnings],
      };
    }
  }
  // Bloco ```json methodology
  const jsonBlock = markdown.match(/```json\s*([\s\S]*?)```/i);
  if (jsonBlock) {
    const fromJson = parseMethodologyJson(jsonBlock[1], fallbackId);
    if (fromJson) {
      return {
        ...fromJson,
        warnings: [...warnings, ...fromJson.warnings],
      };
    }
  }
  const extracted = extractStagesFromMarkdown(body || markdown, fallbackId);
  return {
    ...extracted,
    warnings: [...warnings, ...extracted.warnings],
  };
}

export type ResolvedSkillFile = {
  id: string;
  absPath: string;
  dir: string;
  scope: 'project' | 'user' | 'file';
};

/** Localiza SKILL.md por id em projeto + pastas do usuário. */
export async function resolveLocalSkill(
  skillId: string,
  projectPath?: string | null,
): Promise<ResolvedSkillFile | null> {
  const id = skillId.trim();
  if (!id) return null;
  const home = os.homedir();
  const roots: Array<{ abs: string; scope: 'project' | 'user' }> = [];
  if (projectPath) {
    for (const rel of ['.cursor/skills', '.agents/skills', 'skills']) {
      roots.push({ abs: path.join(projectPath, rel), scope: 'project' });
    }
  }
  roots.push(
    { abs: path.join(home, '.cursor', 'skills'), scope: 'user' },
    { abs: path.join(home, '.agents', 'skills'), scope: 'user' },
  );

  for (const root of roots) {
    const candidate = path.join(root.abs, id, 'SKILL.md');
    try {
      await access(candidate);
      return {
        id,
        absPath: candidate,
        dir: path.dirname(candidate),
        scope: root.scope,
      };
    } catch {
      // tenta match case-insensitive listando
    }
    try {
      const { readdir } = await import('node:fs/promises');
      const entries = await readdir(root.abs, { withFileTypes: true });
      const hit = entries.find(
        (entry) =>
          entry.isDirectory() && entry.name.toLowerCase() === id.toLowerCase(),
      );
      if (!hit) continue;
      const skillPath = path.join(root.abs, hit.name, 'SKILL.md');
      await access(skillPath);
      return {
        id: hit.name,
        absPath: skillPath,
        dir: path.dirname(skillPath),
        scope: root.scope,
      };
    } catch {
      continue;
    }
  }
  return null;
}

export async function loadSkillFromDir(
  dir: string,
  fallbackId: string,
): Promise<ParseResult> {
  const jsonPath = path.join(dir, 'methodology.json');
  try {
    const raw = await readFile(jsonPath, 'utf8');
    const parsed = parseMethodologyJson(raw, fallbackId);
    if (parsed) {
      return {
        ...parsed,
        warnings: [...parsed.warnings, ...scanSecrets(raw)],
      };
    }
  } catch {
    // sem methodology.json
  }
  const skillPath = path.join(dir, 'SKILL.md');
  const markdown = await readFile(skillPath, 'utf8');
  return parseSkillMarkdown(markdown, fallbackId);
}

/** Converte URL github.com/... em URL raw do SKILL.md. */
export function githubSkillRawUrl(ref: string): string | null {
  const trimmed = ref.trim();
  const repo =
    /^https?:\/\/github\.com\/([^/]+)\/([^/#?]+)(?:\/(?:tree|blob)\/([^/]+))?(?:\/(.*))?$/i.exec(
      trimmed,
    );
  if (!repo) return null;
  const owner = repo[1];
  const name = repo[2].replace(/\.git$/, '');
  const branch = repo[3] || 'main';
  const rest = (repo[4] || '').replace(/\/$/, '');
  const filePath = rest
    ? rest.toLowerCase().endsWith('skill.md')
      ? rest
      : `${rest}/SKILL.md`
    : 'SKILL.md';
  return `https://raw.githubusercontent.com/${owner}/${name}/${branch}/${filePath}`;
}
