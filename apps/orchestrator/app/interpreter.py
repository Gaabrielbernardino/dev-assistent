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
            # Rodar/iniciar o app local (dev server)
            r"roda|rode|rodar|run|start|inicia|inicie|iniciar|"
            r"sobe\s+o\s+server|levanta\s+o\s+server)\b",
            re.I,
        ),
    ),
    (
        "question",
        re.compile(r"\b(duvida|explica|explique|o que|como|por que|porque)\b", re.I),
    ),
]

# "verifica e corrige", "revise e conserte": o pedido altera arquivos, então é implementação.
_FIX_VERBS = re.compile(
    r"\b(corrige|corrija|corrigir|conserta|conserte|consertar|"
    r"arruma|arrume|arrumar|ajusta|ajuste|ajustar|"
    r"refatora|refatore|refatorar|implementa|implemente|implementar)\b",
    re.I,
)

_UI_CHANGE = re.compile(
    r"\b(chat|campo|composer|textarea|input|pedido|ui|ux|tela|header|"
    r"botao|layout|enter|enviar|texto|escrito|mensagem|formulario)\b",
    re.I,
)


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


def _detect_intent(utterance: str) -> tuple[Intent, float]:
    normalized = _normalize(utterance)

    # UX/UI ("apagar o texto ao enviar", "enviar com Enter") nunca é delete.
    if _UI_CHANGE.search(normalized) and re.search(
        r"\b(apaga|apagar|limpa|limpar|limpe|deve|possa|pode|quando|clicar|enviar|enter)\b",
        normalized,
    ):
        return "implement", 0.88

    # Antes do padrão de push: "suba o projeto localmente" ≠ git push.
    if _RUN_PROJECT.search(normalized) and not _GIT_REMOTE_HINT.search(normalized):
        return "implement", 0.9

    for intent, pattern in INTENT_PATTERNS:
        if pattern.search(normalized):
            if intent == "review" and _FIX_VERBS.search(normalized):
                return "implement", 0.85
            confidence = 0.9 if intent in HIGH_IMPACT_INTENTS else 0.85
            return intent, confidence
    # "faca uma revisao" etc. — verbo genérico só conta com objeto de ação já coberto acima
    if re.search(r"\b(faca|faz|fazer)\b", normalized) and re.search(
        r"\b(tela|feature|endpoint|api|componente|header|ui)\b",
        normalized,
    ):
        return "implement", 0.75
    return "unknown", 0.2


# Palavras após "projeto" que NÃO são nome de projeto (menção genérica).
_PROJECT_NAME_STOPWORDS = {
    "e",
    "a",
    "o",
    "os",
    "as",
    "de",
    "do",
    "da",
    "dos",
    "das",
    "em",
    "no",
    "na",
    "nos",
    "nas",
    "um",
    "uma",
    "qual",
    "quais",
    "que",
    "para",
    "com",
    "sem",
    "por",
    "ativo",
    "atual",
    "sessao",
    "sessoes",
    # "roda o projeto localmente" / "abre o projeto aqui"
    "local",
    "localmente",
    "agora",
    "aqui",
    "ali",
    "inteiro",
    "todo",
    "toda",
    "completo",
    "nova",
    "novo",
    "antes",
    "depois",
    "primeiro",
    "somente",
    "apenas",
    "mesmo",
    "outra",
    "outro",
}


def _explicit_project_name_token(normalized: str) -> str | None:
    """Retorna o token após 'projeto' se parecer um nome real; senão None."""
    match = re.search(r"\bprojeto\s+([a-z0-9][a-z0-9\-_]{0,40})", normalized)
    if not match:
        return None
    token = match.group(1).strip("-_")
    if not token or token in _PROJECT_NAME_STOPWORDS:
        return None
    # Advérbios ("localmente", "rapidamente") não são slug de projeto.
    if token.endswith("mente"):
        return None
    return token


