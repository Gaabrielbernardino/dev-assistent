export type OrderStatus =
  | 'accepted_stub'
  | 'needs_confirmation'
  | 'error'
  | 'rejected';

export type OrderSource = 'voice' | 'text' | 'device';

export type Order = {
  id: string;
  utterance: string;
  source: OrderSource;
  projectSlug: string | null;
  intent: string | null;
  confidence: number;
  highImpact: boolean;
  status: OrderStatus;
  confirmationPrompt: string | null;
  message: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CreateOrderDto = {
  utterance: string;
  source?: OrderSource;
};

export type ConfirmOrderDto = {
  confirmed?: boolean;
};
