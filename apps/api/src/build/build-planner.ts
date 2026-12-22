import type { Methodology, MethodologyStage } from './build-methodology.js';
import type { Recipe } from './build-recipes.js';
import type { BuildMilestone, BuildStep, Capability } from './build.types.js';

export type PlannerInput = {
  utterance: string;
  projectSlug: string;
  /** Pasta sem arquivos de projeto (só `.git` ou nada). */
  repoEmpty: boolean;
};

export type MethodologyPlannerInput = {
  utterance: string;
  projectSlug: string;
  methodology: Methodology;
};

export type PlannedStep = Omit<BuildStep, 'id' | 'status' | 'orderIds' | 'milestoneIds'> & {
  milestoneLabel: string;
};

export type PlannerOutput = {
  title: string;
  planSummary: string;
  steps: PlannedStep[];
  milestones: Pick<BuildMilestone, 'label'>[];
};

export const HEURISTIC_PLANNER_ID = 'heuristic-v1';

const NO_GIT_WRITE_LIMIT = 'Não vou fazer commit, push nem merge.';

const AUTH_RE =
  /\b(login|logar|autentica\w*|auth|senha|sign\s*in|signin|cadastro\s+de\s+usuarios?|contas?\s+de\s+usuarios?)\b/;
const LANDING_RE =
  /\b(landing|pagina\s+inicial|homepage|home\s+page|site\s+institucional)\b/;
const GOAL_PREAMBLE_RE =
  /^(eu\s+)?(quero|queria|preciso|gostaria\s+de|vamos|bora)\s+(de\s+)?((construir|criar|fazer|montar|desenvolver|ter)\s+)?/;
const LEADING_ARTICLE_RE = /^(um|uma|o|a|os|as)\s+/;

function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

const PRODUCT_NOUN =
  '(app|aplicativo|aplicacao|site|sistema|landing|plataforma|saas|mvp|painel|dashboard|jogo|loja|blog|portfolio)';
const BUILD_GOAL_RES = [
  new RegExp(
    `\\b(quero|queria|preciso|gostaria\\s+de|vamos|bora)\\s+(de\\s+)?(construir|criar|fazer|montar|desenvolver)\\s+(um|uma|o|a|meu|minha)\\s+(novo\\s+|nova\\s+)?${PRODUCT_NOUN}\\b`,
  ),
  new RegExp(`\\b(quero|queria|preciso)\\s+(de\\s+)?(um|uma)\\s+(novo\\s+|nova\\s+)?${PRODUCT_NOUN}\\b`),
  new RegExp(
    `^(construa|construir|cria|crie|criar|monta|monte|montar|desenvolve|desenvolva)\\s+(um|uma)\\s+(novo\\s+|nova\\s+)?${PRODUCT_NOUN}\\b`,
  ),
  /\bdo\s+zero\b/,
  /^modo\s+construir\b/,
];
/** Frases com ação de alto impacto ficam no Ask, onde os gates já tratam. */
const HIGH_IMPACT_HINT_RE =
  /\b(commit|push|merge|deploy|publica\w*|apaga\w*|delet\w*|remove\w*|rebase|reset)\b/;

/** Frase clara de “quero construir X”. Não executa nada: só decide se vira objetivo. */
export function looksLikeBuildGoal(utterance: string): boolean {
  const text = normalize(utterance).replace(/\s+/g, ' ').trim();
  if (!text || HIGH_IMPACT_HINT_RE.test(text)) return false;
  return BUILD_GOAL_RES.some((re) => re.test(text));
}

