from app.interpreter import interpret
from app.models import InterpretRequest, ProjectRef

DEV = ProjectRef(
    slug="dev-assistent",
    name="dev-assistent",
    speakableAlias="dev assistente",
)
OTHER = ProjectRef(
    slug="outro-app",
    name="outro-app",
    speakableAlias="outro app",
)


def test_t3_review_on_named_project():
    result = interpret(
        InterpretRequest(
            utterance="Faça uma revisão de código no projeto dev-assistent",
            projects=[DEV],
            source="voice",
        )
    )
    assert result.projectSlug == "dev-assistent"
    assert result.intent == "review"
    assert result.status == "accepted_stub"
    assert result.source == "voice"


def test_verifique_is_review():
    result = interpret(
        InterpretRequest(
            utterance="Verifique as ultimas implementações",
            projects=[DEV],
            activeProjectSlug="dev-assistent",
        )
    )
    assert result.intent == "review"
    assert result.status == "accepted_stub"


def test_ack_is_question_not_implement():
    result = interpret(
        InterpretRequest(
            utterance="Ficou bom desse jeito",
            projects=[DEV],
            activeProjectSlug="dev-assistent",
            source="text",
        )
    )
    assert result.intent == "question"
    assert result.status == "accepted_stub"
    assert result.highImpact is False


def test_verifique_e_corrige_is_implement():
    for utterance in (
        "Verifica se o login funciona e corrige",
        "Revise o header e conserte o espaçamento",
    ):
        result = interpret(
            InterpretRequest(
                utterance=utterance,
                projects=[DEV],
                activeProjectSlug="dev-assistent",
            )
        )
        assert result.intent == "implement", utterance


def test_corrige_alone_is_implement():
    result = interpret(
        InterpretRequest(
            utterance="Corrige o bug do botão",
            projects=[DEV],
            activeProjectSlug="dev-assistent",
        )
    )
    assert result.intent == "implement"


def test_t4_two_projects_without_active_asks_confirmation():
    """Texto não escolhe projeto: sem ativo + 2 cadastros → confirmação."""
    result = interpret(
        InterpretRequest(
            utterance="Revise o projeto outro-app",
            projects=[DEV, OTHER],
        )
    )
    assert result.projectSlug is None
    assert result.status == "needs_confirmation"
    assert result.interpretationErrorCode == "missing_project"


def test_t5_named_unknown_with_single_catalog_uses_that_project():
    """Menção a nome inexistente no texto não vira erro se há 1 projeto."""
    result = interpret(
        InterpretRequest(
            utterance="Revise o projeto inexistente-xyz",
            projects=[DEV],
        )
    )
    assert result.projectSlug == "dev-assistent"
    assert result.status == "accepted_stub"
    assert result.intent == "review"


def test_t6_ambiguous_needs_confirmation():
    result = interpret(
        InterpretRequest(
            utterance="revise o código",
            projects=[DEV, OTHER],
        )
    )
    assert result.status == "needs_confirmation"
    assert result.confirmationPrompt
    assert result.risk in ("medium", "high")
    assert result.reason
    assert "dev-assistent" in result.alternatives
    assert "outro-app" in result.alternatives
    assert "Interpretei" in (result.confirmationPrompt or "")


def test_t7_high_impact_needs_confirmation():
    result = interpret(
        InterpretRequest(
            utterance="faça commit e push no projeto dev-assistent",
            projects=[DEV],
        )
    )
    assert result.highImpact is True
    assert result.status == "needs_confirmation"
    assert result.projectSlug == "dev-assistent"
    assert result.risk == "high"
    assert result.reason
    assert result.interpretedAction == "commit e push"
    assert len(result.alternatives) > 0
    assert result.interpretationErrorCode == "high_impact_gate"
    assert "commit e push" in (result.confirmationPrompt or "").lower() or (
        "Interpretei" in (result.confirmationPrompt or "")
    )


