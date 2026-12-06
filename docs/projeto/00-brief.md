# Builder Brief

- **Nome provisório:** Dev Assistant (assistente de mesa por voz)
- **Ideia em uma frase:** Assistente de mesa por voz que controla agentes de código em vários projetos, sem o usuário abrir Cursor, Claude ou outra IDE.
- **Quem sente a dor:** Você (primeiro usuário), desenvolvedores, tech managers, pequenas empresas e entusiastas que querem pedir tarefas de código por voz e acompanhar o resultado.
- **Situação atual (como resolvem hoje):** Entrar em IDE/chat (Cursor, Claude, etc.), digitar ou acionar voz lá dentro; não há um “controlador de mesa” físico/sempre disponível que orquestre agentes em vários projetos.
- **Valores (o que importa e o que é inaceitável):**
  - Importa: comando por voz → ação real em um projeto; sensação de “mesa/controlador”, não de mais um chat web; configuração clara de projetos e agentes; ciclo curto até algo usável.
  - Inaceitável no 1º ciclo: obrigar o usuário a abrir a IDE para o fluxo principal; tratar voz como “opcional depois”; avançar com pedido ambíguo sem confirmação; executar alto impacto sem confirmação; montar hardware antes da interface estar pronta.
- **Restrições:**
  - Prazo: protótipo usável em dias.
  - Stack: LLM/orquestração em Python; APIs em Node.js + NestJS; web em Next.js (landing + configuração + pedido por voz).
  - 1º ciclo = **interface completa com voz**; hardware físico na fase seguinte.
- **Contexto que a IA precisa saber:**
  - O assistente é o **controlador**: o usuário **fala** pedidos; texto é só fallback.
  - Vários projetos separados, cada um com seus agentes/configurações.
  - Visão: robô assistente de mesa (referência tipo Eilik) conectado depois; mesmo contrato de pedidos da API.
- **Fora de escopo (1º ciclo):**
  - Montagem do hardware / firmware (planejado **depois** da interface).
  - App mobile nativo.
  - Integração completa com todas as IDEs.
  - Marketplace de agentes, billing, multi-tenant enterprise.
  - Substituir Cursor/Claude como ambiente de edição completo.
- **"Bom o suficiente" no 1º ciclo:**
  - Landing (voz + visão do robô de mesa).
  - Config de projetos.
  - Pedido **por voz** com reconhecimento de projeto + intenção + gates de confirmação (execução de agente pode ser stub).
  - Texto apenas se mic/STT falhar.

## Mapa 4D (tarefas e preocupações)

| Item | Delegação | Descrição | Discernimento | Diligência |
|---|---|---|---|---|
| Ideia e prioridade do protótipo | Usuário decide o que entra em “dias” | Brief + escopo web | Usuário aprova portões | — |
| Landing + copy | IA propõe; usuário aprova tom | Mensagem clara “controlador por voz” | Usuário julga se vende a ideia | — |
| Config de projetos/agentes | IA implementa UI/API | Modelo: projeto, nome, path/repo, agente | Usuário valida se dá para operar vários projetos | — |
| Captura de voz → intenção | IA implementa cedo (funcionalidade principal) | Contrato Order + source=voice | Usuário testa fala natural + confirmações | Mic, ambiguidade, alto impacto |
| Orquestração Python / Nest | IA desenha e implementa fatias | Spec na Etapa 3 | Usuário contesta o que não cabe no prazo | Segredos, auth mínima |
| Hardware (robô de mesa) | Fase após interface | Mesmo contrato de Order; source=device | Usuário decide quando montar | — |

**Competência mais frequente neste ciclo:** Descrição (deixar claro o que o controlador faz) + Delegação (IA implementa fatias; usuário julga e decide o que é “usável em dias”).
