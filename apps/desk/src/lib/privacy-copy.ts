/** Texto compartilhado do painel e do diálogo de consentimento. */
export const TELEMETRY_COLLECTS = [
  "Eventos técnicos: falhas, retries, tempo até confirmação",
  "Tipo de solicitação (ex.: review/commit) sem o texto completo",
] as const;

export const TELEMETRY_NEVER = [
  "Código-fonte, secrets, caminhos locais ou mensagens de commit",
  "Conteúdo do texto da solicitação",
] as const;

export function telemetryStatusLabel(input: {
  consent: "unset" | "accepted" | "declined";
  enabled: boolean;
}): { short: string; detail: string; collecting: boolean } {
  if (input.enabled && input.consent === "accepted") {
    return {
      short: "Coleta ligada",
      detail: "Telemetria opcional ativa. Desligue no toggle abaixo a qualquer momento.",
      collecting: true,
    };
  }
  if (input.consent === "declined") {
    return {
      short: "Coleta desligada",
      detail: "Você recusou a telemetria. Nada opcional é enviado.",
      collecting: false,
    };
  }
  if (input.consent === "accepted" && !input.enabled) {
    return {
      short: "Coleta desligada",
      detail: "Consentimento existe, mas a coleta está desligada. Ligue o toggle para retomar.",
      collecting: false,
    };
  }
  return {
    short: "Aguardando sua escolha",
    detail: "Por padrão não coletamos dados opcionais até você aceitar.",
    collecting: false,
  };
}
