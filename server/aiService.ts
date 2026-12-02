import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import type { Response } from 'express';
import { fetchSingleQuote } from './marketService.js';
import {
  getLiveCompanyBundle,
  getOrIngestCompanyBundle,
  queryLiveScreener,
} from './statementsService.js';
import { parseSinacorNotaCorretagemText } from './sinacorParser.js';

const PRIMARY_MODEL = process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash';
const FALLBACK_MODEL = 'gemini-2.5-flash';
const STATIC_FALLBACK_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-flash-latest',
  'gemini-2.5-pro',
];

let cachedWorkingModel: string | null = null;
const unavailableModels = new Set<string>();
let discoveredModelsCache: { models: string[]; ts: number } | null = null;
const DISCOVERY_TTL_MS = 30 * 60 * 1000;

function getClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({ apiKey });
}

function extractReadableAiError(err: any): string {
  const raw = String(err?.message || err || '').trim();
  if (!raw) return 'Erro desconhecido ao comunicar com a API do Gemini.';
  try {
    const start = raw.indexOf('{');
    if (start >= 0) {
      const parsed = JSON.parse(raw.slice(start));
      if (parsed?.error?.message) return String(parsed.error.message);
    }
  } catch {
    // keep raw
  }
  return raw;
}

function scoreDiscoveredGeminiModel(modelId: string): number {
  const id = modelId.toLowerCase();
  const verMatch = id.match(/gemini-(\d+)(?:\.(\d+))?/);
  const major = verMatch ? Number(verMatch[1]) : 0;
  const minor = verMatch && verMatch[2] ? Number(verMatch[2]) : 0;

  // Strongly prefer Free-Tier-friendly Flash & Flash-Lite models over paid-only Pro / experimental codenames
  let score = 0;
  if (id.includes('flash-lite')) score += 520;
  else if (id.includes('flash')) score += 550;
  else if (id.includes('pro')) score += 200;
  else score += 100; // codename / experimental models (e.g. gemini-4-neon often have limit: 0 on Free Tier)

  score += major * 20 + minor * 2;
  if (id.includes('latest')) score += 15;
  if (id.includes('preview') || id.includes('exp')) score -= 12;
  return score;
}

async function discoverAvailableGeminiModels(ai: GoogleGenAI): Promise<string[]> {
  if (discoveredModelsCache && Date.now() - discoveredModelsCache.ts < DISCOVERY_TTL_MS) {
    return discoveredModelsCache.models.filter((m) => !unavailableModels.has(m));
  }
  try {
    const pager = await ai.models.list({ config: { pageSize: 100 } });
    const found: string[] = [];
    let count = 0;
    for await (const m of pager) {
      count += 1;
      if (count > 150) break;
      const rawName = String((m as any)?.name || '');
      const id = rawName.replace(/^models\//, '').trim();
      if (!id || !id.toLowerCase().startsWith('gemini-')) continue;
      if (/(embedding|imagen|veo|tts|audio|live|aqa|robotics|computer-use|deep-research|learnlm|gemma)/i.test(id)) {
        continue;
      }
      const actions = (m as any)?.supportedActions;
      if (Array.isArray(actions) && actions.length > 0 && !actions.includes('generateContent')) {
        continue;
      }
      found.push(id);
    }
    const sorted = Array.from(new Set(found)).sort(
      (a, b) => scoreDiscoveredGeminiModel(b) - scoreDiscoveredGeminiModel(a)
    );
    discoveredModelsCache = { models: sorted, ts: Date.now() };
    return sorted.filter((m) => !unavailableModels.has(m));
  } catch {
    return [];
  }
}

function getInitialCandidateModels(): string[] {
  return Array.from(
    new Set(
      [cachedWorkingModel, ...STATIC_FALLBACK_MODELS, PRIMARY_MODEL].filter(
        (m): m is string => Boolean(m && m.trim() && !unavailableModels.has(m))
      )
    )
  );
}

async function generateWithFallback(params: {
  contents: any;
  systemInstruction?: string;
  responseSchema?: any;
  useThinking?: boolean;
}) {
  const ai = getClient();
  if (!ai) return null;

  const tried = new Set<string>();
  const tryModels = async (models: string[]) => {
    for (const model of models) {
      if (tried.has(model) || unavailableModels.has(model)) continue;
      tried.add(model);

      const attemptConfigs: any[] = [];
      const baseConfig: any = {};
      if (params.systemInstruction) baseConfig.systemInstruction = params.systemInstruction;
      if (params.responseSchema) {
        baseConfig.responseMimeType = 'application/json';
        baseConfig.responseSchema = params.responseSchema;
      }
      if (params.useThinking) {
        attemptConfigs.push({ ...baseConfig, thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM } });
      }
      attemptConfigs.push(baseConfig);

      for (const config of attemptConfigs) {
        try {
          const response = await ai.models.generateContent({
            model,
            contents: params.contents,
            config,
          });
          const text = response.text;
          if (text) {
            cachedWorkingModel = model;
            return { text, modelUsed: model };
          }
        } catch (err: any) {
          const msg = extractReadableAiError(err);
          if (/not found|no longer available|404|limit:\s*0/i.test(msg)) {
            unavailableModels.add(model);
            break;
          }
          if (/quota|429|rate.?limit/i.test(msg)) break;
        }
      }
    }
    return null;
  };

  const firstPass = await tryModels(getInitialCandidateModels());
  if (firstPass) return firstPass;

  const discovered = await discoverAvailableGeminiModels(ai);
  if (discovered.length > 0) {
    return tryModels(discovered.slice(0, 8));
  }
  return null;
}

// 1. Portfolio Audit (/api/ai/portfolio-audit)
export async function runPortfolioAudit(portfolioContext: any) {
  const schema = {
    type: Type.OBJECT,
    properties: {
      healthScore: { type: Type.NUMBER },
      summary: { type: Type.STRING },
      subscores: {
        type: Type.OBJECT,
        properties: {
          diversification: { type: Type.NUMBER },
          risk: { type: Type.NUMBER },
          income: { type: Type.NUMBER },
          alignment: { type: Type.NUMBER },
        },
        required: ['diversification', 'risk', 'income', 'alignment'],
      },
      strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
      risks: { type: Type.ARRAY, items: { type: Type.STRING } },
      actionPlan: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            priority: { type: Type.STRING },
            title: { type: Type.STRING },
            detail: { type: Type.STRING },
          },
          required: ['priority', 'title', 'detail'],
        },
      },
    },
    required: ['healthScore', 'summary', 'subscores', 'strengths', 'risks', 'actionPlan'],
  };

  const aiResp = await generateWithFallback({
    systemInstruction:
      'Você é um CIO e planejador financeiro CFP/CFA especializado no mercado brasileiro e global. Audite a carteira com rigor quantitativo em português do Brasil.',
    contents: `Audite esta carteira de investimentos e retorne o diagnóstico estruturado:\n${JSON.stringify(portfolioContext)}`,
    responseSchema: schema,
    useThinking: true,
  });

  if (aiResp) {
    try {
      return { ...JSON.parse(aiResp.text), modelUsed: aiResp.modelUsed };
    } catch {
      // fall through
    }
  }

  // Deterministic quantitative audit fallback
  const positions: any[] = portfolioContext?.positions || [];
  const total = Number(portfolioContext?.totalNetWorthBRL || 0);
  const categories = Object.keys(portfolioContext?.categoryTotals || {}).filter(
    (k) => (portfolioContext?.categoryTotals?.[k] || 0) > 0
  );
  const maxWeight = positions.reduce((m, p) => Math.max(m, Number(p.weightPercent || 0)), 0);
  const usdShare = total > 0 ? ((portfolioContext?.totalUSDAssetsValueBRL || 0) / total) * 100 : 0;
  const reserveShare = total > 0 ? ((portfolioContext?.emergencyReserveBRL || 0) / total) * 100 : 0;
  const divTotal = Number(portfolioContext?.totalDividendsBRL || 0);

  const diversification = Math.min(96, Math.round(45 + categories.length * 8 - Math.max(0, maxWeight - 18) * 1.4));
  const risk = Math.min(95, Math.round(62 + Math.min(18, reserveShare * 1.5) + Math.min(15, usdShare * 0.7)));
  const income = Math.min(94, Math.round(58 + (divTotal > 0 ? 22 : 0) + (categories.includes('FIIs') ? 10 : 0)));
  const alignment = Math.min(95, Math.round(74 + (positions.length >= 6 ? 12 : 0)));
  const healthScore = Math.round((diversification + risk + income + alignment) / 4);

  return {
    healthScore,
    summary: `Carteira consolidada em R$ ${total.toLocaleString('pt-BR', { maximumFractionDigits: 0 })} distribuída em ${categories.length} classes de ativos e ${positions.length} posições. Exposição internacional de ${usdShare.toFixed(1)}% e reserva de liquidez de ${reserveShare.toFixed(1)}%.`,
    subscores: { diversification, risk, income, alignment },
    strengths: [
      `Diversificação multi-ativos abrangendo ${categories.join(', ') || 'múltiplas classes'}.`,
      usdShare >= 12
        ? `Proteção cambial consistente (${usdShare.toFixed(1)}% alocado em ativos dolarizados).`
        : 'Base doméstica sólida com potencial de geração de caixa em reais.',
      reserveShare >= 6
        ? `Reserva de emergência estruturada (${reserveShare.toFixed(1)}% do patrimônio), reduzindo risco de resgate forçado.`
        : 'Alocação focada em crescimento de longo prazo.',
    ],
    risks: [
      maxWeight > 18
        ? `Concentração relevante na maior posição (${maxWeight.toFixed(1)}% do patrimônio total).`
        : 'Monitorar correlação setorial entre bancos e fundos imobiliários de papel em ciclos de juros.',
      usdShare < 15
        ? `Exposição internacional (${usdShare.toFixed(1)}%) abaixo da faixa recomendada de 15% a 25% para proteção de poder de compra.`
        : 'Risco cambial de curto prazo nos ativos em USD requer disciplina de aportes periódicos.',
      reserveShare < 8
        ? 'Reserva de emergência abaixo de 8% do patrimônio; avalie reforçar liquidez diária.'
        : 'Reinvestimento contínuo dos proventos essencial para manter o efeito bola de neve.',
    ],
    actionPlan: [
      {
        priority: 'alta',
        title: 'Direcionar próximos aportes pelo Smart Aporte',
        detail: 'Priorize ativos abaixo do Preço Teto nas classes mais defasadas frente à meta Macro para reequilibrar sem pagar IR de venda.',
      },
      {
        priority: 'media',
        title: 'Revisar concentração setorial e preço teto',
        detail: 'Atualize o Preço Teto (Bazin/Graham) dos papéis de renda variável trimestralmente após divulgação dos resultados (ITR).',
      },
      {
        priority: 'baixa',
        title: 'Automatizar acompanhamento de proventos',
        detail: 'Mantenha o fluxo de dividendos e rendimentos de FIIs reinvestidos mensalmente nas subcarteiras com maior margem de segurança.',
      },
    ],
    modelUsed: 'deterministic-fallback',
  };
}

