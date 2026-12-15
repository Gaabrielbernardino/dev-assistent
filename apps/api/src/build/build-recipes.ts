import type { Capability } from './build.types.js';

export type RecipeStepTemplate = {
  title: string;
  /** `{project}` vira o slug do projeto. */
  instruction: string;
  effectSummary: string;
  capability: Capability;
  highImpact: boolean;
  milestoneLabel: string;
};

export type Recipe = {
  id: string;
  title: string;
  description: string;
  speakableAliases: string[];
  defaultSteps: RecipeStepTemplate[];
  /** Ids de etapa da metodologia; vazio = qualquer etapa. */
  allowedStages: string[];
  requiresConfirmation: boolean;
  origin: 'builtin' | 'methodology';
  methodologyId: string | null;
};

export type RecipeSummary = Omit<Recipe, 'defaultSteps'> & {
  steps: Pick<RecipeStepTemplate, 'title' | 'effectSummary' | 'capability' | 'highImpact'>[];
};

function builtin(
  recipe: Omit<Recipe, 'requiresConfirmation' | 'origin' | 'methodologyId' | 'allowedStages'> & {
    allowedStages?: string[];
  },
): Recipe {
  return {
    allowedStages: [],
    ...recipe,
    requiresConfirmation: true,
    origin: 'builtin',
    methodologyId: null,
  };
}

const VERIFY_STEP: RecipeStepTemplate = {
  title: 'Verificar localmente',
  instruction:
    'Verifique que o projeto builda e inicia sem erro (build, ou start com timeout curto). Não deixe servidor rodando. Informe o comando para abrir localmente.',
  effectSummary: 'Vou verificar se {project} builda e inicia localmente.',
  capability: 'tests',
  highImpact: false,
  milestoneLabel: 'roda local',
};

export const BUILTIN_RECIPES: Recipe[] = [
  builtin({
    id: 'scaffold-web',
    title: 'Estrutura de app web',
    description: 'Cria um app web mínimo que roda localmente, com scripts de desenvolvimento e README curto.',
    speakableAliases: ['scaffold', 'scaffold web', 'estrutura', 'estrutura web', 'app web', 'projeto web'],
    allowedStages: ['idea', 'mvp'],
    defaultSteps: [
      {
        title: 'Estrutura inicial',
        instruction:
          'Crie a estrutura mínima de um app web em {project} com uma stack simples e comum (Vite + React + TypeScript, salvo se o projeto já tiver outra), scripts de dev/build e um README curto. Sem funcionalidades ainda.',
        effectSummary: 'Vou criar a estrutura inicial de um app web em {project}.',
        capability: 'code',
        highImpact: false,
        milestoneLabel: 'projeto criado',
      },
      VERIFY_STEP,
    ],
  }),
  builtin({
    id: 'landing',
    title: 'Landing page',
    description: 'Página inicial simples com título, descrição, chamada para ação e layout responsivo.',
    speakableAliases: ['landing', 'landing page', 'pagina inicial', 'home', 'homepage'],
    defaultSteps: [
      {
        title: 'Página inicial',
        instruction:
          'Crie uma landing page em {project} seguindo a stack existente: título, descrição curta, chamada para ação e seções básicas, responsiva. Use textos provisórios claros onde faltar conteúdo.',
        effectSummary: 'Vou criar a landing page em {project}.',
        capability: 'ui',
        highImpact: false,
        milestoneLabel: 'landing ok',
      },
      VERIFY_STEP,
    ],
  }),
  builtin({
    id: 'auth',
    title: 'Login e autenticação',
    description: 'Login mínimo na stack do projeto: cadastro, entrada, saída e rota protegida.',
    speakableAliases: ['auth', 'autenticacao', 'login', 'cadastro', 'senha'],
    defaultSteps: [
      {
        title: 'Login e autenticação',
        instruction:
          'Implemente autenticação mínima em {project} seguindo a stack existente: cadastro, login, logout e uma rota protegida. Sem provedores externos. Não coloque segredos no código: use variáveis de ambiente com exemplo em .env.example.',
        effectSummary: 'Vou adicionar login e autenticação em {project}.',
        capability: 'code',
        highImpact: false,
        milestoneLabel: 'login ok',
      },
      {
        title: 'Testes do login',
        instruction: 'Adicione testes de fumaça para cadastro, login e rota protegida em {project} e rode só esses testes.',
        effectSummary: 'Vou adicionar e rodar testes do login em {project}.',
        capability: 'tests',
        highImpact: false,
        milestoneLabel: 'testes do login passam',
      },
    ],
  }),
  builtin({
    id: 'crud-api',
    title: 'CRUD com API e tela',
    description: 'Um recurso com criar, listar, editar e remover, na API e numa tela mínima.',
    speakableAliases: ['crud', 'crud api', 'cadastro basico', 'api'],
    defaultSteps: [
      {
        title: 'API do recurso',
        instruction:
          'Implemente em {project} uma API CRUD (criar, listar, editar, remover) para o recurso principal do projeto, seguindo a stack existente. Se não houver recurso óbvio, use “itens” com nome e descrição.',
        effectSummary: 'Vou criar a API de cadastro (CRUD) em {project}.',
        capability: 'code',
        highImpact: false,
        milestoneLabel: 'API ok',
      },
      {
        title: 'Tela do recurso',
        instruction: 'Crie em {project} uma tela mínima que lista, cria, edita e remove pelo CRUD do passo anterior.',
        effectSummary: 'Vou criar a tela de cadastro em {project}.',
        capability: 'ui',
        highImpact: false,
        milestoneLabel: 'tela ok',
      },
      {
        title: 'Testes do CRUD',
        instruction: 'Adicione testes de fumaça para o CRUD em {project} e rode só esses testes.',
        effectSummary: 'Vou adicionar e rodar testes do CRUD em {project}.',
        capability: 'tests',
        highImpact: false,
        milestoneLabel: 'testes do CRUD passam',
      },
    ],
  }),
  builtin({
    id: 'tests-smoke',
    title: 'Testes',
    description: 'Configura testes se faltar e cobre os fluxos principais com testes rápidos.',
    speakableAliases: ['testes', 'teste', 'smoke', 'testes de fumaca', 'smoke tests'],
    defaultSteps: [
      {
        title: 'Testes',
        instruction:
          'Em {project}, configure um runner de testes se ainda não houver (o mais comum para a stack) e adicione testes de fumaça para os fluxos principais. Rode só esses testes.',
        effectSummary: 'Vou adicionar e rodar testes em {project}.',
        capability: 'tests',
        highImpact: false,
        milestoneLabel: 'testes passam',
      },
    ],
  }),
];

