from __future__ import annotations

import os
import re
import unicodedata

from .models import InterpretRequest, InterpretResponse, Intent, ProjectRef

# Limiar calibrável (P1-ORCH-04): ORCH_CONFIDENCE_THRESHOLD=0.5|0.6|…
try:
    CONFIDENCE_THRESHOLD = float(os.getenv("ORCH_CONFIDENCE_THRESHOLD", "0.6"))
except ValueError:
    CONFIDENCE_THRESHOLD = 0.6


HIGH_IMPACT_INTENTS: set[Intent] = {
    "commit",
    "push",
    "merge",
    "delete",
    "deploy",
}

INTENT_LABELS: dict[Intent, str] = {
    "review": "revisão de código",
    "implement": "implementação",
    "question": "pergunta",
    "commit": "commit",
    "push": "push",
    "merge": "merge",
    "delete": "exclusão",
    "deploy": "deploy",
    "unknown": "ação indefinida",
}

SAFE_INTENT_ALTERNATIVES: list[str] = ["review", "implement", "question"]
HIGH_IMPACT_ALTERNATIVES: list[str] = ["commit", "push", "commit e push"]

# Objetos de delete destrutivo (código/repo), não UX de chat/UI.
_DESTRUCTIVE_OBJECT = (
    r"(arquivo|pasta|diretorio|branch|remote|projeto|secret|secrets|"
    r"tabela|banco|database|volume|bucket|repositorio|repo)"
)

INTENT_PATTERNS: list[tuple[Intent, re.Pattern[str]]] = [
    ("commit", re.compile(r"\b(commit|commitar|commita)\b", re.I)),
    # "subir/sobe/suba/subas" = push em PT-BR (ex.: "commita e subas")
    (
        "push",
        re.compile(
            r"\b(push|pushe|force\s*push|sobe|subir|suba|subas|subo)\b",
            re.I,
        ),
    ),
    ("merge", re.compile(r"\b(merge|mergi|mesclar)\b", re.I)),
    # delete só com alvo destrutivo — "apagar o campo/texto do chat" é implement
    (
        "delete",
        re.compile(
            rf"\b(delete|apaga|apagar|apague|exclui|excluir|exclua|remove|remover|remova)\b"
            rf".{{0,48}}\b{_DESTRUCTIVE_OBJECT}\b|"
            rf"\b{_DESTRUCTIVE_OBJECT}\b.{{0,24}}\b(delete|apaga|apagar|apague|exclui|excluir|exclua)\b",
            re.I,
        ),
    ),
    ("deploy", re.compile(r"\b(deploy|publica|publicar|release)\b", re.I)),
    (
        "review",
        re.compile(
            r"\b(revisao|revisar|revise|review|code\s*review|"
            r"verifica|verifique|verificar|confira|confere|conferir|"
            r"checa|cheque|checar)\b",
            re.I,
        ),
    ),
    (
        "implement",
        re.compile(
            r"\b(implementa|implemente|implementar|estende|estender|extende|extender|"
            r"cria|crie|criar|adicione|adicionar|"
            r"exiba|exibir|mostra|mostrar|inclua|incluir|"
            r"remova|remover|remove|apaga|apagar|limpa|limpar|tire|tirar|"
            r"altere|alterar|mude|mudar|atualize|atualizar|"
            r"corrige|corrija|corrigir|conserta|conserte|consertar|"
            r"arruma|arrume|arrumar|ajusta|ajuste|ajustar|"
            r"refatora|refatore|refatorar|"
            r"deixa|deixe|deixar|garante|garanta|garantir|"
            r"evite|evitar|impede|impedir|permita|permite|permitir|"
            r"troca|troque|trocar|substitua|substituir|mova|mover|reposicione|reposicionar|"
            # Rodar/iniciar o app local (dev server)
            r"roda|rode|rodar|run|start|inicia|inicie|iniciar|"
            r"sobe\s+o\s+server|levanta\s+o\s+server)\b",
            re.I,
        ),
    ),
    # "question" não entra aqui: "porque/como" no meio da frase geravam consulta falsa.
]

# "verifica e corrige", "revise e conserte": a solicitação altera arquivos, então é implementação.
_FIX_VERBS = re.compile(
    r"\b(corrige|corrija|corrigir|conserta|conserte|consertar|"
    r"arruma|arrume|arrumar|ajusta|ajuste|ajustar|"
    r"refatora|refatore|refatorar|implementa|implemente|implementar)\b",
    re.I,
)

_UI_CHANGE = re.compile(
    r"\b(chat|campo|composer|textarea|input|pedido|solicitação|ui|ux|tela|header|"
    r"botao|layout|enter|enviar|texto|escrito|mensagem|formulario|"
    r"hero|mascote|footer|menu|dropdown|drop|modal|sidebar|nav|"
    r"mobile|desktop|responsive|responsiv)\b",
    re.I,
)

