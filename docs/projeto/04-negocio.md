# Etapa 4 — Negócio (one-pager)

## Proposta de valor

Pedir tarefas de código **por voz**, de um assistente de mesa (hoje na web; depois robô físico tipo Eilik), que **controla** agentes em vários projetos — sem abrir Cursor/Claude para o fluxo principal. Confiança por design: dúvida e alto impacto sempre pedem confirmação.

## Público e canal

| Camada | Quem | Como chega (inicial) |
|---|---|---|
| Beachhead | Você + devs próximos / early adopters | Demo local, vídeo curto, boca a boca |
| Expansão | Tech managers, PMEs tech, entusiastas | Landing + waitlist; conteúdo “desk voice coding” |
| Futuro | Compradores do robô de mesa | Mesma marca; hardware como upgrade do hábito já criado na web |

Canal principal do 1º ciclo: **produto usável + landing** (não ads pagos ainda).

## Modelo de receita ou ganho

**Agora (protótipo):** ganho = validar hábito (voz → pedido → confirmação) e reduzir atrito do seu próprio fluxo multi-projeto.

**Caminhos defensáveis depois (escolher com evidência):**
1. SaaS do controlador (projetos/agentes/voz na nuvem ou self-host).
2. Hardware premium (robô de mesa) + software incluso/assinatura.
3. Licença B2B para times (policies de alto impacto, audit log).

Não fechar preço neste ciclo; fechar **aprendizado**.

## Custos (ordem de grandeza — 1º ciclo)

| Item | Estimativa |
|---|---|
| Seu tempo | Dominante (dias de build + demos) |
| Infra local | ~R$ 0 (dev machine) |
| APIs LLM (se usar chave) | Baixo no protótipo; sobe com uso real |
| Domínio/hosting landing (opcional) | Baixo |
| Hardware (fase 2) | CapEx separado — **não** no orçamento deste ciclo |

## Métricas

- **North star:** nº de pedidos por voz **concluídos com sucesso** / semana (status final aceito após gates), por usuário ativo.
- **Apoio 1:** % de pedidos que exigiram `needs_confirmation` e foram confirmados vs rejeitados (calibra confiança).
- **Apoio 2:** tempo mediano fala→resposta estruturada (meta &lt; 5 s).
- **Apoio 3:** % de sessões em que o fallback texto foi necessário (mic/STT) — alto demais = problema de voz.

## Riscos

| Risco | Tipo | Mitigação |
|---|---|---|
| STT ruim / ruído → frustração | Produto | Confirmação + fallback texto; aliases faláveis |
| Executar alto impacto por engano | Legal/confiança | Gate obrigatório; lista de ações |
| Dependência de IDE/agentes externos | Dependência | Stub agora; contrato estável para plugar depois |
| Hardware atrasar ou encarecer | CapEx | Interface primeiro; device só com hábito validado |
| Concorrência (voz dentro do Claude/Cursor) | Mercado | Diferencial = **mesa/controlador multi-projeto** + (depois) físico |

## Critério para parar ou pivotar

Parar ou enxugar se, após 2–3 demos com usuários reais (além de você):
- ninguém completa um pedido por voz sem ajuda, **ou**
- a north star fica ~0 com uso honesto por 2 semanas, **ou**
- o valor percebido for só “mais um chat”, sem ganho vs abrir a IDE.

Pivotar (não abandonar cedo demais) se a voz falhar mas o **controlador multi-projeto por texto + confirmação** ainda reduzir atrito — aí manter núcleo e reforçar STT/hardware depois.

## Veredito desta etapa

Vale construir o protótipo de interface + voz: custo baixo, aprendizado alto, hardware desacoplado. Não há razão para parar agora; há razão para **não** gastar em robô antes da interface e do hábito de voz estarem sólidos.