def _match_project(
    utterance: str, projects: list[ProjectRef]
) -> tuple[ProjectRef | None, float, list[ProjectRef]]:
    if not projects:
        return None, 0.0, []

    normalized = _normalize(utterance)
    exact: list[ProjectRef] = []
    partial: list[ProjectRef] = []

    for project in projects:
        candidates = {
            _normalize(project.slug),
            _normalize(project.name),
            _normalize(project.speakableAlias),
        }
        for candidate in candidates:
            if not candidate:
                continue
            if re.search(rf"\b{re.escape(candidate)}\b", normalized):
                exact.append(project)
                break
            if candidate in normalized:
                partial.append(project)
                break

    # unique preserve order
    def uniq(items: list[ProjectRef]) -> list[ProjectRef]:
        seen: set[str] = set()
        out: list[ProjectRef] = []
        for item in items:
            if item.slug in seen:
                continue
            seen.add(item.slug)
            out.append(item)
        return out

    exact = uniq(exact)
    partial = uniq(partial)

    if len(exact) == 1:
        return exact[0], 0.95, []
    if len(exact) > 1:
        return None, 0.4, exact
    if len(partial) == 1:
        return partial[0], 0.7, []
    if len(partial) > 1:
        return None, 0.4, partial

    # "projeto X" com nome explícito que não bateu em nenhum cadastrado
    if _explicit_project_name_token(normalized):
        return None, 0.3, []

    return None, 0.2, projects if len(projects) > 1 else []


def _is_high_impact(intent: Intent, utterance: str) -> bool:
    if intent in HIGH_IMPACT_INTENTS:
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
            message="Pedido vazio",
            confidence=0.0,
            interpretedAction="unknown",
            risk="low",
            reason="Pedido sem conteúdo",
            source=source,
            interpretationErrorCode="empty_utterance",
        )

    intent, intent_confidence = _detect_intent(utterance)
    project, project_confidence, candidates = _match_project(
        utterance, request.projects
    )
    high_impact = _is_high_impact(intent, utterance)

    # Nomeou um projeto explícito que não existe → erro (não usa sticky).
    # Evita falso positivo em "projeto e sessão", "qual projeto", etc.
    named_unknown = (
        project is None
        and not candidates
        and _explicit_project_name_token(_normalize(utterance)) is not None
    )
    if named_unknown:
        return InterpretResponse(
            intent=intent,
            interpretedAction=intent,
            confidence=min(intent_confidence, project_confidence, 0.35),
            risk="high" if high_impact else "medium",
            reason="Projeto explicitamente mencionado não existe no catálogo",
            highImpact=high_impact,
            status="error",
            message="Projeto não encontrado",
            source=source,
            interpretationErrorCode="unknown_project",
        )

    # Sticky: projeto ativo da sessão (ou único cadastrado) quando o pedido não nomeia outro.
    active = (request.activeProjectSlug or "").strip()
    if project is None:
        if active:
            sticky = next((p for p in request.projects if p.slug == active), None)
            if sticky is not None:
                project = sticky
                project_confidence = 0.88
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

    confidence = min(intent_confidence, project_confidence) if project else intent_confidence * 0.5
    if project:
        confidence = (intent_confidence + project_confidence) / 2

    # Ambiguous / missing project
    if project is None:
        names = ", ".join(p.name for p in candidates) if candidates else "nenhum cadastrado"
        alternatives = [p.slug for p in candidates]
        action_label = _intent_label(intent if intent != "unknown" else "unknown")
        prompt = (
            f"Interpretei {action_label}, mas não qual projeto. "
            + (f"Quis um destes: {names}? " if candidates else "")
            + "Escolha o projeto na confirmação ou repita nomeando-o."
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
            message="Pedido ambíguo: projeto não identificado",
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
            reason="Ação do pedido não foi compreendida",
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
        message="Pedido aceito (stub)",
        source=source,
        interpretationErrorCode=None,
    )