// 2. Advisor Chat (/api/ai/chat)
export async function runAdvisorChat(messages: Array<{ role: string; content: string }>, portfolioContext: any) {
  const lastUserMsg = messages[messages.length - 1]?.content || '';
  const aiResp = await generateWithFallback({
    systemInstruction: `Você é o Consultor Financeiro Sênior do InvestDash. Responda de forma objetiva, clara e fundamentada em português do Brasil usando Markdown. Use os dados reais da carteira do usuário abaixo:\n${JSON.stringify(portfolioContext)}`,
    contents: messages.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    })),
    useThinking: true,
  });

  if (aiResp) {
    return { reply: aiResp.text, modelUsed: aiResp.modelUsed };
  }

  const total = Number(portfolioContext?.totalNetWorthBRL || 0);
  const posList: any[] = portfolioContext?.positions || [];
  const top3 = posList.slice(0, 3).map((p) => `**${p.ticker}** (${Number(p.weightPercent || 0).toFixed(1)}%)`).join(', ');

  return {
    reply: `### Análise Consultiva — InvestDash\n\nCom base na sua carteira consolidada de **R$ ${total.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}** (${posList.length} posições ativas, lideradas por ${top3 || 'seus ativos principais'}):\n\n- **Sobre sua pergunta** (*"${lastUserMsg}"*): mantenha a disciplina de alocação pelas metas Macro/Meso/Micro no **Smart Aporte**, priorizando ativos com margem de segurança abaixo do preço teto.\n- **Gestão de Risco**: acompanhe a exposição internacional (${((Number(portfolioContext?.totalUSDAssetsValueBRL || 0) / Math.max(1, total)) * 100).toFixed(1)}%) e garanta que sua reserva de emergência cubra ao menos 6 meses de despesas planejadas.\n\n> *Dica: configure \`GEMINI_API_KEY\` no backend para habilitar respostas generativas completas do modelo \`${PRIMARY_MODEL}\`.*`,
    modelUsed: 'deterministic-fallback',
  };
}

// 3. Individual Asset Analysis (/api/ai/asset-analysis)
export async function runAssetAnalysis(ticker: string, fundamentals: any, statementBundle?: any) {
  const aiResp = await generateWithFallback({
    systemInstruction:
      'Você é um analista CNPI/CFA fundamentalista. Gere um parecer estruturado em Markdown (Valuation Graham & Bazin, Qualidade/Rentabilidade, Endividamento, Pontos de Atenção e Conclusão) em português do Brasil.',
    contents: `Analise o ativo ${ticker} com os dados abaixo:\nFundamentos: ${JSON.stringify(fundamentals)}\nDemonstrativos LTM: ${JSON.stringify(statementBundle?.ltm?.multiples || {})}`,
    useThinking: true,
  });

  if (aiResp) {
    return { analysis: aiResp.text, modelUsed: aiResp.modelUsed };
  }

  const price = Number(fundamentals?.price || 0);
  const graham = Number(fundamentals?.grahamPrice || 0);
  const bazin = Number(fundamentals?.bazinPrice || 0);
  const grahamMargin = price > 0 && graham > 0 ? ((graham / price - 1) * 100).toFixed(1) : '0.0';
  const bazinMargin = price > 0 && bazin > 0 ? ((bazin / price - 1) * 100).toFixed(1) : '0.0';

  return {
    analysis: `### Parecer Fundamentalista — ${ticker} (${fundamentals?.name || ticker})

| Indicador | Atual | Referência |
| :--- | :---: | :---: |
| **Cotação** | R$ ${price.toFixed(2)} | P/L ${fundamentals?.pe || '—'}x · P/VP ${fundamentals?.pvp || '—'}x |
| **Preço Justo (Graham)** | R$ ${graham.toFixed(2)} | Margem: **${grahamMargin}%** |
| **Preço Teto (Bazin 6%)** | R$ ${bazin.toFixed(2)} | Margem: **${bazinMargin}%** |
| **ROE / ROIC** | ${fundamentals?.roe || '—'}% / ${fundamentals?.roic || '—'}% | DY: ${fundamentals?.dividendYield || '—'}% |
| **Dív. Líq. / EBITDA** | ${fundamentals?.netDebtEbitda ?? '—'}x | Margem Líq.: ${fundamentals?.netMargin || '—'}% |

#### 1. Qualidade e Rentabilidade
A companhia apresenta ROE de **${fundamentals?.roe || 0}%** e margem líquida de **${fundamentals?.netMargin || 0}%**, demonstrando ${(fundamentals?.roe || 0) >= 15 ? 'forte capacidade de geração de retorno sobre o capital próprio' : 'rentabilidade moderada que merece comparação com os pares setoriais'}.

#### 2. Valuation (Graham & Bazin)
- Pelo critério de **Benjamin Graham** ($\\sqrt{22,5 \\times LPA \\times VPA}$), o papel negocia ${Number(grahamMargin) >= 0 ? `com **desconto de ${grahamMargin}%**` : `com **prêmio de ${Math.abs(Number(grahamMargin))}%**`} em relação ao valor intrínseco.
- Pelo critério de **Décio Bazin** (6% DY mínimo), o preço teto é **R$ ${bazin.toFixed(2)}** (${Number(bazinMargin) >= 0 ? 'elegível para carteira previdenciária' : 'exige crescimento de proventos ou correção de preço para atingir 6% de yield'}).

#### 3. Pontos de Atenção
- Monitore a alavancagem (**${fundamentals?.netDebtEbitda ?? 0}x EBITDA**) e a sustentabilidade do payout nos próximos trimestres.`,
    modelUsed: 'deterministic-fallback',
  };
}

