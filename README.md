# InvestDash — Plataforma Completa de Consolidação de Investimentos, Análise Fundamentalista & IA

Aplicativo web full-stack para gestão de patrimônio multi-ativos (**B3, Exterior, Renda Fixa, Tesouro Direto e Cripto**), análise fundamentalista com séries históricas (12T ITR, 5A DFP e LTM), rebalanceamento inteligente (**Smart Aporte** em 3 níveis), controle de reserva de emergência, apuração de **IRPF**, inteligência financeira integrada via **Google Gemini** (`@google/genai` server-side) e **Copiloto Financeiro Global** com Streaming SSE e Function Calling.

## Stack Tecnológica

- **Frontend:** React 19 + TypeScript + Vite 6 + Tailwind CSS v4 + Lucide React + Recharts + React Markdown (`remark-gfm`) + SheetJS (`xlsx`) + PapaParse
- **Backend:** Node.js + Express (`server.ts` com `tsx` + `vite.middlewares` em dev e bundle `esbuild` em produção na porta `3000`)
- **Banco de Dados & Auth:** Firebase Authentication (Google Sign-In) + Cloud Firestore (`experimentalAutoDetectLongPolling: true`) com fallback automático em **Modo Demonstração Local** quando variáveis Firebase não estão definidas
- **Dados de Mercado:** `yahoo-finance2`, API do Banco Central do Brasil (CDI, Selic, IPCA) e Tesouro Transparente
- **IA Server-Side:** `@google/genai` (`gemini-4-hydrogen` com `ThinkingLevel.MEDIUM` e `responseSchema` tipado + fallback determinístico)
- **PWA:** `manifest.webmanifest`, ícones dedicados e Service Worker Network-First (`/sw.js`)

## Como Executar

```bash
# 1. Instalar dependências
npm install

# 2. Configurar variáveis de ambiente (opcional — funciona em Modo Demo sem chaves)
cp .env.example .env

# 3. Ambiente de desenvolvimento (porta 3000)
npm run dev

# 4. Build e execução de produção
npm run build
npm start
```

## Deploy Externo no Render (Acesso Remoto de Qualquer Dispositivo)

O repositório inclui o blueprint [`render.yaml`](./render.yaml) configurado com `autoDeploy: true` na branch `main`:

1. Acesse **Render → New → Blueprint** ou clique diretamente em:
   `https://render.com/deploy?repo=https://github.com/raphaeltessarolo/Plataforma-de-investimentos`
2. Conecte o repositório `raphaeltessarolo/Plataforma-de-investimentos`.
3. Preencha as variáveis opcionais (`GEMINI_API_KEY` e `VITE_FIREBASE_*`) — se deixadas em branco, o app sobe em **Modo Demonstração Local**.
4. Clique em **Apply**. A cada novo push na branch `main` do GitHub, o Render fará o deploy automático.


## Módulos & Evoluções

1. **Dashboard Patrimonial** — Patrimônio consolidado (BRL + USD), rentabilidade TWR (30D, Mês, Ano, 12M, Global), toggle de proventos e distribuição por corretora.
2. **Comparativo Setorial & Screener** — Ingestão sob demanda de qualquer ticker B3 (12T + 5A + LTM), upload de Release PDF com extração IA, benchmarks setoriais, modo didático, glossário e análise IA em 2 níveis (Macro e Micro).
3. **Análise IA (Gemini)** — Auditoria da carteira com score de saúde, Chat Consultor e Análise Fundamentalista individual.
4. **Distribuição Setorial** — Classificação automática + edição manual por ativo.
5. **Meus Ativos & Radar** — Visão unificada com gaveta lateral (`AssetSlideOver`) e cadastro multi-ativos (`AddAssetModal`).
6. **Corretoras** — CRUD completo com custódia consolidada.
7. **Transações** — Compras/vendas, preço médio, edição inline e importação em lote Excel/CSV (B3/CEI).
8. **Dividendos** — Histórico, agenda futura com contagem regressiva, gráfico mensal e captura automática.
9. **Reserva de Emergência** — Receitas planejadas, despesas recorrentes com duplicação inteligente e previsão mensal de fluxo de caixa.
10. **Smart Aporte** — Rebalanceamento Macro/Meso/Micro, Preço Teto, filtro *"Apenas abaixo do teto"* e Parecer IA pré-aporte.
11. **Radar Graham & Bazin** — Preço Justo (Graham) e Preço Teto (Bazin 6%) com base 1A e 5A.
12. **Imposto de Renda (IRPF)** — Posição em 31/12 por ano-calendário e apuração mensal de lucro/prejuízo realizado.
13. **Configurações** — Câmbio automático/manual, backup/restauração Excel e JSON e sincronização PWA.
14. **Copiloto Financeiro Global (Novo)** — Botão flutuante persistente em todas as telas, consciência de contexto em tempo real, Function Calling (`get_live_quote`, `get_company_statements`, `query_screener`, `analyze_portfolio_positions`, `simulate_smart_aporte`), SSE Streaming e histórico salvo em `users/{userId}/chat_sessions`.