# Pergunta real (não "está X porque Y" causal no meio da frase).
_QUESTION_START = re.compile(
    r"^\s*(duvida|o\s+que|como|por\s+que|porque)\b",
    re.I,
)
_QUESTION_PHRASE = re.compile(
    r"\b(me\s+explica|me\s+explique|explica(?:r)?\s+(?:me|o|a|como|por)|"
    r"explique\s+(?:me|o|a|como|por)|duvida\s+sobre|"
    r"o\s+que\s+(?:e|significa|faz|acontece)|"
    r"como\s+(?:funciona|fazer|faco|posso|seria|e\s+que)|"
    r"por\s+que\s+(?:o|a|os|as|isso|aquilo|ele|ela)\b|"
    r"porque\s+(?:o|a|os|as|isso|aquilo|ele|ela)\b)",
    re.I,
)

def _is_clear_question(normalized: str) -> bool:
    """True só para pergunta explícita — ignora 'porque' causal no meio."""
    if not _has_actionable_text(normalized):
        return False
    if normalized.rstrip().endswith("?"):
        return True
    if _QUESTION_START.search(normalized):
        return True
    return bool(_QUESTION_PHRASE.search(normalized))


def _normalize(text: str) -> str:
    decomposed = unicodedata.normalize("NFD", text.lower())
    return "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")


# "suba/sobe/roda o projeto (localmente)" = levantar o app, NÃO git push.
_RUN_PROJECT = re.compile(
    r"\b(roda|rode|rodar|run|start|inicia|inicie|iniciar|levanta|levante|levantar|"
    r"sobe|suba|subir|subo)\b.{0,48}\b(projeto|app|aplicacao|servidor|server|dev\s*server)\b",
    re.I,
)
_GIT_REMOTE_HINT = re.compile(
    r"\b(github|gitlab|bitbucket|remote|origin|repositorio|\brepo\b|git\s+push)\b",
    re.I,
)

# Comandos diretos de git/pacote não devem cair em unknown_intent.
_CHAINED_CMD_RE = re.compile(r"(&&|\|\||;|\n)")
_DIRECT_GIT_READ_RE = re.compile(
    r"^\s*git\s+(status|diff|log|show|rev-parse|stash\s+list)\b|"
    r"^\s*git\s+branch(?:\s+(?!-[dD]\b|--delete\b).*)?$",
    re.I,
)
_DIRECT_GIT_HIGH_IMPACT_RE = re.compile(
    r"^\s*git\s+(reset|rebase|restore|checkout|pull|cherry-pick|remote|"
    r"branch\s+(?:-[dD]|--delete)|stash\s+(?:drop|clear|pop))\b",
    re.I,
)
_DIRECT_GIT_SAFE_WRITE_RE = re.compile(
    r"^\s*git\s+(add|fetch|stash(?:\s+push)?)\b",
    re.I,
)
_DIRECT_PKG_RE = re.compile(
    r"^\s*(npm|yarn|pnpm|bun|pip|pip3|cargo|dotnet|go)\s+"
    r"(install|i|add|ci|update|upgrade|remove|uninstall|rm)\b",
    re.I,
)


def _has_actionable_text(normalized: str) -> bool:
    """Texto com sinal mínimo (não só pontuação / 1 token curto)."""
    tokens = re.findall(r"[a-z0-9]{2,}", normalized)
    return len(tokens) >= 2


def _detect_intent(utterance: str) -> tuple[Intent, float]:
    """
    Keywords só especializam (git alto impacto, pergunta, revisão, run local).
    Mesa de código: qualquer pedido acionável com projeto → implementação.
    Não dá para enumerar como o usuário vai digitar.
    """
    normalized = _normalize(utterance)

    # Comandos diretos claros (sem encadeamento).
    if not _CHAINED_CMD_RE.search(normalized):
        if _DIRECT_GIT_HIGH_IMPACT_RE.search(normalized):
            if re.search(
                r"\b(branch\s+(?:-[dD]|--delete)|stash\s+(?:drop|clear))\b",
                normalized,
                re.I,
            ):
                return "delete", 0.9
            return "implement", 0.9
        if _DIRECT_GIT_READ_RE.search(normalized):
            return "review", 0.9
        if _DIRECT_GIT_SAFE_WRITE_RE.search(normalized):
            return "implement", 0.9
        if _DIRECT_PKG_RE.search(normalized):
            return "implement", 0.9

    # UX/UI ("apagar o texto ao enviar") nunca é delete — força implement cedo.
    if _UI_CHANGE.search(normalized) and re.search(
        r"\b(apaga|apagar|limpa|limpar|limpe|deve|possa|pode|quando|clicar|enviar|enter)\b",
        normalized,
    ):
        return "implement", 0.88

    # Antes do padrão de push: "suba o projeto localmente" ≠ git push.
    if _RUN_PROJECT.search(normalized) and not _GIT_REMOTE_HINT.search(normalized):
        return "implement", 0.9

    # Pergunta explícita (não "está X porque Y").
    if _is_clear_question(normalized):
        return "question", 0.85

    # Correção + revisão na mesma frase → implementação.
    if _FIX_VERBS.search(normalized):
        return "implement", 0.85

    # Alto impacto / revisão / verbos de mudança explícitos (ainda úteis para gate e métricas).
    for intent, pattern in INTENT_PATTERNS:
        if pattern.search(normalized):
            confidence = 0.9 if intent in HIGH_IMPACT_INTENTS else 0.85
            return intent, confidence

    # Default da mesa: pedido com conteúdo = implementar (não unknown).
    if _has_actionable_text(normalized):
        return "implement", 0.72
    return "unknown", 0.2


