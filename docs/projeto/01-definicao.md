# Problem Brief (máx. 1 página)

- **Usuários (específicos):**
  - Você (primeiro usuário): desenvolvedor que quer pedir revisão/implementação por voz sem abrir Cursor/Claude.
  - Desenvolvedores que alternam entre vários repositórios e querem um “controlador” único.
  - Tech managers / donos de PME tech que querem disparar tarefas de código sem entrar na IDE.
  - Entusiastas que testam o fluxo de config + pedido.

- **Quem mais toca no sistema:**
  - Você configura projetos, agentes e testa o fluxo.
  - (Futuro) o runtime Python/Nest que orquestra; no 1º ciclo a execução do agente pode ser stub.

- **O que precisam de fato (resultado):**
  - Pedir em linguagem natural (voz; texto como fallback) e ter o sistema **identificar o projeto certo + a intenção** (revisar, implementar, tirar dúvida).
  - Manter vários projetos cadastrados e referenciáveis pelo nome falado.
  - Entender o produto em uma landing clara antes de configurar.
  - **Confiança:** nunca executar no escuro — dúvida/baixo entendimento → pedir confirmação; ações de alto impacto → confirmação explícita sempre.

- **Como a solução deve ser de usar (experiência):**
  - Landing: uma composição que deixa óbvio “assistente de mesa por voz que controla agentes”.
  - Config: cadastrar/editar/listar projetos (nome amigável + identificador falável).
  - Pedido: **falar** (principal) → ver/ouvir o que foi entendido (projeto + ação) em poucos segundos, sem abrir IDE; digitar só se a voz falhar.
  - **Política de confirmação:**
    - Se o entendimento for incerto, incompleto ou ambíguo → status `needs_confirmation` (resumo do que entendeu + pergunta clara); **não** avança sozinho.
    - Ações de **alto impacto** (no mínimo: `commit`, `push`, `force push`, merge, delete de branch/arquivo, publish/deploy, alterar remotes/secrets) → sempre `needs_confirmation` com o comando/efeito resumido, mesmo com entendimento alto.
    - Só segue após confirmação explícita do usuário (voz ou UI: sim/não ou reformulação).
  - Falhas legíveis: projeto desconhecido, pedido ambíguo, serviço indisponível.

- **Restrições reais:**
  - Protótipo usável em dias.
  - Stack: Next.js (web), NestJS (API), Python (LLM/orquestração).
  - 1º ciclo = landing + configuração + **pedido por voz** + gates de confirmação (execução de agente pode ser stub).
  - Hardware (robô de mesa) só na fase seguinte à interface.
  - Uso inicial single-user / local-dev (auth completa pode ser mínima ou adiada se atrapalhar o prazo).

- **Escopo: entra / fora:**

  **Entra (1º ciclo)**
  - Landing de apresentação do produto.
  - CRUD mínimo de projetos (nome, slug/alias falável, metadados básicos).
  - Endpoint/fluxo de “pedido” com **voz como caminho principal** (Web Speech ou equivalente); texto como fallback.
  - Resposta estruturada: projeto + intenção + `source` + status (`accepted_stub` / `needs_confirmation` / `error`).
  - Gate de confirmação para baixa confiança/ambiguidade e para ações de alto impacto.
  - Landing com visão do robô de mesa (sem fabricar o device ainda).
  - Documentação do brief em `docs/projeto/`.

  **Fora (1º ciclo)**
  - Montagem do hardware/firmware (fase após a interface), app mobile, billing, multi-tenant.
  - Integração completa com Cursor/Claude como runtime (pode ser stub/mock).
  - Editor de código no produto; marketplace de agentes.
  - Contas/equipes avançadas, LGPD completa além do necessário para o protótipo.
  - Auto-execução de commit/push/deploy sem confirmação (proibido por desenho).

---

# Testes de aceite (5 a 7)

1. **Landing sem conta:** Um visitante abre a home e, em menos de 10 s, entende que o produto é um assistente por voz que controla agentes em vários projetos (sem precisar criar conta).
2. **Cadastrar projeto:** Em até 2 minutos, o usuário cadastra o projeto `dev-assistent` com um alias falável (ex.: “dev assistente”) e o vê na lista.
3. **Pedido por voz com projeto certo:** Dado o projeto cadastrado, quando o usuário **fala** “Faça uma revisão de código no projeto dev-assistent”, então em menos de 5 s a UI/API mostra intenção = revisão, projeto = `dev-assistent` e `source=voice` (execução pode ser stub).
4. **Dois projetos, sem confusão:** Com dois projetos cadastrados, um pedido que nomeia só um deles resolve para esse projeto; não atribui ao outro.
5. **Projeto inexistente:** Pedido citando projeto não cadastrado retorna erro claro (“projeto não encontrado”), sem crash e sem fingir sucesso.
6. **Dúvida / baixo entendimento → confirmação:** Pedido ambíguo, incompleto ou com baixa confiança (ex.: “revise o código”, áudio confuso, projeto mal enunciado) retorna `needs_confirmation` com o que foi entendido e pergunta clara; **não** escolhe projeto nem inicia ação no silêncio.
7. **Alto impacto → confirmação obrigatória:** Pedido explícito de alto impacto (ex.: “faça commit e push no projeto dev-assistent”) retorna `needs_confirmation` resumindo a ação; só após “sim”/confirmação explícita o status avança (no protótipo, para stub). Recusar ou ignorar deixa o pedido sem executar. O fluxo dos testes 2–7 completa-se só na web, sem abrir IDE.

---

## Premissas (contestáveis na aprovação)

- Voz é a funcionalidade principal do 1º ciclo; texto é fallback (mic negado / STT indisponível).
- Hardware tipo robô de mesa (ref. Eilik) é roadmap **depois** da interface; API já prevê `source=device`.
- Auth rica fica fora se atrasar o “usável”; single-user local basta para o protótipo.
- “Stub” = `accepted_stub` com projeto + intenção, sem alterar arquivos — e **nunca** antes dos gates de confirmação quando aplicáveis.
- Lista mínima de alto impacto: commit, push, force push, merge, delete, publish/deploy, remotes/secrets.