function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s._-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[._-]+$/, '');
}

export function listRecipes(): Recipe[] {
  return BUILTIN_RECIPES;
}

export function summarizeRecipe(recipe: Recipe): RecipeSummary {
  const { defaultSteps, ...rest } = recipe;
  return {
    ...rest,
    steps: defaultSteps.map(({ title, effectSummary, capability, highImpact }) => ({
      title,
      effectSummary,
      capability,
      highImpact,
    })),
  };
}

/** Acha por id ou alias falado (“receita auth”, “login”). */
export function findRecipe(query: string): Recipe | null {
  const q = normalize(query).replace(/^(a\s+)?receita\s+(de\s+|do\s+|da\s+)?/, '');
  if (!q) return null;
  return (
    BUILTIN_RECIPES.find((r) => r.id === q) ??
    BUILTIN_RECIPES.find((r) => r.speakableAliases.some((alias) => normalize(alias) === q)) ??
    null
  );
}

function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return row[b.length];
}

/** Até 3 receitas mais parecidas com o que foi dito. */
export function suggestRecipes(query: string, limit = 3): Recipe[] {
  const q = normalize(query);
  const scored = BUILTIN_RECIPES.map((recipe) => {
    const names = [recipe.id, ...recipe.speakableAliases].map(normalize);
    const best = Math.min(
      ...names.map((name) =>
        name.includes(q) || (q.length >= 3 && q.includes(name)) ? 0 : editDistance(q, name) / Math.max(q.length, name.length),
      ),
    );
    return { recipe, best };
  });
  return scored
    .sort((a, b) => a.best - b.best)
    .slice(0, limit)
    .map((item) => item.recipe);
}

export type RecipeUtterance = { query: string; projectSlug: string | null };

const RECIPE_RE =
  /^(?:(?:aplica|aplique|aplicar|usa|use|usar|roda|rode|rodar|faz|faca|fazer)\s+)?(?:a\s+)?receita\s+(?:de\s+|do\s+|da\s+)?(.+?)(?:\s+(?:no|na|em)\s+(?:projeto\s+)?([a-z0-9][a-z0-9._-]*))?$/;

/** “Aplica a receita auth no projeto loja” → { query: 'auth', projectSlug: 'loja' }. */
export function parseRecipeUtterance(utterance: string): RecipeUtterance | null {
  const text = normalize(utterance);
  const match = RECIPE_RE.exec(text);
  if (!match) return null;
  const query = match[1].trim();
  if (!query) return null;
  return { query, projectSlug: match[2] ?? null };
}
