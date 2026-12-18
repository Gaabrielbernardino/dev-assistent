import { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { listSessionTooling } from "@/lib/api";

type Bridge = NonNullable<Window["deskAssistant"]>;
type PanelTab = "terminal" | "output" | "problems" | "debug" | "ports";

type CommandDone = {
  sessionKey: string;
  label: string;
  command: string;
  code: number | null;
  output: string;
  at: number;
};

type PortInfo = { port: number; address: string; pid: number | null };

const PANEL_TABS: { id: PanelTab; label: string }[] = [
  { id: "terminal", label: "Terminal" },
  { id: "output", label: "Saída" },
  { id: "problems", label: "Problemas" },
  { id: "debug", label: "Debug" },
  { id: "ports", label: "Portas" },
];

const PROBLEM_RE = /\b(error|erro|warning|warn|aviso|falha|failed|exception)\b/i;
const ANSI_RE = /\x1b\[[0-9;?]*[A-Za-z]/g;

function baseName(p: string) {
  return p.split(/[\\/]/).filter(Boolean).pop() || p;
}

/** Uma sessão de terminal (xterm + execução de comandos no shell do sistema). */
function TerminalSession({
  bridge,
  visible,
  onCwd,
  onCommandDone,
  onExit,
}: {
  bridge: Bridge;
  visible: boolean;
  onCwd: (cwd: string) => void;
  onCommandDone: (r: Omit<CommandDone, "sessionKey" | "label">) => void;
  onExit: () => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const cbRef = useRef({ onCwd, onCommandDone, onExit });
  cbRef.current = { onCwd, onCommandDone, onExit };

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !bridge.termStart || !bridge.termExec) return;

    const term = new Terminal({
      fontFamily: "Cascadia Code, Consolas, Menlo, monospace",
      fontSize: 12,
      cursorBlink: true,
      convertEol: false,
      theme: { background: "#111216", foreground: "#d7dae0" },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host);
    termRef.current = term;
    fitRef.current = fit;
    const doFit = () => {
      try {
        fit.fit();
      } catch {
        /* host sem tamanho ainda */
      }
    };
    doFit();
    const ro = new ResizeObserver(doFit);
    ro.observe(host);

    let sessionId: string | null = null;
    let cwd = "";
    let running = false;
    let capture = "";
    let runningCommand = "";
    let line = "";
    let cursor = 0;
    const history: string[] = [];
    let histIdx = 0;
    let disposed = false;

    const prompt = () => {
      const short = baseName(cwd);
      term.write(`\x1b[32m${short}\x1b[0m \x1b[36m>\x1b[0m `);
    };

    const offData = bridge.onTermData?.((id, data) => {
      if (id !== sessionId) return;
      term.write(data);
      if (running) capture += data;
    });

    void (async () => {
      let start: string | null = null;
      try {
        start = (await listSessionTooling()).projectPath;
      } catch {
        /* sem projeto: usa cwd padrão */
      }
      const s = await bridge.termStart!(start);
      if (disposed) {
        void bridge.termDispose?.(s.id);
        return;
      }
      sessionId = s.id;
      cwd = s.cwd;
      cbRef.current.onCwd(cwd);
      term.writeln(`\x1b[90m${cwd}\x1b[0m`);
      prompt();
      term.focus();
    })();

    const run = async (command: string) => {
      if (!sessionId) return;
      running = true;
      capture = "";
      runningCommand = command;
      const res = await bridge.termExec!(sessionId, command);
      running = false;
      cwd = res.cwd || cwd;
      cbRef.current.onCwd(cwd);
      cbRef.current.onCommandDone({
        command: runningCommand,
        code: res.code,
        output: capture.replace(ANSI_RE, ""),
        at: Date.now(),
      });
      prompt();
    };

    const sub = term.onData((data) => {
      if (!sessionId) return;
      if (running) {
        if (data === "\x03") void bridge.termInterrupt?.(sessionId);
        else {
          void bridge.termWrite?.(sessionId, data === "\r" ? "\n" : data);
          term.write(data === "\r" ? "\r\n" : data);
        }
        return;
      }
      if (data === "\r") {
        term.write("\r\n");
        const cmd = line;
        line = "";
        cursor = 0;
        if (cmd.trim()) {
          history.push(cmd);
          histIdx = history.length;
        }
        if (cmd.trim().toLowerCase() === "clear" || cmd.trim() === "cls") {
          term.clear();
          prompt();
        } else if (cmd.trim() === "exit") {
          cbRef.current.onExit();
        } else {
          void run(cmd);
        }
      } else if (data === "\x7f") {
        if (cursor > 0) {
          line = line.slice(0, cursor - 1) + line.slice(cursor);
          cursor--;
          const tail = line.slice(cursor);
          term.write("\b" + tail + " " + `\x1b[${tail.length + 1}D`);
        }
      } else if (data === "\x03") {
        line = "";
        cursor = 0;
        term.write("^C\r\n");
        prompt();
      } else if (
        data === "\x1b[A" ||
        data === "\x1b[B" ||
        data === "\x1bOA" ||
        data === "\x1bOB"
      ) {
        const up = data.endsWith("A");
        histIdx = Math.max(
          0,
          Math.min(history.length, histIdx + (up ? -1 : 1)),
        );
        term.write("\r\x1b[2K");
        prompt();
        line = history[histIdx] ?? "";
        cursor = line.length;
        term.write(line);
      } else if (data === "\x1b[D" || data === "\x1bOD") {
        if (cursor > 0) {
          cursor--;
          term.write("\x1b[D");
        }
      } else if (data === "\x1b[C" || data === "\x1bOC") {
        if (cursor < line.length) {
          cursor++;
          term.write("\x1b[C");
        }
      } else if (data >= " " && !data.startsWith("\x1b")) {
        line = line.slice(0, cursor) + data + line.slice(cursor);
        cursor += data.length;
        const tail = line.slice(cursor);
        term.write(data + tail + (tail ? `\x1b[${tail.length}D` : ""));
      }
    });

    return () => {
      disposed = true;
      sub.dispose();
      offData?.();
      ro.disconnect();
      if (sessionId) void bridge.termDispose?.(sessionId);
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- montagem única
  }, []);

  useEffect(() => {
    if (!visible) return;
    try {
      fitRef.current?.fit();
    } catch {
      /* ignore */
    }
    termRef.current?.focus();
  }, [visible]);

  return <div ref={hostRef} className="h-full w-full bg-[#111216] px-2 py-1" />;
}

/** Painel inferior estilo IDE: abas Terminal/Saída/Problemas/Debug/Portas. */
export function EmbeddedTerminal({ onClose }: { onClose: () => void }) {
  const bridge = typeof window !== "undefined" ? window.deskAssistant : undefined;
  const supported = Boolean(bridge?.termStart && bridge.termExec);

  const [tab, setTab] = useState<PanelTab>("terminal");
  const [sessions, setSessions] = useState<{ key: string; cwd: string }[]>([]);
  const [activeKey, setActiveKey] = useState("");
  const [logs, setLogs] = useState<CommandDone[]>([]);
  const [debugEntries, setDebugEntries] = useState<string[]>([]);
  const [ports, setPorts] = useState<PortInfo[] | null>(null);
  const [portsBusy, setPortsBusy] = useState(false);
  const nextKey = useRef(0);
  const started = useRef(false);

  const newSession = () => {
    nextKey.current += 1;
    const key = `s${nextKey.current}`;
    setSessions((prev) => [...prev, { key, cwd: "" }]);
    setActiveKey(key);
    setTab("terminal");
  };

  const closeSession = (key: string) => {
    setSessions((prev) => {
      const next = prev.filter((s) => s.key !== key);
      if (next.length === 0) {
        queueMicrotask(onClose);
      } else {
        setActiveKey((cur) => (cur === key ? next[next.length - 1].key : cur));
      }
      return next;
    });
  };

  useEffect(() => {
    if (!supported || started.current) return;
    started.current = true;
    newSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- uma vez
  }, [supported]);

  // Console de depuração do próprio app: erros de execução não tratados.
  useEffect(() => {
    const onError = (e: ErrorEvent) =>
      setDebugEntries((p) => [...p.slice(-99), `${new Date().toLocaleTimeString()} ${e.message}`]);
    const onRej = (e: PromiseRejectionEvent) =>
      setDebugEntries((p) => [
        ...p.slice(-99),
        `${new Date().toLocaleTimeString()} promessa rejeitada: ${String(e.reason)}`,
      ]);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRej);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRej);
    };
  }, []);

  const refreshPorts = async () => {
    if (!bridge?.termPorts) return;
    setPortsBusy(true);
    try {
      setPorts(await bridge.termPorts());
    } catch {
      setPorts([]);
    } finally {
      setPortsBusy(false);
    }
  };

  useEffect(() => {
    if (tab === "ports") void refreshPorts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const problems = logs.flatMap((l) =>
    l.output
      .split(/\r?\n/)
      .filter((ln) => PROBLEM_RE.test(ln))
      .map((ln) => ({ label: l.label, command: l.command, line: ln.trim() })),
  );

  const labelOf = (key: string) => {
    const s = sessions.find((x) => x.key === key);
    return s?.cwd ? baseName(s.cwd) : "terminal";
  };

  const tabClass = (active: boolean) =>
    `px-2 py-1 text-xs transition rounded ${
      active ? "bg-[var(--glass-hover)] text-fg" : "text-fg-muted hover:text-fg"
    }`;

  return (
    <div className="ui-card overflow-hidden text-fg">
      <div className="flex items-center justify-between border-b border-line/60 px-2 py-1">
        <div className="flex items-center gap-1">
          {PANEL_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={tabClass(tab === t.id)}
            >
              {t.label}
              {t.id === "problems" && problems.length > 0 ? ` (${problems.length})` : ""}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Fechar painel"
          aria-label="Fechar painel"
          className="flex h-6 w-6 items-center justify-center rounded text-fg-muted transition hover:bg-[var(--glass-hover)] hover:text-fg"
        >
          ×
        </button>
      </div>

      {!supported ? (
        <p className="px-3 py-4 text-xs text-fg-muted">
          O terminal só está disponível no app desktop.
        </p>
      ) : (
        <div className="flex h-64">
          <div className="min-w-0 flex-1">
            {/* Sessões de terminal ficam montadas; só a ativa aparece. */}
            <div className={tab === "terminal" ? "h-full" : "hidden"}>
              {sessions.map((s) => (
                <div
                  key={s.key}
                  className={s.key === activeKey ? "h-full" : "hidden"}
                >
                  <TerminalSession
                    bridge={bridge!}
                    visible={tab === "terminal" && s.key === activeKey}
                    onCwd={(cwd) =>
                      setSessions((prev) =>
                        prev.map((x) => (x.key === s.key ? { ...x, cwd } : x)),
                      )
                    }
                    onCommandDone={(r) =>
                      setLogs((prev) => [
                        ...prev.slice(-199),
                        { ...r, sessionKey: s.key, label: labelOf(s.key) },
                      ])
                    }
                    onExit={() => closeSession(s.key)}
                  />
                </div>
              ))}
            </div>

            {tab === "output" && (
              <div className="h-full overflow-auto p-2 text-xs">
                <div className="mb-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setLogs([])}
                    className="text-fg-muted hover:text-fg"
                  >
                    Limpar
                  </button>
                </div>
                {logs.length === 0 && (
                  <p className="text-fg-muted">Nenhum comando executado ainda.</p>
                )}
                {logs.map((l, i) => (
                  <div key={i} className="font-mono">
                    <span className="text-fg-muted">
                      {new Date(l.at).toLocaleTimeString()} [{l.label}]
                    </span>{" "}
                    {l.command}{" "}
                    <span className={l.code === 0 ? "text-emerald-400" : "text-rose-400"}>
                      (código {l.code ?? "—"})
                    </span>
                  </div>
                ))}
              </div>
            )}

            {tab === "problems" && (
              <div className="h-full overflow-auto p-2 text-xs">
                {problems.length === 0 && (
                  <p className="text-fg-muted">Nenhum problema detectado na saída dos comandos.</p>
                )}
                {problems.map((p, i) => (
                  <div key={i} className="font-mono text-rose-300">
                    <span className="text-fg-muted">
                      [{p.label}] {p.command}:
                    </span>{" "}
                    {p.line}
                  </div>
                ))}
              </div>
            )}

            {tab === "debug" && (
              <div className="h-full overflow-auto p-2 text-xs">
                <p className="mb-2 text-fg-muted">
                  Console de erros do app. Depuração com breakpoints (DAP) não está disponível.
                </p>
                {debugEntries.length === 0 && (
                  <p className="text-fg-muted">Nenhum erro registrado nesta sessão.</p>
                )}
                {debugEntries.map((d, i) => (
                  <div key={i} className="font-mono text-rose-300">
                    {d}
                  </div>
                ))}
              </div>
            )}

            {tab === "ports" && (
              <div className="h-full overflow-auto p-2 text-xs">
                <div className="mb-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => void refreshPorts()}
                    disabled={portsBusy}
                    className="text-fg-muted hover:text-fg disabled:opacity-50"
                  >
                    {portsBusy ? "Atualizando…" : "Atualizar"}
                  </button>
                </div>
                {ports && ports.length === 0 && (
                  <p className="text-fg-muted">Nenhuma porta em escuta encontrada.</p>
                )}
                {ports?.map((p) => (
                  <div key={`${p.address}:${p.port}`} className="font-mono">
                    <span className="text-fg">localhost:{p.port}</span>{" "}
                    <span className="text-fg-muted">
                      {p.address ? `(${p.address})` : ""}
                      {p.pid ? ` PID ${p.pid}` : ""}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {tab === "terminal" && (
            <div className="flex w-36 shrink-0 flex-col gap-1 border-l border-line/60 p-1 text-xs">
              <button
                type="button"
                onClick={newSession}
                title="Novo terminal"
                aria-label="Novo terminal"
                className="rounded px-2 py-1 text-left text-fg-muted transition hover:bg-[var(--glass-hover)] hover:text-fg"
              >
                + Novo
              </button>
              {sessions.map((s, idx) => (
                <div
                  key={s.key}
                  className={`group flex items-center justify-between rounded px-2 py-1 transition ${
                    s.key === activeKey
                      ? "bg-[var(--glass-hover)] text-fg"
                      : "text-fg-muted hover:text-fg"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActiveKey(s.key)}
                    className="min-w-0 flex-1 truncate text-left"
                    title={s.cwd}
                  >
                    {s.cwd ? baseName(s.cwd) : `terminal ${idx + 1}`}
                  </button>
                  <button
                    type="button"
                    onClick={() => closeSession(s.key)}
                    aria-label="Fechar terminal"
                    title="Fechar terminal"
                    className="ml-1 opacity-0 transition hover:text-fg group-hover:opacity-100"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
