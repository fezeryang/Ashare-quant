import React from 'react';
import { BrainCircuit, ChevronDown } from 'lucide-react';
import type {
  LlmModelOption,
  LlmProvider,
  LlmProvidersRuntimeMeta,
  ThinkingEffort,
} from '../../domain/types';

export const DEFAULT_LLM_MODEL_OPTIONS: LlmModelOption[] = [
  {
    id: 'deepseek-v4-pro',
    provider: 'DEEPSEEK',
    label: 'DeepSeek V4 Pro（复杂多源深度推演）',
    supportsThinkingEffort: true,
    recommendedForComplex: true,
  },
  {
    id: 'deepseek-reasoner',
    provider: 'DEEPSEEK',
    label: 'DeepSeek Reasoner（R1 深度推理链）',
    supportsThinkingEffort: true,
  },
  {
    id: 'deepseek-chat',
    provider: 'DEEPSEEK',
    label: 'DeepSeek Chat（高效均衡分析）',
    supportsThinkingEffort: false,
  },
  {
    id: 'deepseek-flash',
    provider: 'DEEPSEEK',
    label: 'DeepSeek Flash（极速轻量响应）',
    supportsThinkingEffort: false,
  },
  {
    id: 'MiniMax-M4',
    provider: 'MINIMAX',
    label: 'MiniMax M4（最新旗舰深度推演）',
    supportsThinkingEffort: true,
    recommendedForComplex: true,
  },
  {
    id: 'MiniMax-M3.1-Flash',
    provider: 'MINIMAX',
    label: 'MiniMax M3.1 Flash（高速深度推理）',
    supportsThinkingEffort: true,
  },
  {
    id: 'MiniMax-M3',
    provider: 'MINIMAX',
    label: 'MiniMax M3（均衡通用推演）',
    supportsThinkingEffort: true,
  },
  {
    id: 'MiniMax-M2.7',
    provider: 'MINIMAX',
    label: 'MiniMax M2.7（套餐深思模型）',
    supportsThinkingEffort: true,
    recommendedForComplex: true,
  },
  {
    id: 'MiniMax-M2.7-highspeed',
    provider: 'MINIMAX',
    label: 'MiniMax M2.7 Highspeed（低延迟推理）',
    supportsThinkingEffort: true,
  },
  {
    id: 'MiniMax-M2.5',
    provider: 'MINIMAX',
    label: 'MiniMax M2.5（稳健多轮推理）',
    supportsThinkingEffort: true,
  },
  {
    id: 'MiniMax-M2.5-highspeed',
    provider: 'MINIMAX',
    label: 'MiniMax M2.5 Highspeed（高速多轮推理）',
    supportsThinkingEffort: true,
  },
  {
    id: 'MiniMax-M2.1',
    provider: 'MINIMAX',
    label: 'MiniMax M2.1（轻量稳健推理）',
    supportsThinkingEffort: true,
  },
  {
    id: 'MiniMax-M2.1-highspeed',
    provider: 'MINIMAX',
    label: 'MiniMax M2.1 Highspeed（极速轻量）',
    supportsThinkingEffort: true,
  },
  {
    id: 'MiniMax-M2',
    provider: 'MINIMAX',
    label: 'MiniMax M2（基础兼容模型）',
    supportsThinkingEffort: true,
  },
];

export const THINKING_EFFORT_OPTIONS: Array<{
  value: ThinkingEffort;
  label: string;
  description: string;
}> = [
  { value: 'low', label: '轻度快答', description: '响应最快，适合简洁复盘' },
  { value: 'medium', label: '均衡思考', description: '兼顾速度与关键因果解释' },
  { value: 'high', label: '深度推演 (推荐)', description: '充分交叉比对量价、资金与风险' },
  { value: 'max', label: '极限深推', description: '最大化推理链与反证排雷' },
];

export function resolveEffectiveLlmConfigured(
  llmProviders?: LlmProvidersRuntimeMeta | null,
  legacyDeepseekConfigured?: boolean,
): boolean {
  if (llmProviders) {
    return Boolean(
      llmProviders.anyConfigured ||
        llmProviders.deepseek?.configured ||
        llmProviders.minimax?.configured,
    );
  }
  return Boolean(legacyDeepseekConfigured);
}

export function resolveDefaultComplexModel(
  llmProviders?: LlmProvidersRuntimeMeta | null,
  fallback = 'deepseek-v4-pro',
): string {
  if (llmProviders?.defaultComplexModel) return llmProviders.defaultComplexModel;
  if (llmProviders?.minimax?.configured && !llmProviders?.deepseek?.configured) {
    return llmProviders.minimax.model || 'MiniMax-M4';
  }
  return fallback;
}

export function formatProviderBadgeLabel(
  provider?: LlmProvider | null,
  model?: string | null,
): string {
  const effective: LlmProvider =
    provider ??
    (model && /^minimax/i.test(model.trim()) ? 'MINIMAX' : 'DEEPSEEK');
  return effective === 'MINIMAX' ? 'MiniMax 套餐' : 'DeepSeek';
}

export function formatThinkingEffortLabel(effort?: ThinkingEffort | null): string {
  switch (effort) {
    case 'low':
      return '思考度：轻度快答';
    case 'medium':
      return '思考度：均衡思考';
    case 'high':
      return '思考度：深度推演';
    case 'max':
      return '思考度：极限深推';
    default:
      return '';
  }
}