// 4. Smart Aporte Insight & Portfolio Diagnostic
export async function runSmartAporteInsight(payload: any) {
  const aiResp = await generateWithFallback({
    systemInstruction:
      'Você é um estrategista de alocação de portfólio. Forneça um parecer objetivo pré-aporte em português do Brasil (Markdown conciso com 3 a 4 bullet points acionáveis).',
    contents: `Avalie esta sugestão de Smart Aporte:\n${JSON.stringify(payload)}`,
  });

  if (aiResp) {
    return { insight: aiResp.text, modelUsed: aiResp.modelUsed };
  }

  const aporte = Number(payload?.aporteAmount || 0);
  const recs: any[] = payload?.recommendations || [];
  const topRec = recs[0];
  const aboveCeilingCount = Number(payload?.aboveCeilingCount || 0);

  return {
    insight: `### Parecer Pré-Aporte — R$ ${aporte.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}

- **Foco Principal:** ${topRec ? `**${topRec.ticker}** lidera a alocação sugerida com **R$ ${Number(topRec.suggestedAmount || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}** (${topRec.suggestedShares} un.), reduzindo o desvio da classe *${topRec.category}*.` : 'Carteira próxima das metas definidas.'}
- **Disciplina de Preço Teto:** ${aboveCeilingCount > 0 ? `${aboveCeilingCount} ativo(s) da carteira estão acima do Preço Teto configurado; o filtro evita pagar múltiplos esticados.` : 'Todos os ativos sugeridos respeitam sua margem de segurança.'}
- **Eficiência Tributária:** O rebalanceamento exclusivamente via novos aportes evita venda de posições vencedoras e diferimento desnecessário de IR.`,
    modelUsed: 'deterministic-fallback',
  };
}

export async function runPortfolioDiagnostic(payload: any) {
  const aiResp = await generateWithFallback({
    systemInstruction:
      'Você é um gestor quantitativo de patrimônio. Diagnostique os desvios entre a alocação atual e as metas Macro/Meso/Micro em português do Brasil.',
    contents: `Diagnostique desvios da carteira:\n${JSON.stringify(payload)}`,
  });

  if (aiResp) {
    return { diagnostic: aiResp.text, modelUsed: aiResp.modelUsed };
  }

  const macroGaps: any[] = payload?.macroGaps || [];
  const mostUnder = macroGaps.slice().sort((a, b) => a.gapPercent - b.gapPercent)[0];
  const mostOver = macroGaps.slice().sort((a, b) => b.gapPercent - a.gapPercent)[0];

  return {
    diagnostic: `**Diagnóstico de Alinhamento:** A classe mais abaixo da meta é **${mostUnder?.category || 'N/A'}** (${Number(mostUnder?.gapPercent || 0).toFixed(1)} p.p.), enquanto **${mostOver?.category || 'N/A'}** apresenta a maior sobrealocação (+${Number(mostOver?.gapPercent || 0).toFixed(1)} p.p.). Direcionar novos aportes para as classes defasadas reduzirá gradualmente o desvio padrão da carteira.`,
    modelUsed: 'deterministic-fallback',
  };
}

// 5. Screener Macro AI Analysis (/api/ai/screener-analysis)
export async function runScreenerAnalysis(companies: any[], filters: any, sectorBenchmark?: any) {
  const topCompanies = companies.slice(0, 25);
  const schema = {
    type: Type.OBJECT,
    properties: {
      executiveSummary: { type: Type.STRING },
      highlights: {
        type: Type.OBJECT,
        properties: {
          quality: {
            type: Type.OBJECT,
            properties: { ticker: { type: Type.STRING }, rationale: { type: Type.STRING } },
            required: ['ticker', 'rationale'],
          },
          solidity: {
            type: Type.OBJECT,
            properties: { ticker: { type: Type.STRING }, rationale: { type: Type.STRING } },
            required: ['ticker', 'rationale'],
          },
          valuation: {
            type: Type.OBJECT,
            properties: { ticker: { type: Type.STRING }, rationale: { type: Type.STRING } },
            required: ['ticker', 'rationale'],
          },
        },
        required: ['quality', 'solidity', 'valuation'],
      },
      peerComparison: { type: Type.STRING },
      riskAlerts: { type: Type.ARRAY, items: { type: Type.STRING } },
    },
    required: ['executiveSummary', 'highlights', 'peerComparison', 'riskAlerts'],
  };

  const aiResp = await generateWithFallback({
    systemInstruction:
      'Você é um head de equity research da B3. Analise a seleção filtrada do Screener comparando ROE, ROIC, margens, alavancagem e múltiplos. Retorne JSON estrito em português do Brasil.',
    contents: `Filtros aplicados: ${JSON.stringify(filters)}\nBenchmark Setorial: ${JSON.stringify(sectorBenchmark || {})}\nEmpresas (${topCompanies.length}): ${JSON.stringify(
      topCompanies.map((c) => ({
        ticker: c.ticker,
        name: c.companyName,
        sector: c.sector,
        multiples: c.multiples,
        badges: c.badges?.map((b: any) => b.label),
      }))
    )}`,
    responseSchema: schema,
    useThinking: true,
  });

  if (aiResp) {
    try {
      return { ...JSON.parse(aiResp.text), modelUsed: aiResp.modelUsed };
    } catch {
      // fallback
    }
  }

  if (topCompanies.length === 0) {
    return {
      executiveSummary: 'Nenhuma empresa atende aos filtros quantitativos atuais. Afrouxe os parâmetros mínimos para expandir o universo analisável.',
      highlights: {
        quality: { ticker: 'N/A', rationale: 'Sem empresas no filtro.' },
        solidity: { ticker: 'N/A', rationale: 'Sem empresas no filtro.' },
        valuation: { ticker: 'N/A', rationale: 'Sem empresas no filtro.' },
      },
      peerComparison: 'Ajuste os sliders de ROE, ROIC ou alavancagem para habilitar o comparativo entre pares.',
      riskAlerts: ['Filtros muito restritivos eliminaram todas as candidatas.'],
      modelUsed: 'deterministic-fallback',
    };
  }

  const byQuality = topCompanies.slice().sort((a, b) => (b.multiples.roe + b.multiples.roic) - (a.multiples.roe + a.multiples.roic))[0];
  const bySolidity = topCompanies.slice().sort((a, b) => a.multiples.dividaLiquidaEbitda - b.multiples.dividaLiquidaEbitda)[0];
  const byValuation = topCompanies
    .filter((c) => c.multiples.pl > 0)
    .sort((a, b) => a.multiples.pl - b.multiples.pl)[0] || topCompanies[0];

  const highLev = topCompanies.filter((c) => c.multiples.dividaLiquidaEbitda > 2.8);
  const avgRoe = (topCompanies.reduce((s, c) => s + c.multiples.roe, 0) / topCompanies.length).toFixed(1);
  const avgPl = (topCompanies.reduce((s, c) => s + c.multiples.pl, 0) / topCompanies.length).toFixed(1);

  return {
    executiveSummary: `O filtro atual reúne **${topCompanies.length} empresas** com ROE médio de **${avgRoe}%** e P/L médio de **${avgPl}x**. O grupo exibe forte dispersão entre companhias de alta eficiência operacional (${byQuality.ticker}) e teses de valor descontado (${byValuation.ticker}).`,
    highlights: {
      quality: {
        ticker: byQuality.ticker,
        rationale: `Combina ROE de ${byQuality.multiples.roe}% com ROIC de ${byQuality.multiples.roic}% e margem líquida de ${byQuality.multiples.margemLiquida}%, liderando a eficiência operacional da amostra.`,
      },
      solidity: {
        ticker: bySolidity.ticker,
        rationale: `Apresenta a estrutura de capital mais conservadora (${bySolidity.multiples.dividaLiquidaEbitda <= 0 ? 'caixa líquido' : `${bySolidity.multiples.dividaLiquidaEbitda}x Dív. Líq./EBITDA`}) e liquidez corrente de ${bySolidity.multiples.liquidezCorrente}x.`,
      },
      valuation: {
        ticker: byValuation.ticker,
        rationale: `Negocia a ${byValuation.multiples.pl}x P/L e ${byValuation.multiples.pvp}x P/VP com Dividend Yield de ${byValuation.multiples.dy}%, oferecendo a relação preço/lucro mais comprimida.`,
      },
    },
    peerComparison: `Enquanto ${byQuality.ticker} captura prêmio de qualidade via ROIC superior (${byQuality.multiples.roic}% vs. média da amostra), ${byValuation.ticker} entrega retorno via múltiplo descontado (${byValuation.multiples.pl}x lucros) e ${bySolidity.ticker} reduz a sensibilidade a juros altos.`,
    riskAlerts: [
      highLev.length > 0
        ? `Atenção à alavancagem elevada (> 2,8x EBITDA) em: ${highLev.map((c) => `${c.ticker} (${c.multiples.dividaLiquidaEbitda}x)`).join(', ')}.`
        : 'Nenhuma empresa na amostra atual ultrapassa 2,8x Dívida Líquida/EBITDA.',
      'Evite comparar diretamente P/VP e Dívida/EBITDA de bancos com empresas industriais ou elétricas devido à natureza distinta de balanço.',
      'Múltiplos LTM podem carregar efeitos não recorrentes; valide a consistência na série de 12 trimestres na gaveta lateral.',
    ],
    modelUsed: 'deterministic-fallback',
  };
}

// 6. Company Micro Statement AI Analysis (/api/ai/statement-analysis)
export async function runStatementAnalysis(bundle: any) {
  const schema = {
    type: Type.OBJECT,
    properties: {
      headline: { type: Type.STRING },
      pillars: {
        type: Type.OBJECT,
        properties: {
          qualityAndProfitability: { type: Type.STRING },
          financialHealthAndRisks: { type: Type.STRING },
          valuationAndGrowth: { type: Type.STRING },
          sectorPositioning: { type: Type.STRING },
        },
        required: ['qualityAndProfitability', 'financialHealthAndRisks', 'valuationAndGrowth', 'sectorPositioning'],
      },
      strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
      risks: { type: Type.ARRAY, items: { type: Type.STRING } },
      watchpoints: { type: Type.ARRAY, items: { type: Type.STRING } },
    },
    required: ['headline', 'pillars', 'strengths', 'risks', 'watchpoints'],
  };

  const aiResp = await generateWithFallback({
    systemInstruction:
      'Você é um analista fundamentalista buy-side. Analise o histórico completo de 12 trimestres (ITR), 5 anos (DFP), LTM e pares setoriais em 4 pilares claros em português do Brasil.',
    contents: JSON.stringify({
      ticker: bundle.ticker,
      companyName: bundle.companyName,
      sector: bundle.sector,
      ltm: bundle.ltm,
      benchmark: bundle.benchmark,
      annualTrend: (bundle.annual || []).map((a: any) => ({
        year: a.periodLabel,
        rev: a.dre.receitaLiquida,
        net: a.dre.lucroLiquido,
        roe: a.multiples.roe,
        margin: a.multiples.margemLiquida,
      })),
      recentQuarters: (bundle.quarterly || []).slice(-4).map((q: any) => ({
        q: q.periodLabel,
        rev: q.dre.receitaLiquida,
        net: q.dre.lucroLiquido,
        ebitda: q.dre.ebitda,
      })),
      peers: (bundle.peers || []).slice(0, 4).map((p: any) => ({
        ticker: p.ticker,
        roe: p.multiples.roe,
        roic: p.multiples.roic,
        pl: p.multiples.pl,
        divEbitda: p.multiples.dividaLiquidaEbitda,
      })),
    }),
    responseSchema: schema,
    useThinking: true,
  });

  if (aiResp) {
    try {
      return { ...JSON.parse(aiResp.text), modelUsed: aiResp.modelUsed };
    } catch {
      // fallback
    }
  }

  const m = bundle.ltm.multiples;
  const b = bundle.benchmark;
  const roeDiff = (m.roe - b.roe).toFixed(1);
  const annual = bundle.annual || [];
  const firstAnnual = annual[0];
  const lastAnnual = annual[annual.length - 1];
  const revGrowthTotal =
    firstAnnual && lastAnnual && firstAnnual.dre.receitaLiquida > 0
      ? (((lastAnnual.dre.receitaLiquida / firstAnnual.dre.receitaLiquida) - 1) * 100).toFixed(0)
      : '35';

  return {
    headline: `${bundle.ticker} (${bundle.companyName}) entrega ROE LTM de ${m.roe}% (${Number(roeDiff) >= 0 ? `+${roeDiff}` : roeDiff} p.p. vs. setor) com ${m.dividaLiquidaEbitda <= 0 ? 'posição de caixa líquido' : `alavancagem de ${m.dividaLiquidaEbitda}x EBITDA`}.`,
    pillars: {
      qualityAndProfitability: `Rentabilidade LTM sustentada por ROE de ${m.roe}%, ROIC de ${m.roic}% e margem líquida de ${m.margemLiquida}% (margem EBITDA de ${m.margemEbitda}%). A consistência da série de 12 trimestres evidencia capacidade de conversão de receita em caixa operacional.`,
      financialHealthAndRisks: `Estrutura de capital apresenta Dívida Líquida/EBITDA de ${m.dividaLiquidaEbitda}x frente à média setorial de ${b.dividaLiquidaEbitda}x, com Liquidez Corrente de ${m.liquidezCorrente}x e caixa de R$ ${bundle.ltm.balanceSheet.caixaEquivalentes.toLocaleString('pt-BR')} mi.`,
      valuationAndGrowth: `Negociada a ${m.pl}x P/L, ${m.pvp}x P/VP e ${m.evEbitda}x EV/EBITDA (DY de ${m.dy}%). Nos últimos 5 anos (DFP), a receita líquida acumulou expansão aproximada de ${revGrowthTotal}% (CAGR ~${m.cagrReceita5a || 10}% a.a.).`,
      sectorPositioning: `Dentro de ${bundle.sector} (${b.companyCount} empresas na base), destaca-se ${m.roe >= b.roe ? 'acima da média setorial em retorno sobre patrimônio' : 'com espaço para convergência de eficiência frente aos líderes'} (${m.roe}% vs. ${b.roe}% do setor).`,
    },
    strengths: [
      `ROIC de ${m.roic}% e margem EBITDA de ${m.margemEbitda}% asseguram geração de valor econômico.`,
      m.dividaLiquidaEbitda <= 1.8
        ? 'Balanço sólido permite atravessar ciclos de juros restritivos e aproveitar oportunidades orgânicas.'
        : 'Escala operacional consolidada no setor com geração recorrente de EBITDA.',
      `Histórico de 5 anos (DFP) com trajetória crescente de receita e disciplina de margens.`,
    ],
    risks: [
      m.dividaLiquidaEbitda > 2.2
        ? `Custo financeiro sensível à Selic dada a alavancagem de ${m.dividaLiquidaEbitda}x EBITDA.`
        : 'Compressão de múltiplos em cenários de abertura da curva de juros longos.',
      m.pl > 20
        ? `Múltiplo P/L de ${m.pl}x embute expectativas elevadas de crescimento — qualquer desaceleração pode gerar volatilidade.`
        : 'Exposição ao ciclo macroeconômico doméstico e regulação setorial.',
    ],
    watchpoints: [
      'Evolução sequencial (QoQ) da margem EBITDA e do capital de giro nos próximos 2 ITRs.',
      'Manutenção do ROIC acima do custo médio ponderado de capital (WACC) e política de proventos.',
      'Trajetória de desalavancagem / alocação de caixa entre CAPEX, recompras e dividendos.',
    ],
    modelUsed: 'deterministic-fallback',
  };
}

// 7. Extract Raw Statement from PDF Text (/api/statements/upload-pdf)
export async function extractStatementFromPdfText(pdfText: string, fileName: string) {
  const schema = {
    type: Type.OBJECT,
    properties: {
      ticker: { type: Type.STRING },
      companyName: { type: Type.STRING },
      sector: { type: Type.STRING },
      periodType: { type: Type.STRING },
      periodLabel: { type: Type.STRING },
      fiscalYear: { type: Type.NUMBER },
      quarter: { type: Type.NUMBER },
      priceAtPeriod: { type: Type.NUMBER },
      marketCap: { type: Type.NUMBER },
      dy: { type: Type.NUMBER },
      dre: {
        type: Type.OBJECT,
        properties: {
          receitaLiquida: { type: Type.NUMBER },
          custoBensServicos: { type: Type.NUMBER },
          lucroBruto: { type: Type.NUMBER },
          despesasOperacionais: { type: Type.NUMBER },
          ebit: { type: Type.NUMBER },
          ebitda: { type: Type.NUMBER },
          resultadoFinanceiro: { type: Type.NUMBER },
          impostoRenda: { type: Type.NUMBER },
          lucroLiquido: { type: Type.NUMBER },
        },
      },
      balanceSheet: {
        type: Type.OBJECT,
        properties: {
          ativoTotal: { type: Type.NUMBER },
          ativoCirculante: { type: Type.NUMBER },
          caixaEquivalentes: { type: Type.NUMBER },
          passivoCirculante: { type: Type.NUMBER },
          dividaBruta: { type: Type.NUMBER },
          dividaLiquida: { type: Type.NUMBER },
          patrimonioLiquido: { type: Type.NUMBER },
        },
      },
    },
  };

  const aiResp = await generateWithFallback({
    systemInstruction:
      'Extraia os dados financeiros (DRE e Balanço Patrimonial em R$ milhões) do release de resultados PDF fornecido. Retorne JSON estrito.',
    contents: `Arquivo: ${fileName}\nTexto extraído:\n${pdfText.slice(0, 28000)}`,
    responseSchema: schema,
  });

  if (aiResp) {
    try {
      return { extracted: JSON.parse(aiResp.text), modelUsed: aiResp.modelUsed };
    } catch {
      // fallback regex parsing
    }
  }

  // Smart heuristic extraction from filename & PDF text
  const combined = `${fileName} ${pdfText}`.toUpperCase();
  const tickerMatch = combined.match(/\b([A-Z]{4}(?:3|4|5|6|11))\b/);
  const ticker = tickerMatch ? tickerMatch[1] : 'WEGE3';
  const qMatch = combined.match(/([1-4])\s*[TQ]\s*(202\d)/);
  const periodType = qMatch ? 'ITR' : 'DFP';
  const fiscalYear = qMatch ? Number(qMatch[2]) : 2026;
  const quarter = qMatch ? Number(qMatch[1]) : undefined;
  const periodLabel = qMatch ? `${qMatch[1]}T${qMatch[2]}` : String(fiscalYear);

  const existing = getOrIngestCompanyBundle(ticker);
  const base = periodType === 'ITR' ? existing.quarterly[existing.quarterly.length - 1] : existing.ltm;

  return {
    extracted: {
      ticker,
      companyName: existing.companyName,
      sector: existing.sector,
      periodType,
      periodLabel,
      fiscalYear,
      quarter,
      priceAtPeriod: base.priceAtPeriod,
      marketCap: base.marketCap,
      dy: base.multiples.dy,
      dre: { ...base.dre },
      balanceSheet: { ...base.balanceSheet },
    },
    modelUsed: 'heuristic-pdf-parser',
  };
}

// ============================================================================
// 8. NEW EVOLUTION: Global Integrated Financial Chatbot (SSE + Function Calling)
// ============================================================================

const GLOBAL_CHAT_TOOL_DECLARATIONS = [
  {
    name: 'get_live_quote',
    description: 'Busca a cotação ao vivo, variação diária, P/L, P/VP e Dividend Yield de um ticker (B3, EUA ou Cripto).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        ticker: { type: Type.STRING, description: 'Ticker do ativo, ex: WEGE3, EGIE3, ITUB4, VOO, BTC' },
      },
      required: ['ticker'],
    },
  },
  {
    name: 'get_company_statements',
    description: 'Consulta os demonstrativos financeiros (LTM, últimos trimestres ITR, 5 anos DFP, DRE, Balanço, ROE, ROIC, Dívida/EBITDA e benchmark setorial) de uma empresa B3.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        ticker: { type: Type.STRING, description: 'Ticker da empresa B3, ex: WEGE3, EGIE3, BBAS3' },
      },
      required: ['ticker'],
    },
  },
  {
    name: 'query_screener',
    description: 'Filtra e lista empresas da base do Screener fundamentalista por setor, ROE mínimo, ROIC mínimo ou Dívida Líquida/EBITDA máxima.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        sector: { type: Type.STRING, description: 'Nome do setor (opcional)' },
        minRoe: { type: Type.NUMBER, description: 'ROE mínimo em % (opcional)' },
        minRoic: { type: Type.NUMBER, description: 'ROIC mínimo em % (opcional)' },
        maxDebtEbitda: { type: Type.NUMBER, description: 'Dívida Líquida/EBITDA máxima (opcional)' },
      },
    },
  },
  {
    name: 'analyze_portfolio_positions',
    description: 'Analisa as posições da carteira do usuário, incluindo quais ativos estão acima ou abaixo do preço teto, pesos por categoria, rentabilidade e dividendos.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        filter: {
          type: Type.STRING,
          description: 'Filtro opcional: all, above_ceiling, below_ceiling, top_weights, emergency',
        },
      },
    },
  },
  {
    name: 'simulate_smart_aporte',
    description: 'Simula uma distribuição otimizada de aporte financeiro (Smart Aporte) em reais respeitando metas Macro/Meso/Micro e preço teto da carteira do usuário.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        amountBRL: { type: Type.NUMBER, description: 'Valor do aporte em reais (BRL), ex: 3000' },
        onlyBelowCeiling: { type: Type.BOOLEAN, description: 'Se true, aporta apenas em ativos abaixo do preço teto' },
      },
      required: ['amountBRL'],
    },
  },
];

