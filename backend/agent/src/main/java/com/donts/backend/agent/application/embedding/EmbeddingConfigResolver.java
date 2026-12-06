package com.donts.backend.agent.application.embedding;

import com.donts.backend.agent.application.embedding.dto.EmbeddingApiStyle;
import com.donts.backend.agent.application.embedding.dto.EmbeddingSettingsRecord;
import com.donts.backend.agent.application.embedding.dto.ResolvedEmbeddingConfig;
import com.donts.backend.agent.application.embedding.port.EmbeddingNetworkPolicy;
import com.donts.backend.agent.application.embedding.port.EmbeddingSettingsStore;
import com.donts.backend.agent.application.model.dto.ModelProviderRecord;
import com.donts.backend.agent.application.model.port.ModelCredentials;
import com.donts.backend.agent.application.model.port.ModelProfileStore;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.net.OutboundProxyConfig;
import com.donts.backend.common.net.OutboundTargetPolicy;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Component;

/** 从账号的模型服务商记录解析、校验并解密可用的 Embedding 配置。 */
@Component
@RequiredArgsConstructor
public class EmbeddingConfigResolver {
  /** 允许的最小输出维度。 */
  public static final int MIN_DIMENSIONS = 64;

  /** 允许的最大输出维度（对齐 pgvector halfvec 上限）。 */
  public static final int MAX_DIMENSIONS = 4000;

  /** 模型 ID 最大字符数。 */
  public static final int MAX_MODEL_NAME_LENGTH = 200;

  /** 端点 URL 最大字符数。 */
  private static final int MAX_ENDPOINT_LENGTH = 2048;

  /** 账号语义检索配置存储。 */
  private final EmbeddingSettingsStore settingsStore;

  /** 模型服务商存储（唯一凭据来源）。 */
  private final ModelProfileStore modelProfiles;

  /** 凭据加解密端口。 */
  private final ModelCredentials credentials;

  /** SSRF 回环放行策略。 */
  private final EmbeddingNetworkPolicy networkPolicy;

  /** 解析指定账号当前已启用且可用的 Embedding 配置；未启用、服务商不可用或端点不合规时返回空。 */
  public Optional<ResolvedEmbeddingConfig> resolveActive(String ownerId) {
    Optional<EmbeddingSettingsRecord> stored = settingsStore.find(ownerId);
    if (stored.isEmpty()) {
      return Optional.empty();
    }
    EmbeddingSettingsRecord record = stored.get();
    if (!record.enabled()
        || StringUtils.isBlank(record.providerId())
        || StringUtils.isBlank(record.modelName())) {
      return Optional.empty();
    }
    try {
      return Optional.of(
          resolveProvider(ownerId, record.providerId(), record.modelName(), record.dimensions()));
    } catch (BusinessException | IllegalArgumentException unavailable) {
      return Optional.empty();
    }
  }

  /** 按指定的服务商 ID、模型名与可选维度解析并执行严格 SSRF 校验与密钥解密。 */
  public ResolvedEmbeddingConfig resolveProvider(
      String ownerId, String providerId, String modelName, Integer dimensions) {
    String cleanProviderId = StringUtils.trimToNull(providerId);
    String cleanModel = normalizeModelName(modelName);
    validateDimensions(dimensions);
    if (cleanProviderId == null || cleanModel == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    ModelProviderRecord provider =
        modelProfiles
            .provider(ownerId, cleanProviderId)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    if (provider.archived() || provider.credential() == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String normalizedUrl = validateAndNormalizeEndpoint(provider.baseUrl());
    EmbeddingApiStyle apiStyle = parseStyle(provider.apiStyle());
    if (!credentials.available()) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    String apiKey =
        credentials.decrypt(ownerId, provider.credentialBinding(), provider.credential());
    if (StringUtils.isBlank(apiKey)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    boolean useProxy =
        provider.useProxy()
            && (apiStyle == EmbeddingApiStyle.GEMINI
                || (apiStyle == EmbeddingApiStyle.OPENAI
                    && OutboundProxyConfig.isOfficialOpenAiEndpoint(normalizedUrl)));
    return ResolvedEmbeddingConfig.builder()
        .ownerId(ownerId)
        .providerId(provider.id())
        .providerName(provider.name())
        .apiStyle(apiStyle)
        .baseUrl(normalizedUrl)
        .apiKey(apiKey)
        .useProxy(useProxy)
        .modelName(cleanModel)
        .requestedDimensions(dimensions)
        .build();
  }

  /** 校验服务商基础地址满足公网 SSRF 策略并移除末尾斜杠。 */
  public String validateAndNormalizeEndpoint(String rawUrl) {
    if (StringUtils.isBlank(rawUrl)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String stripped = rawUrl.strip();
    while (stripped.endsWith("/")) {
      stripped = stripped.substring(0, stripped.length() - 1);
    }
    if (stripped.isEmpty() || stripped.length() > MAX_ENDPOINT_LENGTH) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    try {
      OutboundTargetPolicy.validateEndpointWithoutDns(stripped, networkPolicy.allowLoopbackHttp());
    } catch (IllegalArgumentException rejected) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return stripped;
  }

  /** 规范化并校验向量模型名称。 */
  public static String normalizeModelName(String modelName) {
    String trimmed = StringUtils.trimToNull(modelName);
    if (trimmed == null) {
      return null;
    }
    if (trimmed.length() > MAX_MODEL_NAME_LENGTH
        || trimmed
            .codePoints()
            .anyMatch(cp -> Character.isWhitespace(cp) || Character.isISOControl(cp))) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return trimmed;
  }

  /** 校验可选输出维度范围。 */
  public static void validateDimensions(Integer dimensions) {
    if (dimensions != null && (dimensions < MIN_DIMENSIONS || dimensions > MAX_DIMENSIONS)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  private static EmbeddingApiStyle parseStyle(String providerStyle) {
    try {
      return EmbeddingApiStyle.fromProviderApiStyle(providerStyle);
    } catch (IllegalArgumentException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