export function buildMissingApiKeyNotice(
  llmProviders?: LlmProvidersRuntimeMeta | null,
): string {
  if (llmProviders?.anyConfigured) return '';
  return '服务端尚未配置 AI 模型密钥（DEEPSEEK_API_KEY 或 MINIMAX_API_KEY）。请在部署环境变量中配置其中任意一个后重启服务。';
}

export interface LlmModelSelectProps {
  value: string;
  onChange: (modelId: string) => void;
  llmProviders?: LlmProvidersRuntimeMeta | null;
  disabled?: boolean;
  ariaLabel?: string;
  allowAutoOption?: boolean;
  autoOptionLabel?: string;
  className?: string;
}

export const LlmModelSelect: React.FC<LlmModelSelectProps> = ({
  value,
  onChange,
  llmProviders,
  disabled = false,
  ariaLabel = '选择 AI 推理模型',
  allowAutoOption = false,
  autoOptionLabel,
  className = '',
}) => {
  const options =
    llmProviders?.modelOptions && llmProviders.modelOptions.length > 0
      ? llmProviders.modelOptions
      : DEFAULT_LLM_MODEL_OPTIONS;

  const deepseekOptions = options.filter((o) => o.provider === 'DEEPSEEK');
  const minimaxOptions = options.filter((o) => o.provider === 'MINIMAX');
  const dsReady = llmProviders ? llmProviders.deepseek.configured : true;
  const mmReady = llmProviders ? llmProviders.minimax.configured : true;

  const activeDefaultLabel =
    autoOptionLabel ??
    `默认引擎 (${llmProviders?.defaultComplexModel ?? '按任务智能路由'})`;

  return (
    <select
      aria-label={ariaLabel}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      className={`min-h-[40px] w-full min-w-0 max-w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-slate-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 sm:min-h-0 sm:w-auto sm:py-1.5 sm:text-[11px] ${className}`}
    >
      {allowAutoOption && <option value="">{activeDefaultLabel}</option>}
      <optgroup label={`DeepSeek 系列${llmProviders ? (dsReady ? ' (已就绪)' : ' (未配密钥)') : ''}`}>
        {deepseekOptions.map((opt) => (
          <option key={opt.id} value={opt.id}>
            {opt.label}
          </option>
        ))}
      </optgroup>
      <optgroup label={`MiniMax 套餐系列${llmProviders ? (mmReady ? ' (已就绪)' : ' (未配密钥)') : ''}`}>
        {minimaxOptions.map((opt) => (
          <option key={opt.id} value={opt.id}>
            {opt.label}
          </option>
        ))}
      </optgroup>
    </select>
  );
};

export interface ThinkingEffortSelectProps {
  value: ThinkingEffort;
  onChange: (effort: ThinkingEffort) => void;
  disabled?: boolean;
  ariaLabel?: string;
  compact?: boolean;
  className?: string;
}

export const ThinkingEffortSelect: React.FC<ThinkingEffortSelectProps> = ({
  value,
  onChange,
  disabled = false,
  ariaLabel = '选择 AI 思考深度',
  compact = false,
  className = '',
}) => {
  return (
    <select
      aria-label={ariaLabel}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as ThinkingEffort)}
      title="调节模型内部思维链推演深度：复杂结构分析建议使用深度推演或极限深推"
      className={`min-h-[40px] w-full min-w-0 max-w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 sm:min-h-0 sm:w-auto sm:py-1.5 sm:text-[11px] ${className}`}
    >
      {THINKING_EFFORT_OPTIONS.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {compact ? `思考:${opt.label}` : `思考度：${opt.label}`}
        </option>
      ))}
    </select>
  );
};

export interface LlmReasoningSummaryBoxProps {
  reasoningSummary?: string | null;
  providerUsed?: LlmProvider | null;
  modelUsed?: string | null;
  thinkingEffort?: ThinkingEffort | null;
  defaultOpen?: boolean;
  className?: string;
}

export const LlmReasoningSummaryBox: React.FC<LlmReasoningSummaryBoxProps> = ({
  reasoningSummary,
  providerUsed,
  modelUsed,
  thinkingEffort,
  defaultOpen = false,
  className = '',
}) => {
  const cleaned = (reasoningSummary ?? '').trim();
  if (!cleaned) return null;

  const providerLabel = formatProviderBadgeLabel(providerUsed, modelUsed);
  const effortLabel = formatThinkingEffortLabel(thinkingEffort);

  return (
    <details
      open={defaultOpen}
      data-testid="llm-reasoning-summary-box"
      className={`group rounded-lg border border-indigo-200/80 bg-indigo-50/35 dark:border-indigo-900/50 dark:bg-indigo-950/20 ${className}`}
    >
      <summary className="flex min-h-[42px] cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-indigo-900 dark:text-indigo-200 sm:min-h-0 sm:text-[11px]">
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <BrainCircuit className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
          <span>AI 深度推理过程摘要</span>
          <span className="font-mono text-[11px] text-indigo-700/80 dark:text-indigo-300/80 sm:text-[10px]">
            · {providerLabel}
            {modelUsed ? ` / ${modelUsed}` : ''}
            {effortLabel ? ` · ${effortLabel}` : ''}
          </span>
        </span>
        <ChevronDown
          className="h-4 w-4 shrink-0 text-indigo-500 transition-transform group-open:rotate-180 sm:h-3.5 sm:w-3.5"
          aria-hidden="true"
        />
      </summary>
      <div className="border-t border-indigo-200/60 px-3 py-2.5 text-xs leading-relaxed whitespace-pre-wrap text-slate-700 dark:border-indigo-900/40 dark:text-slate-300 sm:text-[11px]">
        {cleaned}
      </div>
    </details>
  );
};