/** “Quero um app de tarefas com login” → “App de tarefas com login”. */
export function goalTitle(utterance: string): string {
  const original = utterance.replace(/\s+/g, ' ').trim().replace(/[.!?]+$/, '');
  const normalized = normalize(original);
  let cut = 0;
  const preamble = GOAL_PREAMBLE_RE.exec(normalized);
  if (preamble) cut = preamble[0].length;
  const article = LEADING_ARTICLE_RE.exec(normalized.slice(cut));
  if (article) cut += article[0].length;
  const rest = original.slice(cut).trim() || original;
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

function step(
  title: string,
  instruction: string,
  effect: string,
  capability: Capability,
  milestoneLabel: string,
): PlannedStep {
  return {
    index: 0,
    title,
    instruction,
    effectSummary: effect,
    limitsSummary: NO_GIT_WRITE_LIMIT,
    capability,
    highImpact: false,
    milestoneLabel,
  };
}

function capabilityFromStage(stage: MethodologyStage): Capability {
  if (stage.defaultCapability) return stage.defaultCapability;
  if (stage.allows.includes('code')) return 'code';
  if (stage.allows.includes('tests')) return 'tests';
  if (stage.allows.includes('docs') || stage.allows.includes('plan')) return 'docs';
  if (stage.allows.includes('questions')) return 'research';
  return 'docs';
}

/**
 * Plano a partir das etapas da metodologia ativa (skill/custom).
 * Auto continua no `planHeuristic` (passos de implementação).
 */
export function planFromMethodology(input: MethodologyPlannerInput): PlannerOutput {
  const title = goalTitle(input.utterance);
  const goal = `“${title}”`;
  const project = input.projectSlug;
  const methodology = input.methodology;
  const stages = methodology.stages.slice(0, 12);

  const askProtocol =
    ' Se precisar de respostas do usuário (perguntas, definições ou aprovação do portão), ' +
    'NÃO invente — encerre com o bloco :::mesa-ask seguido de JSON ' +
    '{"kind":"questions"|"definitions"|"gate","title":"...","summary":"...","checklist":["..."],' +
    '"items":[{"id":"q1","prompt":"...","options":[{"id":"a","label":"...","recommended":true}],"allowCustom":true}]} ' +
    'e feche com :::. Inclua opções com recommended quando houver recomendação clara. ' +
    'Sem esse bloco a mesa assume que a etapa terminou.';

  const steps: PlannedStep[] = stages.map((stage) => {
    const highImpact = stage.allows.includes('deploy');
    return {
      index: 0,
      title: stage.label,
      // Não citar “commit/push” na instruction: isso classificaria o passo como alto impacto.
      instruction:
        `Etapa “${stage.label}” da metodologia ${methodology.label} para ${goal} em ${project}. ` +
        `${stage.description} Critério de saída: ${stage.exit}.` +
        (stage.extraGates.length
          ? ` Gates extras: ${stage.extraGates.join('; ')}.`
          : '') +
        (highImpact
          ? ' Esta etapa pode incluir publicação — só com confirmação explícita.'
          : ' Foque só nesta etapa; sem alterar o remoto.') +
        askProtocol,
      effectSummary: `Vou conduzir a etapa “${stage.label}” (${methodology.label}) para ${goal}.`,
      limitsSummary: highImpact
        ? 'Deploy e publicação pedem confirmação.'
        : NO_GIT_WRITE_LIMIT,
      capability: capabilityFromStage(stage),
      highImpact,
      // Preferir o nome da etapa; `exit` costuma ser “Concluir …” e polui a UI.
      milestoneLabel: stage.label || stage.exit,
    };
  });

  steps.forEach((item, i) => {
    item.index = i + 1;
  });

  const list = steps.map((item) => `(${item.index}) ${item.title}`).join(', ');
  return {
    title,
    planSummary: `Plano pela metodologia ${methodology.label} em ${project}: ${list}. Nada roda até você confirmar.`,
    steps,
    milestones: steps.map((item) => ({ label: item.milestoneLabel })),
  };
}

/** Plano a partir dos passos fixos de uma receita. */
export function planFromRecipe(recipe: Recipe, projectSlug: string): PlannerOutput {
  const fill = (text: string) => text.replaceAll('{project}', projectSlug);
  const steps: PlannedStep[] = recipe.defaultSteps.map((template, i) => ({
    index: i + 1,
    title: template.title,
    instruction: fill(template.instruction),
    effectSummary: fill(template.effectSummary),
    limitsSummary: template.highImpact ? null : NO_GIT_WRITE_LIMIT,
    capability: template.capability,
    highImpact: template.highImpact,
    milestoneLabel: template.milestoneLabel,
  }));
  const list = steps.map((item) => `(${item.index}) ${item.title}`).join(', ');
  const pushNote = steps.some((item) => item.highImpact)
    ? 'Passos de alto impacto pedem confirmação separada.'
    : 'Não vou fazer commit nem push.';
  return {
    title: recipe.title,
    planSummary: `Receita ${recipe.title} em ${projectSlug}: ${list}. ${pushNote}`,
    steps,
    milestones: steps.map((item) => ({ label: item.milestoneLabel })),
  };
}

/**
 * Planner determinístico: detecta partes comuns do objetivo (estrutura, landing,
 * login) e sempre fecha com núcleo, testes e verificação local. Sem LLM.
 */
export function planHeuristic(input: PlannerInput): PlannerOutput {
  const title = goalTitle(input.utterance);
  const text = normalize(input.utterance);
  const project = input.projectSlug;
  const goal = `“${title}”`;
  const wantsAuth = AUTH_RE.test(text);
  const wantsLanding = LANDING_RE.test(text);

  const steps: PlannedStep[] = [];
  if (input.repoEmpty) {
    steps.push(
      step(
        'Estrutura inicial',
        `Crie a estrutura inicial mínima para ${goal}: use uma stack web simples e comum (salvo se o objetivo indicar outra), scripts de desenvolvimento e um README curto. Ainda não implemente funcionalidades.`,
        `Vou criar a estrutura inicial do projeto em ${project}.`,
        'code',
        'projeto criado',
      ),
    );
  }
  if (wantsLanding) {
    steps.push(
      step(
        'Página inicial',
        `Crie a página inicial (landing) de ${goal}, com título, descrição curta e chamada para ação.`,
        `Vou criar a página inicial em ${project}.`,
        'ui',
        'página inicial ok',
      ),
    );
  }
  if (wantsAuth) {
    steps.push(
      step(
        'Login e autenticação',
        `Implemente login e autenticação mínimos para ${goal}, seguindo a stack já usada no projeto. Sem provedores externos salvo se o objetivo pedir.`,
        `Vou adicionar login e autenticação em ${project}.`,
        'code',
        'login ok',
      ),
    );
  }
  const otherParts = [wantsLanding && 'página inicial', wantsAuth && 'login']
    .filter(Boolean)
    .join(' e ');
  steps.push(
    step(
      'Funcionalidade principal',
      `Implemente a funcionalidade principal de ${goal}${otherParts ? ` (${otherParts} já ficam em outros passos)` : ''}.`,
      `Vou implementar a funcionalidade principal de ${goal} em ${project}.`,
      'code',
      'funcionalidade principal ok',
    ),
    step(
      'Testes básicos',
      `Adicione testes de fumaça para o que foi construído em ${goal} e rode só esses testes.`,
      `Vou adicionar e rodar testes básicos em ${project}.`,
      'tests',
      'testes passam',
    ),
    step(
      'Verificar localmente',
      'Verifique que o projeto builda e inicia sem erro (build, ou start com timeout curto). Não deixe servidor rodando. Informe o comando para abrir localmente.',
      `Vou verificar se ${project} builda e inicia localmente.`,
      'tests',
      'roda local',
    ),
  );

  steps.forEach((item, i) => {
    item.index = i + 1;
  });

  const list = steps.map((item) => `(${item.index}) ${item.title}`).join(', ');
  return {
    title,
    planSummary: `Plano para ${goal} em ${project}: ${list}. Não vou fazer commit nem push.`,
    steps,
    milestones: steps.map((item) => ({ label: item.milestoneLabel })),
  };
}
