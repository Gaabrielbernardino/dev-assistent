export type ProjectRef = {
  slug: string;
  name: string;
  speakableAlias: string;
};

export type InterpretRequest = {
  utterance: string;
  projects: ProjectRef[];
  source?: 'voice' | 'text' | 'device';
  activeProjectSlug?: string | null;
};

export type InterpretResponse = {
  projectSlug: string | null;
  intent: string;
  interpretedAction: string;
  confidence: number;
  risk: 'low' | 'medium' | 'high';
  reason?: string | null;
  alternatives?: string[];
  highImpact: boolean;
  status: 'accepted_stub' | 'needs_confirmation' | 'error';
  confirmationPrompt?: string | null;
  message?: string | null;
  source: 'voice' | 'text' | 'device';
  interpretationErrorCode?: string | null;
};

const ORCHESTRATOR_URL = (
  process.env.ORCHESTRATOR_URL ?? 'http://127.0.0.1:8000'
).replace(/\/$/, '');

export async function interpretUtterance(
  body: InterpretRequest,
): Promise<InterpretResponse> {
  const response = await fetch(`${ORCHESTRATOR_URL}/interpret`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    throw new Error(`Orchestrator error ${response.status}`);
  }

  return (await response.json()) as InterpretResponse;
}
