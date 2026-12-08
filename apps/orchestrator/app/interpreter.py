from __future__ import annotations

import re
import unicodedata

from .models import InterpretRequest, InterpretResponse, Intent, ProjectRef

HIGH_IMPACT_INTENTS: set[Intent] = {
    "commit",
    "push",
    "merge",
    "delete",
    "deploy",
}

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
            r"\b(revisao|revisar|revise|review|code\s*review)\b",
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
            r"altere|alterar|mude|mudar|atualize|atualizar)\b",
            re.I,
        ),
    ),
    (
        "question",
        re.compile(r"\b(duvida|explica|explique|o que|como|por que|porque)\b", re.I),
    ),
]

_UI_CHANGE = re.compile(
    r"\b(chat|campo|composer|textarea|input|pedido|ui|ux|tela|header|"
    r"botao|layout|enter|enviar|texto|escrito|mensagem|formulario)\b",
    re.I,
)


def _normalize(text: str) -> str:
    decomposed = unicodedata.normalize("NFD", text.lower())
    return "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")


def _detect_intent(utterance: str) -> tuple[Intent, float]:
    normalized = _normalize(utterance)

    # UX/UI ("apagar o texto ao enviar", "enviar com Enter") nunca é delete.
    if _UI_CHANGE.search(normalized) and re.search(
        r"\b(apaga|apagar|limpa|limpar|limpe|deve|possa|pode|quando|clicar|enviar|enter)\b",
        normalized,
    ):
        return "implement", 0.88

    for intent, pattern in INTENT_PATTERNS:
        if pattern.search(normalized):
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
}


def _explicit_project_name_token(normalized: str) -> str | None:
    """Retorna o token após 'projeto' se parecer um nome real; senão None."""
    match = re.search(r"\bprojeto\s+([a-z0-9][a-z0-9\-_]{0,40})", normalized)
    if not match:
        return None
    token = match.group(1).strip("-_")
    if not token or token in _PROJECT_NAME_STOPWORDS:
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
                    alternatives=[],
                    confirmationPrompt=(
                        f"A sessão aponta para “{active}”, mas não há projetos cadastrados. "
                        "Recadastre o projeto em Projetos (com caminho local) e confirme de novo."
                    ),
                    message=f"Catálogo de projetos vazio (ativo era {active})",
                    source=source,
                )
            else:
                return InterpretResponse(
                    intent=intent if intent != "unknown" else "unknown",
                    interpretedAction=intent if intent != "unknown" else "unknown",
                    confidence=min(intent_confidence, 0.4),
                    risk="high" if high_impact else "medium",
                    reason="Projeto ativo da sessão não está mais no catálogo",
                    highImpact=high_impact,
                    status="needs_confirmation",
                    alternatives=[],
                    confirmationPrompt=(
                        f"O projeto ativo “{active}” não está mais no cadastro. "
                        "Escolha outro na confirmação ou recadastre-o em Projetos."
                    ),
                    message=f"Projeto ativo ausente do catálogo: {active}",
                    source=source,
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
        prompt = (
            "Não entendi qual projeto. "
            + (f"Seria um destes: {names}? " if candidates else "")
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
        )

    if intent == "unknown":
        return InterpretResponse(
            projectSlug=project.slug,
            intent="unknown",
            interpretedAction="unknown",
            confidence=min(confidence, 0.4),
            risk="medium",
            reason="Ação do pedido não foi compreendida",
            highImpact=False,
            status="needs_confirmation",
            alternatives=["review", "implement", "commit", "push"],
            confirmationPrompt=(
                f"Entendi o projeto {project.name}, mas não a ação. "
                "Quer revisão, implementação ou outra coisa?"
            ),
            source=source,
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
        return InterpretResponse(
            projectSlug=project.slug,
            intent=intent,
            interpretedAction=action,
            confidence=max(confidence, 0.8),
            risk="high",
            reason="Ação classificada como alto impacto",
            highImpact=True,
            status="needs_confirmation",
            alternatives=[],
            confirmationPrompt=(
                f"Vou executar '{action}' no projeto {project.name}. "
                "Isso é uma ação de alto impacto. Confirma?"
            ),
            source=source,
        )

    if confidence < 0.6:
        return InterpretResponse(
            projectSlug=project.slug,
            intent=intent,
            interpretedAction=intent,
            confidence=confidence,
            risk="medium",
            reason="Intenção detectada com baixa confiança",
            highImpact=False,
            status="needs_confirmation",
            alternatives=[],
            confirmationPrompt=(
                f"Entendi '{intent}' no projeto {project.name}, "
                "mas com baixa confiança. Confirma?"
            ),
            source=source,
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
    )