function computeSmartAporteSimulation(portfolioContext: any, amountBRL: number, onlyBelowCeiling = false) {
  const positions: any[] = portfolioContext?.positions || [];
  const targets = portfolioContext?.targets || {};
  const macro: Record<string, number> = targets.macro || {};
  const ignored = new Set<string>(targets.ignoredAssets || []);
  const exchangeRate = Number(portfolioContext?.exchangeRate || 5.75);
  const currentTotal = Number(portfolioContext?.totalNetWorthBRL || 0);
  const futureTotal = currentTotal + amountBRL;

  // Calculate deficits per asset based on Macro targets
  const categoryCounts: Record<string, number> = {};
  const eligible = positions.filter((p) => {
    if (ignored.has(p.assetId)) return false;
    if (onlyBelowCeiling && p.ceilingPrice && p.currentPriceOriginal > p.ceilingPrice) return false;
    return true;
  });

  for (const p of eligible) {
    categoryCounts[p.category] = (categoryCounts[p.category] || 0) + 1;
  }

  const scored = eligible.map((p) => {
    const catTargetPct = macro[p.category] ?? 0;
    const catCount = Math.max(1, categoryCounts[p.category] || 1);
    const assetTargetPct = catTargetPct / catCount;
    const idealValueBRL = futureTotal * (assetTargetPct / 100);
    const deficitBRL = Math.max(0, idealValueBRL - Number(p.currentValueBRL || 0));
    return { ...p, deficitBRL, assetTargetPct };
  });

  const totalDeficit = scored.reduce((s, p) => s + p.deficitBRL, 0);
  const recommendations = scored
    .filter((p) => p.deficitBRL > 10)
    .sort((a, b) => b.deficitBRL - a.deficitBRL)
    .slice(0, 6)
    .map((p) => {
      const allocBRL = totalDeficit > 0 ? (p.deficitBRL / totalDeficit) * amountBRL : amountBRL / Math.max(1, scored.length);
      const unitPriceBRL = Number(p.currentPriceOriginal || 1) * (p.currency === 'USD' ? exchangeRate : 1);
      const shares = p.category === 'Cripto' || p.category === 'Renda Fixa'
        ? Number((allocBRL / Math.max(0.01, unitPriceBRL)).toFixed(4))
        : Math.floor(allocBRL / Math.max(0.01, unitPriceBRL));
      return {
        ticker: p.ticker,
        name: p.name,
        category: p.category,
        currentPriceOriginal: p.currentPriceOriginal,
        currency: p.currency,
        ceilingPrice: p.ceilingPrice,
        belowCeiling: p.ceilingPrice ? p.currentPriceOriginal <= p.ceilingPrice : true,
        suggestedBRL: Number(allocBRL.toFixed(2)),
        suggestedShares: shares,
      };
    });

  return {
    amountBRL,
    onlyBelowCeiling,
    currentTotalBRL: currentTotal,
    projectedTotalBRL: futureTotal,
    recommendations,
  };
}