def test_commit_and_subas_is_high_impact():
    result = interpret(
        InterpretRequest(
            utterance="commita e subas as ultimas alterações",
            projects=[DEV],
            activeProjectSlug="dev-assistent",
        )
    )
    assert result.highImpact is True
    assert result.status == "needs_confirmation"
    assert result.alternatives
    assert "commit e push" in (result.confirmationPrompt or "").lower() or (
        "Interpretei" in (result.confirmationPrompt or "")
    )


def test_natural_phrasing_defaults_to_implement():
    """Mesa de código: pedido com conteúdo = implement, sem depender do verbo exato."""
    for utterance in (
        "xyzzy foobar no projeto",  # ruído ainda é enviado ao agente
        "Coloque um botão do github para https://github.com/example/repo",
        "Dê uma diferenciada no efeito de fundo também",
        "No botão do github contabilize as estrelas do projeto",
        "Troque o nome mesa por algum outro",
    ):
        result = interpret(
            InterpretRequest(
                utterance=utterance,
                projects=[DEV],
                activeProjectSlug="dev-assistent",
            )
        )
        assert result.intent == "implement", utterance
        assert result.status == "accepted_stub", utterance
        assert result.highImpact is False, utterance


def test_noise_without_signal_stays_unknown():
    result = interpret(
        InterpretRequest(
            utterance="??",
            projects=[DEV],
            activeProjectSlug="dev-assistent",
        )
    )
    assert result.status == "needs_confirmation"
    assert result.intent == "unknown"
    assert "review" in result.alternatives
    assert "implement" in result.alternatives


def test_confidence_threshold_env_override(monkeypatch):
    import app.interpreter as interpreter_mod

    monkeypatch.setenv("ORCH_CONFIDENCE_THRESHOLD", "0.99")
    monkeypatch.setattr(interpreter_mod, "CONFIDENCE_THRESHOLD", 0.99)
    result = interpret(
        InterpretRequest(
            utterance="revise o projeto dev-assistent",
            projects=[DEV],
        )
    )
    # Com limiar alto, mesmo review claro pode pedir confirmação por confiança.
    assert result.status in ("needs_confirmation", "accepted_stub")
    if result.status == "needs_confirmation":
        assert result.confidence < 0.99


def test_b1_empty_utterance():
    result = interpret(InterpretRequest(utterance="   ", projects=[DEV]))
    assert result.status == "error"
    assert result.message == "Solicitação vazia"
    assert result.interpretationErrorCode == "empty_utterance"


def test_sticky_active_project_without_naming():
    result = interpret(
        InterpretRequest(
            utterance="Remova a informação de Mesa de Solicitações do header",
            projects=[DEV, OTHER],
            activeProjectSlug="dev-assistent",
            source="text",
        )
    )
    assert result.projectSlug == "dev-assistent"
    assert result.intent == "implement"
    assert result.status == "accepted_stub"
    assert result.highImpact is False


def test_run_project_locally_uses_sticky_not_unknown_project():
    """“Roda o projeto localmente” não trata “localmente” como nome de projeto."""
    result = interpret(
        InterpretRequest(
            utterance="Roda o projeto localmente",
            projects=[DEV, OTHER],
            activeProjectSlug="dev-assistent",
            source="text",
        )
    )
    assert result.status != "error"
    assert result.interpretationErrorCode != "unknown_project"
    assert result.projectSlug == "dev-assistent"
    assert result.intent == "implement"
    assert result.status == "accepted_stub"


def test_suba_projeto_localmente_is_run_not_push():
    """“Suba o projeto localmente” = levantar o app; sticky do projeto ativo."""
    result = interpret(
        InterpretRequest(
            utterance="Suba o projeto localmente",
            projects=[DEV, OTHER],
            activeProjectSlug="dev-assistent",
            source="text",
        )
    )
    assert result.interpretationErrorCode != "unknown_project"
    assert result.message != "Projeto não encontrado"
    assert result.projectSlug == "dev-assistent"
    assert result.intent == "implement"
    assert result.highImpact is False
    assert result.status == "accepted_stub"


