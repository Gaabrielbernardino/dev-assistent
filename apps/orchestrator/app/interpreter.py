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
# "projeto/repo" sozinhos são ambíguos ("remova o projeto da sidebar"): só contam sem contexto de UI.
_STRONG_DESTRUCTIVE = (
    r"(?:arquivo|pasta|diretorio|branch|remote|secret|secrets|"
    r"tabela|banco|database|volume|bucket)"
)
_WEAK_DESTRUCTIVE = r"(?:projeto|repositorio|repo)"
_DESTRUCTIVE_OBJECT = rf"(?:{_STRONG_DESTRUCTIVE}|{_WEAK_DESTRUCTIVE})"

_DELETE_RE = re.compile(
    rf"\b(?:delete|apaga|apagar|apague|exclui|excluir|exclua|remove|remover|remova)\b"
    rf".{{0,48}}\b{_DESTRUCTIVE_OBJECT}\b|"
    rf"\b{_DESTRUCTIVE_OBJECT}\b.{{0,24}}\b(?:delete|apaga|apagar|apague|exclui|excluir|exclua)\b",
    re.I,
)

# Verbos que alteram código/arquivos. Quando abrem a frase, ela é implementação
# (o que vem depois — "porque", "verifique", "commit" como substantivo — é contexto).
_IMPLEMENT_VERBS = (
    r"implementa|implemente|implementar|estende|estender|extende|extender|"
    r"cria|crie|criar|adicione|adicionar|"
    r"exiba|exibir|mostra|mostrar|inclua|incluir|"
    r"remova|remover|remove|apaga|apagar|apague|limpa|limpar|limpe|tire|tirar|"
    r"altere|alterar|mude|mudar|atualize|atualizar|"
    r"corrige|corrija|corrigir|conserta|conserte|consertar|"
    r"arruma|arrume|arrumar|ajusta|ajuste|ajustar|"
    r"refatora|refatore|refatorar|"
    r"deixa|deixe|deixar|garante|garanta|garantir|"
    r"evite|evitar|impede|impedir|permita|permite|permitir|"
    r"troca|troque|trocar|substitua|substituir|mova|mover|reposicione|reposicionar|"
    # Rodar/iniciar o app local (dev server)
    r"roda|rode|rodar|run|start|inicia|inicie|iniciar|"
    r"sobe\s+o\s+server|levanta\s+o\s+server"
)
_IMPLEMENT_RE = re.compile(rf"\b(?:{_IMPLEMENT_VERBS})\b", re.I)

_REVIEW_WORDS = (
    r"revisao|revisar|revise|review|code\s*review|"
    r"verifica|verifique|verificar|confira|confere|conferir|"
    r"checa|cheque|checar"
)
_REVIEW_RE = re.compile(rf"\b(?:{_REVIEW_WORDS})\b", re.I)
_NEGATED_BEFORE = re.compile(r"\b(?:nao|sem|nunca|nem)\s+(?:\w+\s+){0,2}$")

# "verifica e corrige", "revise e conserte": a solicitação altera arquivos, então é implementação.
_FIX_VERBS = re.compile(
    r"\b(corrige|corrija|corrigir|conserta|conserte|consertar|"
    r"arruma|arrume|arrumar|ajusta|ajuste|ajustar|"
    r"refatora|refatore|refatorar|implementa|implemente|implementar)\b",
    re.I,
)

# Prefixos de cortesia/modalidade que não mudam o verbo principal ("pode corrigir…").
_LEAD_FILLER = re.compile(
    r"^\s*(?:(?:por\s+favor|pfv?|entao|agora|tambem|vamos|"
    r"(?:voce|vc)\s+(?:pode|poderia|consegue)|pode|poderia|consegue|"
    r"(?:quero|preciso|gostaria)\s+que\s+(?:voce|vc)|"
    r"(?:quero|preciso|gostaria)\s+que)\b[\s,]*)+",
    re.I,
)
_LEAD_CHANGE = re.compile(rf"^(?:{_IMPLEMENT_VERBS})\b", re.I)


def _lead_core(normalized: str) -> str:
    """Frase sem cortesia inicial; é aqui que se lê o verbo principal."""
    return _LEAD_FILLER.sub("", normalized, count=1).lstrip()


_UI_CHANGE = re.compile(
    r"\b(chat|campo|composer|textarea|input|pedido|solicitacao|ui|ux|tela|header|"
    r"botao|layout|enter|enviar|texto|escrito|mensagem|formulario|"
    r"hero|mascote|footer|menu|dropdown|drop|modal|sidebar|nav|"
    r"mobile|desktop|responsive|responsiv)\b",
    re.I,
)

# Pergunta real só vale na ABERTURA da frase (ou com "?" final). "Corrija X porque Y"
# e "está X porque Y" são pedidos/relatos, não consulta.
_QUESTION_START = re.compile(
    r"^\s*(?:duvida|o\s+que|oque|como|por\s+que|porque|qual|quais|onde|quem|"
    r"me\s+(?:explica|explique|diga|fala)|explic(?:a|ar|ue)\b)",
    re.I,
)


def _is_clear_question(normalized: str, core: str, lead_change: bool) -> bool:
    """True só para pergunta explícita; verbo de mudança na abertura sempre vence."""
    if lead_change or not _has_actionable_text(normalized):
        return False
    if _QUESTION_START.search(core):
        return True
    if normalized.rstrip().endswith("?"):
        # "consegue arrumar o header?" / "commita e sobe?" são pedidos, não dúvida.
        return not (
            _FIX_VERBS.search(normalized)
            or _detect_high_impact(normalized, verbs_only=True)
        )
    return False


