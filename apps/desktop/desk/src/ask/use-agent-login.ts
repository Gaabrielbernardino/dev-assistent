import { useRef, useState, type Dispatch, type SetStateAction } from "react";
import {
  cancelAgentBackendLogin,
  getAgentBackendLogin,
  listAgentBackends,
  startAgentBackendLogin,
  submitAgentBackendLoginCode,
  type AgentBackendId,
  type AgentBackendStatus,
} from "@/lib/api";

type LoginAuthPrompt = { id: AgentBackendId; label: string };

type Deps = {
  setAgentBackends: Dispatch<SetStateAction<AgentBackendStatus[]>>;
  refreshAgentBackends: (opts?: { fresh?: boolean }) => Promise<void>;
  /** Seleciona o executor antes de iniciar o login. */
  selectProvider: (id: AgentBackendId) => Promise<void>;
};

/** Login OAuth/CLI dos executores + diálogo de código de autenticação. */
export function useAgentLogin({
  setAgentBackends,
  refreshAgentBackends,
  selectProvider,
}: Deps) {
  const loginCancelledByUserRef = useRef(false);
  const [loginAuthPrompt, setLoginAuthPrompt] =
    useState<LoginAuthPrompt | null>(null);
  const [authCode, setAuthCode] = useState("");
  const [authCodeBusy, setAuthCodeBusy] = useState(false);
  const [authCodeError, setAuthCodeError] = useState<string | null>(null);

  async function onAgentLogin(
    backend: AgentBackendStatus,
    opts?: { popup?: Window | null },
  ) {
    const action = backend.loginAction;
    if (!action || action.kind !== "cli-login") return;
    const popup = opts?.popup ?? null;

    let openedInUi = false;
    const openCapturedUrl = (url: string | null) => {
      if (!url || openedInUi) return;
      openedInUi = true;
      try {
        if (popup && !popup.closed) {
          popup.location.href = url;
          return;
        }
      } catch {
        // ignore
      }
      window.open(url, "_blank", "noopener,noreferrer");
    };

    await selectProvider(backend.id);
    loginCancelledByUserRef.current = false;
    setLoginAuthPrompt(null);
    setAuthCode("");
    setAuthCodeError(null);
    const started = await startAgentBackendLogin(backend.id);
    if (started.login.phase === "failed") {
      try {
        popup?.close();
      } catch {
        // ignore
      }
      throw new Error(started.login.detail || "Falha ao iniciar login");
    }
    openCapturedUrl(started.login.openedUrl);
    if (
      started.login.needsAuthCode ||
      started.login.phase === "awaiting_code" ||
      backend.id === "claude-code"
    ) {
      setLoginAuthPrompt({ id: backend.id, label: started.login.label });
    }

    // Antigravity: login é numa janela do `agy` (sem URL pra mesa).
    if (backend.id === "antigravity") {
      const deadline = Date.now() + 15 * 60_000;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 2500));
        const fresh = await listAgentBackends({ fresh: true });
        setAgentBackends(fresh.backends);
        if (fresh.backends.find((item) => item.id === backend.id)?.ready) {
          try {
            popup?.close();
          } catch {
            // ignore
          }
          setLoginAuthPrompt(null);
          return;
        }
      }
      throw new Error(
        "Login Antigravity ainda não confirmado — conclua no agy e clique Atualizar.",
      );
    }

    // Claude / Codex / Cursor: acompanha OAuth até o CLI terminar.
    const deadline = Date.now() + 15 * 60_000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 1500));
      const { login } = await getAgentBackendLogin(backend.id);
      openCapturedUrl(login.openedUrl);
      if (
        login.needsAuthCode ||
        login.phase === "awaiting_code"
      ) {
        setLoginAuthPrompt({ id: backend.id, label: login.label });
      }
      if (login.phase === "succeeded") {
        setLoginAuthPrompt(null);
        setAuthCode("");
        await refreshAgentBackends({ fresh: true });
        try {
          popup?.close();
        } catch {
          // ignore
        }
        return;
      }
      if (login.phase === "failed" || login.phase === "cancelled") {
        setLoginAuthPrompt(null);
        if (
          login.phase === "cancelled" &&
          loginCancelledByUserRef.current
        ) {
          return;
        }
        throw new Error(login.detail || "Login não concluído");
      }
      const fresh = await listAgentBackends({ fresh: true });
      setAgentBackends(fresh.backends);
      if (fresh.backends.find((item) => item.id === backend.id)?.ready) {
        setLoginAuthPrompt(null);
        setAuthCode("");
        try {
          popup?.close();
        } catch {
          // ignore
        }
        return;
      }
    }
    setLoginAuthPrompt(null);
    throw new Error("Login expirou — tente de novo.");
  }

  async function onSubmitLoginAuthCode() {
    if (!loginAuthPrompt) return;
    const code = authCode.trim();
    if (!code) {
      setAuthCodeError("Cole o código da página de autenticação.");
      return;
    }
    setAuthCodeBusy(true);
    setAuthCodeError(null);
    try {
      await submitAgentBackendLoginCode(loginAuthPrompt.id, code);
      setAuthCode("");
      // Mantém o diálogo aberto até o poll confirmar sucesso;
      // só esconde o erro/busy.
    } catch (err) {
      setAuthCodeError(
        err instanceof Error ? err.message : "Falha ao enviar código",
      );
    } finally {
      setAuthCodeBusy(false);
    }
  }

  async function onCancelLoginAuthCode() {
    if (!loginAuthPrompt) return;
    const id = loginAuthPrompt.id;
    loginCancelledByUserRef.current = true;
    setLoginAuthPrompt(null);
    setAuthCode("");
    setAuthCodeError(null);
    try {
      await cancelAgentBackendLogin(id);
    } catch {
      // ignore
    }
    await refreshAgentBackends();
  }

  return {
    loginAuthPrompt,
    authCode,
    authCodeBusy,
    authCodeError,
    setAuthCode,
    onAgentLogin,
    onSubmitLoginAuthCode,
    onCancelLoginAuthCode,
  };
}