def _is_high_impact(intent: Intent, utterance: str) -> bool:
    if intent in HIGH_IMPACT_INTENTS:
        return True
    if _DIRECT_GIT_HIGH_IMPACT_RE.search(_normalize(utterance)):
        return True
    return bool(
        re.search(
            r"\b(force\s*push|alterar\s+secret|secrets?|remote)\b",
            utterance,
            re.I,
        )
    )


def _intent_label(intent: str) -> str:
    return INTENT_LABELS.get(intent, intent)  # type: ignore[arg-type]


def _action_alternatives(intent: Intent, *, high_impact: bool) -> list[str]:
    """Opções curtas para a UI 'Interpretei X — quis Y?'."""
    if high_impact:
        alts = [a for a in HIGH_IMPACT_ALTERNATIVES if a != intent]
        if intent == "commit":
            alts = ["commit e push", "push", "review"]
        elif intent == "push":
            alts = ["commit e push", "commit", "review"]
        return alts[:4]
    alts = [a for a in SAFE_INTENT_ALTERNATIVES if a != intent]
    if intent not in SAFE_INTENT_ALTERNATIVES and intent != "unknown":
        alts = SAFE_INTENT_ALTERNATIVES[:]
    return alts[:4]


def _interpreted_summary(
    action: str, project_name: str | None = None
) -> str:
    label = _intent_label(action) if action in INTENT_LABELS else action
    if project_name:
        return f"{label} em {project_name}"
    return label