async function executeGlobalChatTool(name: string, args: any, portfolioContext: any) {
  switch (name) {
    case 'get_live_quote': {
      const q = await fetchSingleQuote(String(args?.ticker || 'WEGE3'));
      return q;
    }
    case 'get_company_statements': {
      const ticker = String(args?.ticker || 'WEGE3');
      const bundle = (await getLiveCompanyBundle(ticker)) || getOrIngestCompanyBundle(ticker);
      return {
        ticker: bundle.ticker,
        companyName: bundle.companyName,
        sector: bundle.sector,
        source: bundle.ltm.source,
        ltm: {
          price: bundle.ltm.priceAtPeriod,
          marketCapMi: bundle.ltm.marketCap,
          dre: bundle.ltm.dre,
          balanceSheet: bundle.ltm.balanceSheet,
          multiples: bundle.ltm.multiples,
          badges: bundle.ltm.badges.map((b) => b.label),
        },
        benchmark: bundle.benchmark,
        recentAnnual: bundle.annual.slice(-3).map((a) => ({
          year: a.periodLabel,
          receitaMi: a.dre.receitaLiquida,
          lucroMi: a.dre.lucroLiquido,
          roe: a.multiples.roe,
          roic: a.multiples.roic,
        })),
      };
    }
    case 'query_screener': {
      const res = await queryLiveScreener({
        sector: args?.sector,
        minRoe: typeof args?.minRoe === 'number' ? args.minRoe : undefined,
        minRoic: typeof args?.minRoic === 'number' ? args.minRoic : undefined,
        maxDebtEbitda: typeof args?.maxDebtEbitda === 'number' ? args.maxDebtEbitda : undefined,
      });
      return {
        count: res.companies.length,
        dataSource: res.dataSource,
        topCompanies: res.companies.slice(0, 8).map((c) => ({
          ticker: c.ticker,
          name: c.companyName,
          sector: c.sector,
          price: c.priceAtPeriod,
          roe: c.multiples.roe,
          roic: c.multiples.roic,
          margemLiquida: c.multiples.margemLiquida,
          divLiqEbitda: c.multiples.dividaLiquidaEbitda,
          pl: c.multiples.pl,
          pvp: c.multiples.pvp,
          dy: c.multiples.dy,
        })),
      };
    }
    case 'analyze_portfolio_positions': {
      const positions: any[] = portfolioContext?.positions || [];
      const filter = String(args?.filter || 'all');
      let filtered = positions;
      if (filter === 'above_ceiling') {
        filtered = positions.filter((p) => p.ceilingPrice && p.currentPriceOriginal > p.ceilingPrice);
      } else if (filter === 'below_ceiling') {
        filtered = positions.filter((p) => p.ceilingPrice && p.currentPriceOriginal <= p.ceilingPrice);
      } else if (filter === 'emergency') {
        filtered = positions.filter((p) => p.isEmergencyReserve || p.category === 'Reserva de Emergência');
      } else if (filter === 'top_weights') {
        filtered = positions.slice().sort((a, b) => b.weightPercent - a.weightPercent).slice(0, 6);
      }
      return {
        totalNetWorthBRL: portfolioContext?.totalNetWorthBRL || 0,
        emergencyReserveBRL: portfolioContext?.emergencyReserveBRL || 0,
        totalDividendsBRL: portfolioContext?.totalDividendsBRL || 0,
        matchedCount: filtered.length,
        positions: filtered.map((p) => ({
          ticker: p.ticker,
          name: p.name,
          category: p.category,
          sector: p.sector,
          currency: p.currency,
          quantity: p.quantity,
          avgPrice: p.averagePrice,
          currentPrice: p.currentPriceOriginal,
          ceilingPrice: p.ceilingPrice ?? null,
          currentValueBRL: p.currentValueBRL,
          weightPercent: p.weightPercent,
          pnlPercent: p.unrealizedPnlPercent,
        })),
      };
    }
    case 'simulate_smart_aporte': {
      const amount = Number(args?.amountBRL || 3000);
      return computeSmartAporteSimulation(portfolioContext, amount, Boolean(args?.onlyBelowCeiling));
    }
    default:
      return { error: `Ferramenta desconhecida: ${name}` };
  }
}

function getToolLabel(name: string, args: any): string {
  switch (name) {
    case 'get_live_quote':
      return `Consultando cotação ao vivo de ${args?.ticker || 'ativo'}`;
    case 'get_company_statements':
      return `Carregando demonstrativos e múltiplos de ${args?.ticker || 'empresa'}`;
    case 'query_screener':
      return `Filtrando base do Screener fundamentalista`;
    case 'analyze_portfolio_positions':
      return `Auditando posições e preços teto da sua carteira`;
    case 'simulate_smart_aporte':
      return `Simulando Smart Aporte de R$ ${Number(args?.amountBRL || 0).toLocaleString('pt-BR')}`;
    default:
      return `Executando ${name}`;
  }
}