def test_suba_alteracoes_still_push():
    result = interpret(
        InterpretRequest(
            utterance="Suba as ultimas alteracoes",
            projects=[DEV],
            activeProjectSlug="dev-assistent",
            source="text",
        )
    )
    assert result.intent == "push"
    assert result.highImpact is True


def test_sticky_active_with_empty_catalog_asks_to_recadastrar():
    result = interpret(
        InterpretRequest(
            utterance="Commita as ultimas alterações",
            projects=[],
            activeProjectSlug="dev-assistent",
            source="text",
        )
    )
    assert result.projectSlug is None
    assert result.status == "needs_confirmation"
    assert result.intent == "commit"
    assert "catálogo" in (result.message or "").lower() or "cadastr" in (
        result.confirmationPrompt or ""
    ).lower()


def test_single_project_used_when_unnamed():
    result = interpret(
        InterpretRequest(
            utterance="adicione um botão no header",
            projects=[DEV],
        )
    )
    assert result.projectSlug == "dev-assistent"
    assert result.intent == "implement"
    assert result.status == "accepted_stub"


def test_ui_clear_composer_is_implement_not_delete():
    result = interpret(
        InterpretRequest(
            utterance=(
                "O chat deve apagar o que foi escrito quando eu clicar "
                "em enviar solicitação, e também o enviar solicitação pode ser enviado com Enter"
            ),
            projects=[DEV],
            activeProjectSlug="dev-assistent",
        )
    )
    assert result.intent == "implement"
    assert result.highImpact is False
    assert result.status == "accepted_stub"
    assert result.projectSlug == "dev-assistent"


def test_delete_file_still_high_impact():
    result = interpret(
        InterpretRequest(
            utterance="apague o arquivo secrets.env do projeto dev-assistent",
            projects=[DEV],
        )
    )
    assert result.intent == "delete"
    assert result.highImpact is True
    assert result.status == "needs_confirmation"


def test_generic_projeto_e_sessao_uses_sticky():
    result = interpret(
        InterpretRequest(
            utterance=(
                "Precisamos informar na query de qual projeto e sessão se trata "
                "para não perder a rota"
            ),
            projects=[DEV, OTHER],
            activeProjectSlug="dev-assistent",
            source="voice",
        )
    )
    assert result.status != "error"
    assert result.projectSlug == "dev-assistent"
    assert result.message != "Projeto não encontrado"


def test_estende_is_implement_with_sticky():
    result = interpret(
        InterpretRequest(
            utterance=(
                "Estende POST /orders e GET /orders para projeto e workSessionId "
                "explícitos, sem depender só da sessão global"
            ),
            projects=[DEV, OTHER],
            activeProjectSlug="dev-assistent",
            source="text",
        )
    )
    assert result.intent == "implement"
    assert result.projectSlug == "dev-assistent"
    assert result.status == "accepted_stub"


def test_textarea_never_switches_active_project():
    """Menção a outro slug/arquivo no texto não troca o projeto ativo."""
    loja = ProjectRef(slug="loja", name="loja", speakableAlias="loja")
    ticket = ProjectRef(
        slug="ticket-web",
        name="ticket-web",
        speakableAlias="ticket web",
    )
    result = interpret(
        InterpretRequest(
            utterance=(
                "Implemente o P17 do loja.md: corrija os documentos desatualizados"
            ),
            projects=[ticket, loja],
            activeProjectSlug="ticket-web",
            source="text",
        )
    )
    assert result.projectSlug == "ticket-web"
    assert result.intent == "implement"
    assert result.status == "accepted_stub"


def test_textarea_ignores_explicit_other_project_name():
    result = interpret(
        InterpretRequest(
            utterance="Revise o projeto outro-app",
            projects=[DEV, OTHER],
            activeProjectSlug="dev-assistent",
            source="voice",
        )
    )
    assert result.projectSlug == "dev-assistent"
    assert result.intent == "review"
    assert result.status == "accepted_stub"


