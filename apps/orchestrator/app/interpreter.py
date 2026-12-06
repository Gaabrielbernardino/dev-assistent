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

INTENT_PATTERNS: list[tuple[Intent, re.Pattern[str]]] = [
    ("commit", re.compile(r"\b(commit|commitar|commita)\b", re.I)),
    ("push", re.compile(r"\b(push|pushe|force\s*push)\b", re.I)),
    ("merge", re.compile(r"\b(merge|mergi|mesclar)\b", re.I)),
    # delete destrutivo — "remova informação/texto/header" é UI, não delete
    (
        "delete",
        re.compile(
            r"\b(delete|apaga|apagar|exclui|excluir)\b|"
            r"\b(remove|remover|remova)\b.{0,40}\b(arquivo|pasta|diretorio|branch|remote|projeto|secret|secrets)\b",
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
            r"\b(implementa|implemente|implementar|cria|crie|criar|adicione|adicionar|"
            r"remova|remover|remove|tire|tirar|altere|alterar|mude|mudar|atualize|atualizar)\b",
            re.I,
        ),
    ),
    (
        "question",
        re.compile(r"\b(duvida|explica|explique|o que|como|por que|porque)\b", re.I),
    ),
]


def _normalize(text: str) -> str:
    decomposed = unicodedata.normalize("NFD", text.lower())
    return "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")


def _detect_intent(utterance: str) -> tuple[Intent, float]:
    normalized = _normalize(utterance)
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

    # "projeto X" mention of unknown name
    mentioned = re.search(
        r"projeto\s+([a-z0-9][a-z0-9\-_ ]{1,40})",
        normalized,
    )
    if mentioned:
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
            source=source,
        )

    intent, intent_confidence = _detect_intent(utterance)
    project, project_confidence, candidates = _match_project(
        utterance, request.projects
    )
    high_impact = _is_high_impact(intent, utterance)

    # Nomeou um projeto que não existe → erro (não usa sticky).
    named_unknown = (
        project is None
        and not candidates
        and bool(re.search(r"projeto\s+\S+", utterance, re.I))
    )
    if named_unknown:
        return InterpretResponse(
            intent=intent,
            confidence=min(intent_confidence, project_confidence, 0.35),
            highImpact=high_impact,
            status="error",
            message="Projeto não encontrado",
            source=source,
        )

    # Sticky: projeto ativo da sessão (ou único cadastrado) quando o pedido não nomeia outro.
    if project is None:
        active = (request.activeProjectSlug or "").strip()
        if active:
            sticky = next((p for p in request.projects if p.slug == active), None)
            if sticky is not None:
                project = sticky
                project_confidence = 0.88
                candidates = []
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
        prompt = (
            "Não entendi qual projeto. "
            + (f"Seria um destes: {names}? " if candidates else "")
            + "Escolha o projeto na confirmação ou repita nomeando-o."
        )
        return InterpretResponse(
            intent=intent if intent != "unknown" else "unknown",
            confidence=min(confidence, 0.45),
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
            confidence=min(confidence, 0.4),
            highImpact=False,
            status="needs_confirmation",
            confirmationPrompt=(
                f"Entendi o projeto {project.name}, mas não a ação. "
                "Quer revisão, implementação ou outra coisa?"
            ),
            source=source,
        )

    if high_impact:
        action = intent
        return InterpretResponse(
            projectSlug=project.slug,
            intent=intent,
            confidence=max(confidence, 0.8),
            highImpact=True,
            status="needs_confirmation",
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
            confidence=confidence,
            highImpact=False,
            status="needs_confirmation",
            confirmationPrompt=(
                f"Entendi '{intent}' no projeto {project.name}, "
                "mas com baixa confiança. Confirma?"
            ),
            source=source,
        )

    return InterpretResponse(
        projectSlug=project.slug,
        intent=intent,
        confidence=confidence,
        highImpact=False,
        status="accepted_stub",
        message="Pedido aceito (stub)",
        source=source,
    )