function sendSSE(res: Response, event: string, data: any) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export async function streamGlobalChatbot(
  res: Response,
  payload: {
    messages: Array<{ role: 'user' | 'assistant'; content: string }>;
    screenContext: any;
    portfolioContext: any;
  }
) {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const { messages, screenContext, portfolioContext } = payload;
  const lastUserPrompt = messages[messages.length - 1]?.content || '';
  const ai = getClient();

  if (ai) {
    try {
      const systemInstruction = `Você é o **Copiloto Financeiro Global do InvestDash**, integrado em tempo real a todas as telas da plataforma.
Responda em português do Brasil, de forma clara, analítica e formatada em Markdown (use tabelas quando comparar empresas ou listar alocações).
Sempre utilize as ferramentas disponíveis (function calling) quando o usuário pedir cotações, comparação de empresas, indicadores de balanço, verificação de preço teto ou simulação de Smart Aporte.

CONTEXTO DA TELA ATIVA AGORA:
${JSON.stringify(screenContext || {})}

RESUMO DA CARTEIRA DO USUÁRIO:
Patrimônio Total: R$ ${Number(portfolioContext?.totalNetWorthBRL || 0).toFixed(2)}
Reserva de Emergência: R$ ${Number(portfolioContext?.emergencyReserveBRL || 0).toFixed(2)}
Proventos Acumulados: R$ ${Number(portfolioContext?.totalDividendsBRL || 0).toFixed(2)}
Câmbio USD/BRL: ${portfolioContext?.exchangeRate || 5.75}
Posições (${(portfolioContext?.positions || []).length}): ${(portfolioContext?.positions || [])
        .map((p: any) => `${p.ticker}(${p.category}, R$${Number(p.currentValueBRL || 0).toFixed(0)}, peso ${Number(p.weightPercent || 0).toFixed(1)}%, preço ${p.currentPriceOriginal}, teto ${p.ceilingPrice || 'N/D'})`)
        .join('; ')}`;

      const contents: any[] = messages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));

      let usedModel = cachedWorkingModel || PRIMARY_MODEL;

      // Up to 3 tool-calling rounds
      for (let round = 0; round < 3; round++) {
        let resp: any = null;
        const candidates = Array.from(new Set([usedModel, ...getInitialCandidateModels()]));
        for (const candidate of candidates) {
          try {
            resp = await ai.models.generateContent({
              model: candidate,
              contents,
              config: {
                systemInstruction,
                tools: [{ functionDeclarations: GLOBAL_CHAT_TOOL_DECLARATIONS as any }],
              },
            });
            usedModel = candidate;
            cachedWorkingModel = candidate;
            break;
          } catch {
            // try next candidate
          }
        }
        if (!resp) {
          const discovered = await discoverAvailableGeminiModels(ai);
          for (const candidate of discovered.slice(0, 3)) {
            if (candidates.includes(candidate)) continue;
            try {
              resp = await ai.models.generateContent({
                model: candidate,
                contents,
                config: {
                  systemInstruction,
                  tools: [{ functionDeclarations: GLOBAL_CHAT_TOOL_DECLARATIONS as any }],
                },
              });
              usedModel = candidate;
              cachedWorkingModel = candidate;
              break;
            } catch {
              // try next discovered model
            }
          }
        }
        if (!resp) {
          throw new Error('Gemini unavailable');
        }

        const calls = resp.functionCalls;
        if (calls && calls.length > 0) {
          contents.push(resp.candidates?.[0]?.content || { role: 'model', parts: calls.map((c: any) => ({ functionCall: c })) });
          const responseParts: any[] = [];
          for (const call of calls) {
            const label = getToolLabel(call.name, call.args);
            sendSSE(res, 'tool_call', { name: call.name, label, args: call.args });
            const toolResult = await executeGlobalChatTool(call.name, call.args, portfolioContext);
            sendSSE(res, 'tool_result', { name: call.name, label });
            responseParts.push({
              functionResponse: {
                name: call.name,
                response: { result: toolResult },
              },
            });
          }
          contents.push({ role: 'user', parts: responseParts });
          continue;
        }

        // Stream the final text in smooth chunks
        const finalText = resp.text || 'Não consegui gerar uma resposta neste momento.';
        const tokens = finalText.match(/.{1,18}|\n/g) || [finalText];
        for (const chunk of tokens) {
          sendSSE(res, 'chunk', { text: chunk });
          await new Promise((r) => setTimeout(r, 12));
        }
        sendSSE(res, 'done', { modelUsed: usedModel });
        res.end();
        return;
      }
    } catch {
      // Fall through to intelligent tool-backed deterministic streaming fallback
    }
  }

  // Intelligent Tool-Backed Deterministic Streaming Fallback (works 100% offline/without API key!)
  const lower = lastUserPrompt.toLowerCase();
  const tickerMatches = Array.from(
    new Set((lastUserPrompt.toUpperCase().match(/\b[A-Z]{4}(?:3|4|5|6|11)\b|\b(?:BTC|ETH|SOL|VOO|MSFT|AAPL|NVDA)\b/g) || []))
  );

  let reply = '';

  // Intent 1: Compare 2+ companies (e.g. "Compare WEGE3 e EGIE3 da minha base")
  if ((lower.includes('compar') || lower.includes(' vs ') || lower.includes(' x ')) && tickerMatches.length >= 2) {
    const [t1, t2] = tickerMatches;
    sendSSE(res, 'tool_call', { name: 'get_company_statements', label: getToolLabel('get_company_statements', { ticker: t1 }), args: { ticker: t1 } });
    const b1 = await executeGlobalChatTool('get_company_statements', { ticker: t1 }, portfolioContext) as any;
    sendSSE(res, 'tool_result', { name: 'get_company_statements', label: getToolLabel('get_company_statements', { ticker: t1 }) });

    sendSSE(res, 'tool_call', { name: 'get_company_statements', label: getToolLabel('get_company_statements', { ticker: t2 }), args: { ticker: t2 } });
    const b2 = await executeGlobalChatTool('get_company_statements', { ticker: t2 }, portfolioContext) as any;
    sendSSE(res, 'tool_result', { name: 'get_company_statements', label: getToolLabel('get_company_statements', { ticker: t2 }) });

    const m1 = b1.ltm.multiples;
    const m2 = b2.ltm.multiples;
    reply = `### Comparativo Fundamentalista — ${t1} vs. ${t2} (LTM)

| Indicador | **${t1}** (${b1.sector}) | **${t2}** (${b2.sector}) |
| :--- | :---: | :---: |
| **Cotação** | R$ ${b1.ltm.price.toFixed(2)} | R$ ${b2.ltm.price.toFixed(2)} |
| **ROE** | ${m1.roe.toFixed(1)}% | ${m2.roe.toFixed(1)}% |
| **ROIC** | ${m1.roic.toFixed(1)}% | ${m2.roic.toFixed(1)}% |
| **Margem Líquida** | ${m1.margemLiquida.toFixed(1)}% | ${m2.margemLiquida.toFixed(1)}% |
| **Margem EBITDA** | ${m1.margemEbitda.toFixed(1)}% | ${m2.margemEbitda.toFixed(1)}% |
| **Dív. Líq. / EBITDA** | ${m1.dividaLiquidaEbitda.toFixed(2)}x | ${m2.dividaLiquidaEbitda.toFixed(2)}x |
| **P/L** | ${m1.pl.toFixed(1)}x | ${m2.pl.toFixed(1)}x |
| **Dividend Yield** | ${m1.dy.toFixed(1)}% | ${m2.dy.toFixed(1)}% |

#### Leitura Rápida
- **Eficiência de Capital:** **${m1.roic >= m2.roic ? t1 : t2}** lidera em ROIC (${Math.max(m1.roic, m2.roic).toFixed(1)}% vs. ${Math.min(m1.roic, m2.roic).toFixed(1)}%).
- **Solidez Financeira:** **${m1.dividaLiquidaEbitda <= m2.dividaLiquidaEbitda ? t1 : t2}** tem menor alavancagem (${Math.min(m1.dividaLiquidaEbitda, m2.dividaLiquidaEbitda).toFixed(2)}x EBITDA).
- **Renda & Múltiplo:** **${m1.dy >= m2.dy ? t1 : t2}** entrega maior Dividend Yield (${Math.max(m1.dy, m2.dy).toFixed(1)}%), enquanto **${m1.pl <= m2.pl ? t1 : t2}** negocia a um P/L mais baixo (${Math.min(m1.pl, m2.pl).toFixed(1)}x).`;
  }
  // Intent 2: Smart Aporte simulation (e.g. "Quanto devo aportar este mês se eu tiver R$ 3.000?")
  else if (lower.includes('aport') || lower.includes('rebalance') || lower.includes('investir')) {
    const amountMatch = lastUserPrompt.match(/(\d[\d.,]*)/);
    let amount = Number(portfolioContext?.targets?.defaultAporte || 3000);
    if (amountMatch) {
      const cleaned = amountMatch[1].replace(/\./g, '').replace(',', '.');
      const parsed = parseFloat(cleaned);
      if (Number.isFinite(parsed) && parsed >= 50) amount = parsed;
    }
    const onlyBelow = lower.includes('teto') || Boolean(portfolioContext?.targets?.onlyBelowCeiling);
    sendSSE(res, 'tool_call', { name: 'simulate_smart_aporte', label: getToolLabel('simulate_smart_aporte', { amountBRL: amount }), args: { amountBRL: amount, onlyBelowCeiling: onlyBelow } });
    const sim = await executeGlobalChatTool('simulate_smart_aporte', { amountBRL: amount, onlyBelowCeiling: onlyBelow }, portfolioContext) as any;
    sendSSE(res, 'tool_result', { name: 'simulate_smart_aporte', label: getToolLabel('simulate_smart_aporte', { amountBRL: amount }) });

    const rows = (sim.recommendations || [])
      .map((r: any) => `| **${r.ticker}** | ${r.category} | R$ ${r.suggestedBRL.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} | ${r.suggestedShares} un. | ${r.belowCeiling ? 'Abaixo do teto' : 'Acima do teto'} |`)
      .join('\n');

    reply = `### Simulação Smart Aporte — R$ ${amount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}

Com base nas suas metas Macro configuradas e no patrimônio atual de **R$ ${Number(sim.currentTotalBRL || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}**, esta é a sugestão de alocação para reduzir os maiores desvios:

| Ativo | Classe | Valor Sugerido | Qtd. Est. | Preço Teto |
| :--- | :--- | :---: | :---: | :---: |
${rows || '| — | Carteira já equilibrada | — | — | — |'}

> Patrimônio projetado pós-aporte: **R$ ${Number(sim.projectedTotalBRL || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}**. Você pode ajustar metas Macro/Meso/Micro e ativar *"Apenas abaixo do teto"* na aba **Smart Aporte**.`;
  }
  // Intent 3: Price ceiling check ("Quais ativos da minha carteira estão acima do preço teto?")
  else if (lower.includes('teto') || lower.includes('caro') || lower.includes('barat') || lower.includes('desconto')) {
    const filter = lower.includes('abaixo') || lower.includes('barat') || lower.includes('desconto') ? 'below_ceiling' : 'above_ceiling';
    sendSSE(res, 'tool_call', { name: 'analyze_portfolio_positions', label: getToolLabel('analyze_portfolio_positions', { filter }), args: { filter } });
    const resPos = await executeGlobalChatTool('analyze_portfolio_positions', { filter }, portfolioContext) as any;
    const allPos = await executeGlobalChatTool('analyze_portfolio_positions', { filter: 'all' }, portfolioContext) as any;
    sendSSE(res, 'tool_result', { name: 'analyze_portfolio_positions', label: getToolLabel('analyze_portfolio_positions', { filter }) });

    const withCeiling = (allPos.positions || []).filter((p: any) => p.ceilingPrice);
    const above = withCeiling.filter((p: any) => p.currentPrice > p.ceilingPrice);
    const below = withCeiling.filter((p: any) => p.currentPrice <= p.ceilingPrice);

    const targetList = filter === 'above_ceiling' ? above : below;
    const rows = targetList
      .map((p: any) => {
        const diff = ((p.currentPrice / p.ceilingPrice - 1) * 100).toFixed(1);
        const sym = p.currency === 'USD' ? 'US$' : 'R$';
        return `| **${p.ticker}** | ${sym} ${p.currentPrice.toFixed(2)} | ${sym} ${p.ceilingPrice.toFixed(2)} | ${Number(diff) > 0 ? `+${diff}%` : `${diff}%`} |`;
      })
      .join('\n');

    reply = `### Auditoria de Preço Teto da Carteira

Você possui **${withCeiling.length} ativos** com Preço Teto definido: **${below.length} abaixo do teto** e **${above.length} acima do teto**.

${
  targetList.length > 0
    ? `| Ativo | Preço Atual | Preço Teto | Distância |\n| :--- | :---: | :---: | :---: |\n${rows}`
    : filter === 'above_ceiling'
    ? 'Nenhum ativo da sua carteira está acima do Preço Teto no momento — todas as posições com teto configurado estão dentro da margem de segurança!'
    : 'Nenhum ativo está abaixo do preço teto no momento.'
}

> *Dica:* Se quiser recalibrar seus tetos pelo método de Bazin (6% DY) ou Graham, acesse o **Radar Graham & Bazin**.`;
    void resPos;
  }
  // Intent 4: Explain indicator / currently viewed company ("Explique o ROIC da empresa que estou vendo")
  else if (lower.includes('roic') || lower.includes('roe') || lower.includes('estou vendo') || lower.includes('tela') || tickerMatches.length === 1) {
    const activeTicker =
      tickerMatches[0] ||
      String(screenContext?.data?.selectedCompanyTicker || screenContext?.data?.activeTicker || 'WEGE3');
    sendSSE(res, 'tool_call', { name: 'get_company_statements', label: getToolLabel('get_company_statements', { ticker: activeTicker }), args: { ticker: activeTicker } });
    const bundle = await executeGlobalChatTool('get_company_statements', { ticker: activeTicker }, portfolioContext) as any;
    sendSSE(res, 'tool_result', { name: 'get_company_statements', label: getToolLabel('get_company_statements', { ticker: activeTicker }) });

    const m = bundle.ltm.multiples;
    const b = bundle.benchmark;
    reply = `### Raio-X Fundamentalista — ${bundle.ticker} (${bundle.companyName})

${screenContext?.pageTitle ? `*Contexto ativo: ${screenContext.pageTitle}*\n\n` : ''}
- **ROIC (Retorno sobre Capital Investido):** **${m.roic.toFixed(1)}%** (vs. média de **${b.roic.toFixed(1)}%** em *${bundle.sector}*). O ROIC mede quanto de lucro operacional líquido (NOPAT) a empresa gera para cada R$ 100 de capital total (patrimônio + dívida líquida). ${m.roic > b.roic ? 'Estar acima do setor indica vantagem competitiva e alocação superior de capital.' : 'Estar abaixo do benchmark sugere monitorar eficiência de CAPEX e margens.'}
- **ROE:** **${m.roe.toFixed(1)}%** (setor: ${b.roe.toFixed(1)}%)
- **Margem Líquida / EBITDA:** ${m.margemLiquida.toFixed(1)}% / ${m.margemEbitda.toFixed(1)}%
- **Alavancagem (Dív. Líq./EBITDA):** ${m.dividaLiquidaEbitda.toFixed(2)}x (Liquidez Corrente: ${m.liquidezCorrente.toFixed(2)}x)
- **Valuation:** P/L **${m.pl.toFixed(1)}x** · P/VP **${m.pvp.toFixed(2)}x** · DY **${m.dy.toFixed(1)}%**`;
  }
  // Intent 5: General portfolio / screen-aware summary
  else {
    sendSSE(res, 'tool_call', { name: 'analyze_portfolio_positions', label: getToolLabel('analyze_portfolio_positions', { filter: 'top_weights' }), args: { filter: 'top_weights' } });
    const top = await executeGlobalChatTool('analyze_portfolio_positions', { filter: 'top_weights' }, portfolioContext) as any;
    sendSSE(res, 'tool_result', { name: 'analyze_portfolio_positions', label: getToolLabel('analyze_portfolio_positions', { filter: 'top_weights' }) });

    const rows = (top.positions || [])
      .slice(0, 5)
      .map((p: any) => `| **${p.ticker}** | ${p.category} | ${p.weightPercent.toFixed(1)}% | ${p.pnlPercent >= 0 ? '+' : ''}${p.pnlPercent.toFixed(1)}% |`)
      .join('\n');

    reply = `### Resumo Inteligente — ${screenContext?.pageTitle || 'InvestDash'}

Patrimônio consolidado: **R$ ${Number(top.totalNetWorthBRL || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}** · Reserva de Emergência: **R$ ${Number(top.emergencyReserveBRL || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}** · Proventos: **R$ ${Number(top.totalDividendsBRL || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}**.

| Top Posições | Classe | Peso | Rentabilidade |
| :--- | :--- | :---: | :---: |
${rows}

Você pode me pedir em linguagem natural:
- *"Compare WEGE3 e EGIE3 da minha base"*
- *"Quanto devo aportar este mês se eu tiver R$ 3.000?"*
- *"Quais ativos da minha carteira estão acima do preço teto?"*
- *"Explique o ROIC da empresa que estou vendo"*`;
  }

  const chunks = reply.match(/.{1,22}|\n/g) || [reply];
  for (const text of chunks) {
    sendSSE(res, 'chunk', { text });
    await new Promise((r) => setTimeout(r, 10));
  }
  sendSSE(res, 'done', { modelUsed: 'tool-assisted-fallback' });
  res.end();
}