def test_causal_porque_bug_report_is_implement_not_question():
    """'está X porque Y' é relato de bug, não consulta (falso positivo histórico)."""
    result = interpret(
        InterpretRequest(
            utterance=(
                "O mascote na seção hero mobile está cobrindo os botões porque, "
                "no navegador, o footer nativo acaba empurrando ele pra cima."
            ),
            projects=[DEV],
            activeProjectSlug="dev-assistent",
        )
    )
    assert result.intent == "implement"
    assert result.highImpact is False
    assert result.status == "accepted_stub"


def test_desired_ui_behavior_is_implement():
    result = interpret(
        InterpretRequest(
            utterance=(
                "O botão baixar do header também é fixo apenas para windows, "
                "quando clicar no botão exiba um drop com as opções para download"
            ),
            projects=[DEV],
            activeProjectSlug="dev-assistent",
        )
    )
    assert result.intent == "implement"
    assert result.status == "accepted_stub"


def test_problem_statement_without_verb_is_implement():
    for utterance in (
        "o header está quebrado no mobile",
        "nao funciona o login",
        "o mascote cobre os botoes no mobile",
    ):
        result = interpret(
            InterpretRequest(
                utterance=utterance,
                projects=[DEV],
                activeProjectSlug="dev-assistent",
            )
        )
        assert result.intent == "implement", utterance
        assert result.highImpact is False, utterance


def test_need_statement_is_implement():
    result = interpret(
        InterpretRequest(
            utterance=(
                "Precisamos informar na query de qual projeto e sessão se trata "
                "para não perder a rota"
            ),
            projects=[DEV, OTHER],
            activeProjectSlug="dev-assistent",
        )
    )
    assert result.intent == "implement"
    assert result.projectSlug == "dev-assistent"
    assert result.status == "accepted_stub"


def test_real_questions_stay_question():
    for utterance in (
        "como funciona o auth?",
        "me explica como o routing funciona",
        "porque o deploy falhou?",
        "o que significa esse erro?",
    ):
        result = interpret(
            InterpretRequest(
                utterance=utterance,
                projects=[DEV],
                activeProjectSlug="dev-assistent",
            )
        )
        assert result.intent == "question", utterance
        assert result.highImpact is False, utterance


def test_question_about_deploy_is_not_high_impact():
    result = interpret(
        InterpretRequest(
            utterance="porque o deploy falhou?",
            projects=[DEV],
            activeProjectSlug="dev-assistent",
        )
    )
    assert result.intent == "question"
    assert result.highImpact is False
    assert result.status == "accepted_stub"
    assert result.interpretationErrorCode is None


def _intent(utterance: str) -> str:
    return interpret(
        InterpretRequest(
            utterance=utterance,
            projects=[DEV],
            activeProjectSlug="dev-assistent",
        )
    ).intent


def test_leading_change_verb_beats_question_phrase_and_git_nouns():
    for utterance in (
        "Corrija o botão porque o layout quebra",
        "Corrija o fluxo de commit no header",
        "Implemente o deploy automático",
        "Crie o botão de publicar no header",
        "Pode corrigir o header?",
        "Adicione um botão e depois revise",
        "Não precisa verificar, apenas crie o botão",
    ):
        assert _intent(utterance) == "implement", utterance


def test_weak_delete_object_in_ui_context_is_implement():
    for utterance in (
        "Remova o projeto antigo da sidebar",
        "Remova o repositório da lista do menu",
    ):
        assert _intent(utterance) == "implement", utterance


def test_position_decides_review_vs_implement_and_git_verbs_still_gate():
    assert _intent("Revise o código e crie um relatório") == "review"
    assert _intent("Corrija o bug e commita") == "commit"
    assert _intent("Ajuste o header e suba") == "push"
    assert _intent("Apague a pasta dist") == "delete"
    assert _intent("o fluxo de commit está quebrado no header") == "implement"