# Substantivo depois de preposição ("falha no deploy", "fluxo de commit") não é comando.
_NOT_AFTER_PREP = (
    r"(?<!\bde\s)(?<!\bdo\s)(?<!\bda\s)(?<!\bdos\s)(?<!\bdas\s)"
    r"(?<!\bno\s)(?<!\bna\s)(?<!\bao\s)(?<!\bpelo\s)(?<!\bpela\s)"
)

# (intent, qualquer forma, só forma verbal). Em frase que abre com verbo de mudança,
# só a forma verbal conta ("Corrija o fluxo de commit" ≠ pedir commit).
_GIT_RULES: list[tuple[Intent, re.Pattern[str], re.Pattern[str]]] = [
    (
        "commit",
        re.compile(rf"{_NOT_AFTER_PREP}\b(?:commit|commita|commitar|commite)\b", re.I),
        re.compile(r"\b(?:commita|commitar|commite)\b", re.I),
    ),
    # "subir/sobe/suba/subas" = push em PT-BR (ex.: "commita e subas")
    (
        "push",
        re.compile(
            rf"{_NOT_AFTER_PREP}\b(?:push|pushe|force\s*push|sobe|subir|suba|subas|subo)\b",
            re.I,
        ),
        re.compile(r"\b(?:pushe|subas)\b|\be\s+(?:suba|sobe|subir)\b", re.I),
    ),
    (
        "merge",
        re.compile(rf"{_NOT_AFTER_PREP}\b(?:merge|mergi|mescle|mesclar)\b", re.I),
        re.compile(r"\b(?:mergi|mescle|mesclar)\b", re.I),
    ),
]
_DEPLOY_RE = re.compile(
    rf"{_NOT_AFTER_PREP}\b(?:deploy|publica|publicar|publique|release(?!\s+notes?))\b",
    re.I,
)


def _is_destructive_delete(normalized: str) -> bool:
    match = _DELETE_RE.search(normalized)
    if match is None:
        return False
    if re.search(rf"\b{_STRONG_DESTRUCTIVE}\b", match.group(0)):
        return True
    # "remova o projeto da sidebar": objeto fraco + contexto de UI = mudança de tela.
    return _UI_CHANGE.search(normalized) is None


def _detect_high_impact(normalized: str, *, verbs_only: bool) -> Intent | None:
    for intent, any_form, verb_form in _GIT_RULES:
        if (verb_form if verbs_only else any_form).search(normalized):
            return intent
    if _is_destructive_delete(normalized):
        return "delete"
    if not verbs_only and _DEPLOY_RE.search(normalized):
        return "deploy"
    return None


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
    r"\b(github|gitlab|bitbucket|remote|origin|repositorio|\brepo\b|git\s+push|"
    r"commit|commita|commitar|commite|pushe|merge|mergi|mesclar)\b",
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


# Feedback curto / confirmação humana — não é pedido de código.
_ACK_RE = re.compile(
    r"^\s*("
    r"ok|okay|valeu|obrigad[oa]|perfeito|show|beleza|blz|combinado|"
    r"entendi|certo|legal|massa|top|isso|isso\s+mesmo|pode\s+ser|"
    r"continua|segue|fechou|feito|"
    r"ficou\s+bom(?:\s+\w+){0,4}|"
    r"ta\s+bom|tá\s+bom|esta\s+bom|está\s+bom|"
    r"gostei|curti|aprovado"
    r")\.?\s*$",
    re.I,
)


def _is_ack(normalized: str) -> bool:
    tokens = re.findall(r"[a-z0-9]{2,}", normalized)
    if len(tokens) > 8:
        return False
    return bool(_ACK_RE.search(normalized))


def _detect_intent(utterance: str) -> tuple[Intent, float]:
    """
    Intenção por posição, não por lista de prioridade de palavras:
    1. ack e comandos diretos;
    2. verbo de mudança na abertura ("Corrija…", "Pode ajustar…") = implementação,
       e "porque/como/verifique/commit" depois dele são só contexto;
    3. pergunta só quando abre a frase (ou "?" final sem pedido de ação);
    4. git de alto impacto / delete destrutivo;
    5. revisão vs implementação: vence o verbo que aparece primeiro.
    Mesa de código: qualquer pedido acionável com projeto → implementação.
    """
    normalized = _normalize(utterance)

    # “Ficou bom”, “ok”, “valeu” → pergunta/conversa (não implement).
    if _is_ack(normalized):
        return "question", 0.9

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

    core = _lead_core(normalized)
    lead_change = bool(_LEAD_CHANGE.match(core))

    if _is_clear_question(normalized, core, lead_change):
        return "question", 0.85

    # Antes do push: "suba o projeto localmente" ≠ git push.
    if _RUN_PROJECT.search(normalized) and not _GIT_REMOTE_HINT.search(normalized):
        return "implement", 0.9

    # Alto impacto (gate). Com verbo de mudança na abertura só valem formas verbais.
    high_impact = _detect_high_impact(normalized, verbs_only=lead_change)
    if high_impact is not None:
        return high_impact, 0.9

    if lead_change:
        return "implement", 0.88

    # Correção + revisão na mesma frase → implementação.
    if _FIX_VERBS.search(normalized):
        return "implement", 0.85

    review = next(
        (
            m
            for m in _REVIEW_RE.finditer(normalized)
            if not _NEGATED_BEFORE.search(normalized[: m.start()])
        ),
        None,
    )
    change = _IMPLEMENT_RE.search(normalized)
    if review is not None and (change is None or review.start() <= change.start()):
        return "review", 0.85
    if change is not None:
        return "implement", 0.85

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