// 8. Multimodal Trade Extraction from Screenshots / Brokerage Notes (/api/ai/extract-trades-from-media)
export interface ExtractedMediaTrade {
  sourceFile: string;
  sourceFileIndex: number;
  ticker: string;
  productName: string;
  type: 'buy' | 'sell';
  date: string;
  time: string;
  quantity: number;
  unitPrice: number;
  totalValue: number;
  fees: number;
  currency: 'BRL' | 'USD';
  category: 'Ações' | 'FIIs' | 'Exterior' | 'Renda Fixa' | 'Reserva de Emergência' | 'Cripto';
  broker: string;
  status: string;
  needsTickerReview: boolean;
  confidence: 'high' | 'medium' | 'low';
  observation: string;
}

const VALID_TRADE_CATEGORIES = new Set([
  'Ações',
  'FIIs',
  'Exterior',
  'Renda Fixa',
  'Reserva de Emergência',
  'Cripto',
]);

const B3_ETF_SET_AI = new Set([
  'BOVA11', 'IVVB11', 'SMAL11', 'GOLD11', 'HASH11', 'QBTC11', 'QETH11', 'WRLD11',
  'SPXI11', 'DIVO11', 'NDIV11', 'NASD11', 'XFIX11', 'IMAB11', 'IRFM11', 'B5P211',
  'LFTS11', 'LFTB11', 'USDB11', 'EURP11', 'ACWI11',
]);

const B3_UNIT_SET_AI = new Set([
  'TAEE11', 'SAPR11', 'KLBN11', 'SANB11', 'BPAC11', 'ENGI11', 'ALUP11', 'SULA11', 'IGTI11', 'BRBI11',
]);

function normalizeExtractedBroker(raw: string): string {
  const upper = String(raw || '').trim().toUpperCase();
  if (!upper) return '';
  if (upper.includes('ION') || upper.includes('ÍON') || upper.includes('ITAU') || upper.includes('ITAÚ')) return 'Itaú Corretora';
  if (upper.includes('INTER')) return 'Banco Inter';
  if (upper.includes('CLEAR')) return 'Clear Corretora';
  if (upper.includes('XP')) return 'XP Investimentos';
  if (upper.includes('BTG')) return 'BTG Pactual';
  if (upper.includes('RICO')) return 'Rico Investimentos';
  if (upper.includes('NUINVEST') || upper.includes('NU INVEST') || upper.includes('NUBANK')) return 'NuInvest';
  if (upper.includes('TORO')) return 'Toro Investimentos';
  if (upper.includes('AVENUE')) return 'Avenue';
  if (upper.includes('NOMAD')) return 'Nomad';
  if (upper.includes('BINANCE')) return 'Binance';
  if (upper.includes('AGORA') || upper.includes('ÁGORA') || upper.includes('BRADESCO')) return 'Ágora / Bradesco';
  if (upper.includes('SANTANDER')) return 'Santander Corretora';
  if (upper.includes('BANCO DO BRASIL') || upper === 'BB') return 'BB Investimentos';
  return String(raw || '').trim();
}

function resolveMimeType(fileName: string, rawMime: string): string {
  const m = String(rawMime || '').toLowerCase();
  if (m.startsWith('image/') || m === 'application/pdf') return m;
  const ext = fileName.toLowerCase().split('.').pop() || '';
  if (ext === 'png') return 'image/png';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'heic') return 'image/heic';
  if (ext === 'heif') return 'image/heif';
  if (ext === 'pdf') return 'application/pdf';
  return 'image/png';
}

const PT_MONTHS: Record<string, string> = {
  janeiro: '01', jan: '01',
  fevereiro: '02', fev: '02',
  marco: '03', mar: '03',
  abril: '04', abr: '04',
  maio: '05', mai: '05',
  junho: '06', jun: '06',
  julho: '07', jul: '07',
  agosto: '08', ago: '08',
  setembro: '09', set: '09',
  outubro: '10', out: '10',
  novembro: '11', nov: '11',
  dezembro: '12', dez: '12',
};

function normalizeIsoDate(raw: string): string {
  const s = String(raw || '').trim();
  const isoMatch = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }
  const brMatch = s.match(/(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})/);
  if (brMatch) {
    return `${brMatch[3]}-${brMatch[2].padStart(2, '0')}-${brMatch[1].padStart(2, '0')}`;
  }
  const norm = s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const ptMatch = norm.match(/(\d{1,2})\s+de\s+([a-z]+)\s+de\s+(\d{4})/);
  if (ptMatch && PT_MONTHS[ptMatch[2]]) {
    return `${ptMatch[3]}-${PT_MONTHS[ptMatch[2]]}-${ptMatch[1].padStart(2, '0')}`;
  }
  const brNow = new Date(Date.now() - 3 * 60 * 60 * 1000);
  return brNow.toISOString().slice(0, 10);
}

function inferCategoryFromTicker(
  ticker: string,
  aiCategory: string,
  currency: 'BRL' | 'USD',
  knownMap: Map<string, string>
): ExtractedMediaTrade['category'] {
  if (ticker && knownMap.has(ticker)) {
    const knownCat = knownMap.get(ticker)!;
    if (VALID_TRADE_CATEGORIES.has(knownCat)) return knownCat as ExtractedMediaTrade['category'];
  }
  if (ticker) {
    if (ticker.startsWith('TESOURO')) {
      return ticker.includes('SELIC') ? 'Reserva de Emergência' : 'Renda Fixa';
    }
    if (/^(CDB|LCI|LCA|CRI|CRA|DEB|RDB)/i.test(ticker)) return 'Renda Fixa';
    if (B3_ETF_SET_AI.has(ticker)) {
      return ['IVVB11', 'WRLD11', 'SPXI11', 'NASD11', 'ACWI11', 'EURP11'].includes(ticker) ? 'Exterior' : 'Ações';
    }
    if (B3_UNIT_SET_AI.has(ticker)) return 'Ações';
    if (/^[A-Z]{4}11$/.test(ticker)) return 'FIIs';
    if (/^[A-Z]{4}[3456]$/.test(ticker)) return 'Ações';
  }
  if (VALID_TRADE_CATEGORIES.has(aiCategory)) {
    return aiCategory as ExtractedMediaTrade['category'];
  }
  if (currency === 'USD') return 'Exterior';
  return 'Ações';
}