def interpret(request: InterpretRequest) -> InterpretResponse:
    utterance = (request.utterance or "").strip()
    source = request.source

    if not utterance:
        return InterpretResponse(
            status="error",
            message="Solicitação vazia",
            confidence=0.0,
            interpretedAction="unknown",
            risk="low",
            reason="Solicitação sem conteúdo",
            source=source,
            interpretationErrorCode="empty_utterance",
        )

    intent, intent_confidence = _detect_intent(utterance)
    high_impact = _is_high_impact(intent, utterance)

    # Projeto NUNCA vem do texto/voz da solicitação (evita “loja.md” trocar de aba).
    # Só: projeto ativo da mesa, único cadastrado, ou confirmação na UI.
    project: ProjectRef | None = None
    project_confidence = 0.2
    candidates: list[ProjectRef] = []
    active = (request.activeProjectSlug or "").strip()
    if active:
        sticky = next((p for p in request.projects if p.slug == active), None)
        if sticky is not None:
            project = sticky
            project_confidence = 0.95
            candidates = []
        elif not request.projects:
            # Sessão aponta para um slug, mas o catálogo sumiu (ex.: apps/data apagado).
            return InterpretResponse(
                intent=intent if intent != "unknown" else "unknown",
                interpretedAction=intent if intent != "unknown" else "unknown",
                confidence=min(intent_confidence, 0.4),
                risk="high" if high_impact else "medium",
                reason="Sessão ativa aponta para projeto ausente e catálogo vazio",
                highImpact=high_impact,
                status="needs_confirmation",
                alternatives=_action_alternatives(intent, high_impact=high_impact),
                confirmationPrompt=(
                    f"A sessão aponta para “{active}”, mas não há projetos cadastrados. "
                    "Recadastre o projeto em Projetos (com caminho local) e confirme de novo."
                ),
                message=f"Catálogo de projetos vazio (ativo era {active})",
                source=source,
                interpretationErrorCode="empty_catalog",
            )
        else:
            catalog_alts = [p.slug for p in request.projects[:6]]
            return InterpretResponse(
                intent=intent if intent != "unknown" else "unknown",
                interpretedAction=intent if intent != "unknown" else "unknown",
                confidence=min(intent_confidence, 0.4),
                risk="high" if high_impact else "medium",
                reason="Projeto ativo da sessão não está mais no catálogo",
                highImpact=high_impact,
                status="needs_confirmation",
                alternatives=catalog_alts,
                confirmationPrompt=(
                    f"O projeto ativo “{active}” não está mais no cadastro. "
                    "Escolha outro na confirmação ou recadastre-o em Projetos."
                ),
                message=f"Projeto ativo ausente do catálogo: {active}",
                source=source,
                interpretationErrorCode="stale_active_project",
            )
    elif len(request.projects) == 1:
        project = request.projects[0]
        project_confidence = 0.8
        candidates = []
    elif len(request.projects) > 1:
        candidates = list(request.projects)

    confidence = min(intent_confidence, project_confidence) if project else intent_confidence * 0.5
    if project:
        confidence = (intent_confidence + project_confidence) / 2

    # Ambiguous / missing project
    if project is None:
        names = ", ".join(p.name for p in candidates) if candidates else "nenhum cadastrado"
        alternatives = [p.slug for p in candidates]
        action_label = _intent_label(intent if intent != "unknown" else "unknown")
        prompt = (
            f"Interpretei {action_label}, mas não há projeto ativo. "
            + (f"Quis um destes: {names}? " if candidates else "")
            + "Escolha o projeto no seletor da mesa ou na confirmação."
        )
        return InterpretResponse(
            intent=intent if intent != "unknown" else "unknown",
            interpretedAction=intent if intent != "unknown" else "unknown",
            confidence=min(confidence, 0.45),
            risk="high" if high_impact else "medium",
            reason="Projeto não identificado com confiança suficiente",
            alternatives=alternatives,
            highImpact=high_impact,
            status="needs_confirmation",
            confirmationPrompt=prompt,
            message="Solicitação ambígua: projeto não identificado",
            source=source,
            interpretationErrorCode="missing_project",
        )

    if intent == "unknown":
        action_alts = _action_alternatives("unknown", high_impact=False)
        return InterpretResponse(
            projectSlug=project.slug,
            intent="unknown",
            interpretedAction="unknown",
            confidence=min(confidence, 0.4),
            risk="medium",
            reason="Ação da solicitação não foi compreendida",
            highImpact=False,
            status="needs_confirmation",
            alternatives=action_alts + ["commit", "push"],
            confirmationPrompt=(
                f"Entendi o projeto {project.name}, mas não a ação. "
                "Interpretei ação indefinida — quis revisão, implementação ou outra?"
            ),
            source=source,
            interpretationErrorCode="unknown_intent",
        )

    if high_impact:
        wants_commit = bool(
            re.search(r"\b(commit|commitar|commita)\b", utterance, re.I)
        )
        wants_push = bool(
            re.search(
                r"\b(push|pushe|force\s*push|sobe|subir|suba|subas|subo)\b",
                utterance,
                re.I,
            )
        )
        if wants_commit and wants_push:
            action = "commit e push"
        else:
            action = intent
        summary = _interpreted_summary(action, project.name)
        return InterpretResponse(
            projectSlug=project.slug,
            intent=intent,
            interpretedAction=action,
            confidence=max(confidence, 0.8),
            risk="high",
            reason="Ação classificada como alto impacto",
            highImpact=True,
            status="needs_confirmation",
            alternatives=_action_alternatives(intent, high_impact=True),
            confirmationPrompt=(
                f"Interpretei {summary}. "
                "Isso é alto impacto — confirma ou escolhe outra ação?"
            ),
            source=source,
            interpretationErrorCode="high_impact_gate",
        )

    if confidence < CONFIDENCE_THRESHOLD:
        summary = _interpreted_summary(intent, project.name)
        return InterpretResponse(
            projectSlug=project.slug,
            intent=intent,
            interpretedAction=intent,
            confidence=confidence,
            risk="medium",
            reason="Intenção detectada com baixa confiança",
            highImpact=False,
            status="needs_confirmation",
            alternatives=_action_alternatives(intent, high_impact=False),
            confirmationPrompt=(
                f"Interpretei {summary}, mas com baixa confiança. "
                "Confirma ou quis outra coisa?"
            ),
            source=source,
            interpretationErrorCode="low_confidence",
        )

    return InterpretResponse(
        projectSlug=project.slug,
        intent=intent,
        interpretedAction=intent,
        confidence=confidence,
        risk="low",
        reason="Intenção e projeto identificados com confiança suficiente",
        highImpact=False,
        status="accepted_stub",
        message="Solicitação aceita (stub)",
        source=source,
        interpretationErrorCode=None,
    )
