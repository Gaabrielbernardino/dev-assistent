export type OrderErrorClass =
  | 'transient'
  | 'permission'
  | 'ambiguity'
  | 'fatal';

export type ClassifiedOrderError = {
  errorClass: OrderErrorClass;
  errorNextStep: string;
};

/** Classifica falha em causa + próximo passo acionável para a mesa. */
export function classifyOrderFailure(input: {
  kind?:
    | 'empty'
    | 'orphan'
    | 'no_project'
    | 'cli_unready'
    | 'prepare'
    | 'agent'
    | 'stalled'
    | 'quota'
    | 'permission'
    | 'ambiguity'
    | 'generic';
  message?: string | null;
  summary?: string | null;
}): ClassifiedOrderError {
  const kind = input.kind ?? inferKind(input.message, input.summary);
  switch (kind) {
    case 'empty':
      return {
        errorClass: 'fatal',
        errorNextStep: 'Envie uma solicitação com texto ou anexo e tente de novo.',
      };
    case 'orphan':
      return {
        errorClass: 'transient',
        errorNextStep:
          'A API reiniciou no meio da execução. Use “Tentar de novo” nesta solicitação.',
      };
    case 'no_project':
      return {
        errorClass: 'permission',
        errorNextStep:
          'Selecione ou cadastre um projeto (com caminho local) e confirme de novo.',
      };
    case 'cli_unready':
      return {
        errorClass: 'permission',
        errorNextStep:
          'Instale/configure o agente indicado no resumo e use “Tentar de novo”.',
      };
    case 'prepare':
      return {
        errorClass: 'transient',
        errorNextStep:
          'Falha ao preparar o ambiente. Aguarde alguns segundos e tente de novo.',
      };
    case 'stalled':
      return {
        errorClass: 'transient',
        errorNextStep:
          'O agente parou de responder. Tente de novo ou mude o modelo/provedor.',
      };
    case 'quota':
      return {
        errorClass: 'transient',
        errorNextStep:
          'Limite/cota do agente. A mesa tenta outro executor automaticamente; se não houver, espere o reset ou mude o agente no chip.',
      };
    case 'permission':
      return {
        errorClass: 'permission',
        errorNextStep:
          'Verifique permissões, login do CLI e caminho do projeto; depois tente de novo.',
      };
    case 'ambiguity':
      return {
        errorClass: 'ambiguity',
        errorNextStep:
          'Abra a confirmação, escolha a alternativa correta ou reformule a solicitação.',
      };
    case 'agent':
      return {
        errorClass: 'fatal',
        errorNextStep:
          'Revise o resumo do agente. Se for falha temporária, use “Tentar de novo”.',
      };
    default:
      return {
        errorClass: 'fatal',
        errorNextStep:
          'Revise a mensagem de erro. Se persistir, tente de novo ou reformule a solicitação.',
      };
  }
}

function inferKind(
  message?: string | null,
  summary?: string | null,
): NonNullable<Parameters<typeof classifyOrderFailure>[0]['kind']> {
  const text = `${message ?? ''} ${summary ?? ''}`.toLowerCase();
  if (/reinici|órfão|orphaned|interrompid.*restart/.test(text)) return 'orphan';
  // Cota/rate-limit antes de auth genérico (mensagens misturam “login” às vezes).
  if (
    /\b5[-\s]?hour\s+limit\b/.test(text) ||
    /\bhit your\b[\s\S]{0,40}\blimit\b/.test(text) ||
    /\brate[_-\s]?limit/.test(text) ||
    /\bthird[-\s]?party\s+quota\b/.test(text) ||
    /\bquota\b/.test(text) ||
    /\bcota\b[\s\S]{0,40}\b(esgot|ating|exced|reached)/.test(text) ||
    /\blimite\b[\s\S]{0,40}\b(esgot|ating|exced)/.test(text) ||
    /\bplease switch to\b[\s\S]{0,40}\bgemini\b/.test(text) ||
    /\b429\b/.test(text) ||
    /\btoo many requests\b/.test(text)
  ) {
    return 'quota';
  }
  if (/não está pronto|install|como instalar|cli/.test(text)) return 'cli_unready';
  if (/sem projeto|caminho local|localpath/.test(text)) return 'no_project';
  if (/sem resposta|stalled|timeout|tempo esgotado/.test(text)) return 'stalled';
  if (/preparar|prepare/.test(text)) return 'prepare';
  if (/permiss|auth|login|unauthorized|forbidden/.test(text)) return 'permission';
  if (/ambíg|confirmação|não entendi/.test(text)) return 'ambiguity';
  if (/vazio|sem conteúdo/.test(text)) return 'empty';
  return 'generic';
}

export function errorClassLabel(errorClass: OrderErrorClass): string {
  switch (errorClass) {
    case 'transient':
      return 'Temporário';
    case 'permission':
      return 'Permissão / setup';
    case 'ambiguity':
      return 'Ambiguidade';
    case 'fatal':
      return 'Falha';
    default:
      return errorClass;
  }
}