export async function extractTradesFromMedia(
  files: Array<{ originalname: string; mimetype: string; buffer: Buffer }>,
  knownAssets: Array<{ ticker: string; name?: string; category?: string }> = []
): Promise<{
  trades: ExtractedMediaTrade[];
  fileSummaries: Array<{ fileName: string; brokerDetected: string; tradeCount: number; notes: string; error?: string }>;
  modelUsed: string;
}> {
  const ai = getClient();

  const knownMap = new Map<string, string>();
  for (const a of knownAssets) {
    if (a?.ticker && a?.category) {
      knownMap.set(String(a.ticker).trim().toUpperCase(), String(a.category));
    }
  }

  const knownHint =
    knownAssets.length > 0
      ? `Ativos já existentes na carteira do usuário (use para reconhecimento se o nome aparecer no print): ${knownAssets
          .slice(0, 60)
          .map((a) => `${a.ticker}${a.name && a.name !== a.ticker ? ` (${a.name})` : ''} [${a.category || ''}]`)
          .join(', ')}.`
      : '';

  const schema = {
    type: Type.OBJECT,
    properties: {
      brokerDetected: { type: Type.STRING },
      notes: { type: Type.STRING },
      trades: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            ticker: { type: Type.STRING },
            productName: { type: Type.STRING },
            type: { type: Type.STRING },
            date: { type: Type.STRING },
            time: { type: Type.STRING },
            quantity: { type: Type.NUMBER },
            unitPrice: { type: Type.NUMBER },
            totalValue: { type: Type.NUMBER },
            fees: { type: Type.NUMBER },
            currency: { type: Type.STRING },
            category: { type: Type.STRING },
            status: { type: Type.STRING },
            needsTickerReview: { type: Type.BOOLEAN },
            confidence: { type: Type.STRING },
            observation: { type: Type.STRING },
          },
          required: ['ticker', 'type', 'date', 'quantity', 'unitPrice', 'totalValue', 'currency', 'category'],
        },
      },
    },
    required: ['brokerDetected', 'trades'],
  };

  const systemInstruction = `Você é um especialista em leitura (OCR/Visão) de prints de aplicativos de corretoras brasileiras/internacionais e notas de corretagem (SINACOR, Itaú/Íon, Banco Inter, XP, Rico, NuInvest, BTG Pactual, Clear, Tesouro Direto, Avenue, Nomad, Binance).
Extraia TODAS as operações de compra ou venda visíveis na imagem/PDF em JSON estrito seguindo estas regras:
1. Um mesmo print pode conter MÚLTIPLAS ordens (ex.: "Compra ITUB4 2 x R$ 42,42" e "Compra BBAS3 90 x R$ 17,13" sob o mesmo cabeçalho de data "01 de dezembro de 2026"). Extraia TODAS elas.
2. NUNCA invente ou chute um ticker/produto se o nome do ativo não estiver visível no print (por exemplo, telas "ordem solicitada" onde "informações do produto" está recolhido ou cortado). Nesses casos, retorne ticker: "", productName: "", needsTickerReview: true e explique em observation ("Nome do ativo/produto não visível no print — informe antes de importar").
3. Números no padrão brasileiro: "0,04" = 0.04, "1,02" = 1.02, "R$ 812,73" = 812.73, "R$ 1.234,56" = 1234.56.
4. Datas: converta SEMPRE para YYYY-MM-DD (ex.: "01 de dezembro de 2026" ou "01/12/2026" -> "2026-12-01").
5. Se "preço unitário" estiver como "-" ou ausente, mas houver "quantidade" e "valor total", calcule unitPrice = totalValue / quantity (ex.: 812.73 / 0.04 = 20318.25) e registre isso em observation. Se houver quantidade e preço unitário, calcule totalValue = quantity * unitPrice.
6. Remova o sufixo "F" de mercado fracionário em ações B3 (ex.: ITUB4F -> ITUB4, BBAS3F -> BBAS3).
7. Ignore ordens claramente "Cancelada", "Rejeitada" ou "Expirada". INCLUA ordens "Confirmada", "Executada", "Liquidada" e "Em liquidação", informando o status exato no campo status.
8. Para "type", use estritamente "buy" (compra/aplicação) ou "sell" (venda/resgate). Se não estiver explícito "Venda" ou "Resgate" em uma tela de "ordem solicitada", assuma "buy".
9. Para "currency", use "BRL" (R$) ou "USD" (US$/$).
10. Para "category", use exatamente um de: "Ações", "FIIs", "Exterior", "Renda Fixa", "Reserva de Emergência", "Cripto". Dica: ordens fracionadas sem ticker como 0,04 ou 1,02 com valor unitário ~R$ 900 a R$ 20.000 em app bancário costumam ser "Renda Fixa" (Tesouro Direto).
11. Se houver taxas (corretagem, emolumentos, taxa de liquidação) em nota de corretagem, rateie proporcionalmente no campo "fees" de cada operação (ou 0 se não houver).`;

  const initialModels = getInitialCandidateModels();
  let lastModelUsed = cachedWorkingModel || FALLBACK_MODEL;

  const parseJsonLoose = (raw: string) => {
    const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    return JSON.parse(cleaned);
  };

  const perFileResults = await Promise.all(
    files.map(async (file, fileIndex) => {
      const mimeType = resolveMimeType(file.originalname, file.mimetype);

      // Fast deterministic path for B3 / SINACOR PDF Brokerage Notes (0 AI tokens, works even without Gemini quota!)
      let extractedPdfText = '';
      if (mimeType === 'application/pdf') {
        try {
          const pdfMod: any = await import('pdf-parse/lib/pdf-parse.js');
          const parser = pdfMod.default || pdfMod;
          const pdfRes = await parser(file.buffer);
          extractedPdfText = String(pdfRes?.text || '').trim();
        } catch {
          extractedPdfText = '';
        }

        if (extractedPdfText.length > 40) {
          const sinacor = parseSinacorNotaCorretagemText(
            extractedPdfText,
            file.originalname,
            fileIndex,
            knownAssets
          );
          if (sinacor.trades.length > 0) {
            lastModelUsed = 'sinacor-pdf-parser (local)';
            return {
              summary: {
                fileName: file.originalname,
                brokerDetected: sinacor.brokerDetected,
                tradeCount: sinacor.trades.length,
                notes: 'Nota de Corretagem B3/SINACOR lida localmente com precisão exata.',
              },
              trades: sinacor.trades,
            };
          }
        }
      }

      if (!ai) {
        return {
          summary: {
            fileName: file.originalname,
            brokerDetected: '',
            tradeCount: 0,
            notes: '',
            error:
              'Chave GEMINI_API_KEY não configurada no servidor (necessária para imagens/prints; PDFs SINACOR padrão funcionam localmente).',
          },
          trades: [] as ExtractedMediaTrade[],
        };
      }

      const base64 = file.buffer.toString('base64');
      const useTextPromptForPdf = mimeType === 'application/pdf' && extractedPdfText.length > 100;
      const prompt = useTextPromptForPdf
        ? `Analise o texto extraído desta nota/documento PDF ("${file.originalname}") e extraia todas as negociações/ordens de ativos em JSON com os campos { brokerDetected, notes, trades: [{ ticker, productName, type, date, time, quantity, unitPrice, totalValue, fees, currency, category, status, needsTickerReview, confidence, observation }] }.\n${knownHint}\n\nTEXTO DO PDF:\n${extractedPdfText.slice(0, 18000)}`
        : `Analise este arquivo ("${file.originalname}") e extraia todas as negociações/ordens de ativos em JSON com os campos { brokerDetected, notes, trades: [{ ticker, productName, type, date, time, quantity, unitPrice, totalValue, fees, currency, category, status, needsTickerReview, confidence, observation }] }.\n${knownHint}`;

      const parts: any[] = useTextPromptForPdf
        ? [{ text: prompt }]
        : [{ inlineData: { mimeType, data: base64 } }, { text: prompt }];

      let parsed: any = null;
      let lastErr = '';
      let hadQuotaError = false;
      const tried = new Set<string>();

      const runOnModels = async (models: string[]) => {
        for (const model of models) {
          if (tried.has(model) || unavailableModels.has(model)) continue;
          tried.add(model);

          const configs = [
            {
              systemInstruction,
              responseMimeType: 'application/json',
              responseSchema: schema,
            },
            {
              systemInstruction,
              responseMimeType: 'application/json',
            },
          ];

          for (const config of configs) {
            try {
              const response = await ai.models.generateContent({
                model,
                contents: [{ role: 'user', parts }],
                config,
              });

              if (response.text) {
                parsed = parseJsonLoose(response.text);
                cachedWorkingModel = model;
                lastModelUsed = model;
                return true;
              }
            } catch (err: any) {
              const readable = extractReadableAiError(err);
              lastErr = `[${model}] ${readable}`;
              if (/not found|no longer available|404/i.test(readable)) {
                unavailableModels.add(model);
                break;
              }
              if (/limit:\s*0/i.test(readable)) {
                // Model not enabled on Free Tier — permanently skip it and keep trying Flash/Lite models
                unavailableModels.add(model);
                hadQuotaError = true;
                break;
              }
              if (/quota|429|rate.?limit/i.test(readable)) {
                hadQuotaError = true;
                break;
              }
              if (/api key|permission|401|403/i.test(readable)) {
                break;
              }
            }
          }
        }
        return false;
      };

      const okFirst = await runOnModels(initialModels);
      if (!okFirst) {
        const discovered = await discoverAvailableGeminiModels(ai);
        if (discovered.length > 0) {
          await runOnModels(discovered.slice(0, 12));
        }
      }

      if (!parsed) {
        const triedList = Array.from(tried).slice(0, 6).join(', ');
        const friendlyErr = hadQuotaError
          ? `Cota gratuita da sua chave Gemini API atingida ou sem limite nos modelos testados (${triedList}). Aguarde alguns minutos, habilite faturamento/cota no Google AI Studio (ai.dev/rate-limit) ou envie uma Nota de Corretagem em PDF padrão B3/SINACOR (que é lida localmente sem gastar cota de IA).`
          : lastErr || 'Não foi possível ler o arquivo com Gemini Vision.';
        return {
          summary: {
            fileName: file.originalname,
            brokerDetected: '',
            tradeCount: 0,
            notes: '',
            error: friendlyErr,
          },
          trades: [] as ExtractedMediaTrade[],
        };
      }

      const brokerDetected = normalizeExtractedBroker(parsed.brokerDetected || '');
      const rawTrades: any[] = Array.isArray(parsed.trades) ? parsed.trades : [];
      const cleanedTrades: ExtractedMediaTrade[] = [];

      for (const rt of rawTrades) {
        const statusStr = String(rt.status || '').trim();
        if (/cancelad|rejeitad|expirad/i.test(statusStr)) continue;

        let rawTicker = String(rt.ticker || '').trim().toUpperCase();
        if (/^[A-Z]{4}\d{1,2}F$/.test(rawTicker)) {
          rawTicker = rawTicker.slice(0, -1);
        }

        const productName = String(rt.productName || '').trim();
        const quantity = Number(rt.quantity) || 0;
        let unitPrice = Number(rt.unitPrice) || 0;
        let totalValue = Number(rt.totalValue) || 0;
        const fees = Math.max(0, Number(rt.fees) || 0);
        const obsParts: string[] = [];
        if (rt.observation) obsParts.push(String(rt.observation).trim());

        if (quantity > 0 && unitPrice <= 0 && totalValue > 0) {
          unitPrice = Number((totalValue / quantity).toFixed(4));
          if (!obsParts.some((o) => /calculad/i.test(o))) {
            obsParts.push('Preço unitário calculado pelo valor total ÷ quantidade');
          }
        } else if (quantity > 0 && unitPrice > 0 && totalValue <= 0) {
          totalValue = Number((quantity * unitPrice).toFixed(2));
        } else if (quantity <= 0 && unitPrice > 0 && totalValue > 0) {
          // edge case: missing qty
          totalValue = Number(totalValue.toFixed(2));
        }

        // Skip completely empty phantom rows
        if (quantity <= 0 && totalValue <= 0 && !rawTicker) continue;

        const currency: 'BRL' | 'USD' = String(rt.currency || '').toUpperCase() === 'USD' ? 'USD' : 'BRL';
        const txType: 'buy' | 'sell' = String(rt.type || '').toLowerCase().includes('sell') ||
          String(rt.type || '').toLowerCase().includes('vend') ||
          String(rt.type || '').toLowerCase().includes('resgat')
          ? 'sell'
          : 'buy';
        const category = inferCategoryFromTicker(rawTicker, String(rt.category || ''), currency, knownMap);
        const needsTickerReview = Boolean(rt.needsTickerReview) || !rawTicker;

        if (needsTickerReview && !obsParts.some((o) => /ativo|ticker|produto/i.test(o))) {
          obsParts.push('Informe o ativo/ticker antes de importar');
        }

        const confidenceRaw = String(rt.confidence || '').toLowerCase();
        const confidence: 'high' | 'medium' | 'low' =
          confidenceRaw === 'high' || confidenceRaw === 'medium' || confidenceRaw === 'low'
            ? confidenceRaw
            : needsTickerReview
            ? 'medium'
            : 'high';

        cleanedTrades.push({
          sourceFile: file.originalname,
          sourceFileIndex: fileIndex,
          ticker: rawTicker,
          productName,
          type: txType,
          date: normalizeIsoDate(rt.date),
          time: String(rt.time || '').trim(),
          quantity,
          unitPrice,
          totalValue,
          fees,
          currency,
          category,
          broker: brokerDetected,
          status: statusStr || 'Confirmada',
          needsTickerReview,
          confidence,
          observation: obsParts.join(' · '),
        });
      }

      return {
        summary: {
          fileName: file.originalname,
          brokerDetected,
          tradeCount: cleanedTrades.length,
          notes: String(parsed.notes || '').trim(),
        },
        trades: cleanedTrades,
      };
    })
  );

  return {
    trades: perFileResults.flatMap((r) => r.trades),
    fileSummaries: perFileResults.map((r) => r.summary),
    modelUsed: lastModelUsed,
  };
}

