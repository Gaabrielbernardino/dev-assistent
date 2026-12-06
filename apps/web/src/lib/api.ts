const API_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ??
  "http://127.0.0.1:3001";

export type Project = {
  id: string;
  name: string;
  slug: string;
  speakableAlias: string;
  createdAt: string;
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });

  if (!response.ok) {
    let message = `Erro ${response.status}`;
    try {
      const body = (await response.json()) as { message?: string | string[] };
      if (Array.isArray(body.message)) {
        message = body.message.join(", ");
      } else if (body.message) {
        message = body.message;
      }
    } catch {
      // keep default
    }
    throw new Error(message);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export function listProjects() {
  return request<Project[]>("/projects");
}

export function createProject(input: {
  name: string;
  speakableAlias: string;
  slug?: string;
}) {
  return request<Project>("/projects", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function deleteProject(id: string) {
  return request<void>(`/projects/${id}`, { method: "DELETE" });
}

export type Order = {
  id: string;
  utterance: string;
  source: "voice" | "text" | "device";
  projectSlug: string | null;
  intent: string | null;
  confidence: number;
  highImpact: boolean;
  status: "accepted_stub" | "needs_confirmation" | "error" | "rejected";
  confirmationPrompt: string | null;
  message: string | null;
  createdAt: string;
  updatedAt: string;
};

export function createOrder(input: {
  utterance: string;
  source?: "voice" | "text" | "device";
}) {
  return request<Order>("/orders", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function confirmOrder(id: string) {
  return request<Order>(`/orders/${id}/confirm`, { method: "POST" });
}

export function rejectOrder(id: string) {
  return request<Order>(`/orders/${id}/reject`, { method: "POST" });
}

export function listOrders() {
  return request<Order[]>("/orders");
}
