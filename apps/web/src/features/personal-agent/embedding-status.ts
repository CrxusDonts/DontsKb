import type { AgentEmbeddingSettings } from './personal-agent-api';

const EMBEDDING_ERROR_MESSAGES: Record<string, string> = {
  auth_failed: '鉴权失败，请检查所选服务商的 API Key 是否有效。',
  rate_limited: '上游服务触发限流，请稍后再试。',
  timeout: '连接超时，请检查网络或代理设置后重试。',
  endpoint_unreachable: '无法连接到服务商端点，请检查地址与网络连通性。',
  proxy_unavailable: '出站代理不可用，请检查服务商的代理配置或连接与授权设置。',
  invalid_endpoint: '服务商地址无效或受安全策略限制，不支持内网或保留地址。',
  invalid_request: '上游拒绝了请求，请检查模型名称与输出维度是否受支持。',
  invalid_response: '上游返回的向量格式无效，请确认所选为向量模型。',
  upstream_error: '上游服务暂时不可用，请稍后重试。',
};

export function formatEmbeddingErrorCode(errorCode?: string | null): string {
  if (errorCode && errorCode in EMBEDDING_ERROR_MESSAGES) {
    return EMBEDDING_ERROR_MESSAGES[errorCode]!;
  }
  return '连接测试失败，请检查服务商与模型配置后重试。';
}

export function embeddingStatusBadge(state: AgentEmbeddingSettings['status']['state']): {
  label: string;
  tone: 'neutral' | 'primary' | 'success' | 'warning' | 'danger';
} {
  switch (state) {
    case 'ready':
      return { label: '已就绪', tone: 'success' };
    case 'indexing':
      return { label: '后台索引中', tone: 'primary' };
    case 'provider_unavailable':
      return { label: '服务商不可用', tone: 'warning' };
    case 'error':
      return { label: '索引异常', tone: 'danger' };
    default:
      return { label: '未启用', tone: 'neutral' };
  }
}

export function formatEmbeddingIndexSummary(settings: AgentEmbeddingSettings): string {
  const { status } = settings;
  const dimSuffix = status.activeDimensions != null ? ` · ${status.activeDimensions} 维` : '';
  const progress = `记忆 ${status.indexedMemories}/${status.totalMemories} · 历史任务 ${status.indexedEpisodes}/${status.totalEpisodes}`;
  switch (status.state) {
    case 'ready':
      return `已就绪 · ${progress}${dimSuffix}`;
    case 'indexing':
      return `后台索引中 · ${progress}${dimSuffix}`;
    case 'provider_unavailable':
      return '服务商不可用 · 请重新选择下方服务商或关闭语义检索';
    case 'error':
      return `后台索引异常 · ${formatEmbeddingErrorCode(status.lastErrorCode)}（${progress}）`;
    default:
      return '未启用 · 开启后为长期记忆与历史任务提供语义召回，复用下方服务商凭据。';
  }
}

export function formatMemoryEmbeddingSummary(settings: AgentEmbeddingSettings): string {
  const { status } = settings;
  const provider = settings.providerName || '未指定服务商';
  const model = settings.modelName || '未指定模型';
  const memoryProgress = `已索引 ${status.indexedMemories}/${status.totalMemories}`;
  const episodeSuffix = status.totalEpisodes > 0 ? ` · 历史任务 ${status.indexedEpisodes}/${status.totalEpisodes}` : '';
  switch (status.state) {
    case 'ready':
      return `已启用 · ${provider} · ${model} · ${memoryProgress}${episodeSuffix}`;
    case 'indexing':
      return `后台索引中 · ${provider} · ${model} · ${memoryProgress}${episodeSuffix}`;
    case 'provider_unavailable':
      return '服务商不可用 · 请前往模型服务重新选择服务商';
    case 'error':
      return `索引异常 · ${formatEmbeddingErrorCode(status.lastErrorCode)}`;
    default:
      return '未启用 · 开启后可按语义召回长期记忆与历史任务';
  }
}
