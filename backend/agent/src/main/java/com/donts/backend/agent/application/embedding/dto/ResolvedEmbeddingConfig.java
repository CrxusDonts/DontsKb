package com.donts.backend.agent.application.embedding.dto;

import com.donts.backend.agent.domain.task.service.ContentDigests;
import lombok.Builder;

/**
 * 解析并解密后的可用 Embedding 调用配置（敏感密钥不出现在 {@link #toString()} 中）。
 *
 * @param ownerId 所属账号标识
 * @param providerId 引用的服务商标识
 * @param providerName 服务商展示名称
 * @param apiStyle 规范化后的 Embedding 协议类型
 * @param baseUrl 规范化后的基础地址（无末尾斜杠）
 * @param apiKey 已解密的上游密钥
 * @param useProxy Gemini 或官方 OpenAI（{@code api.openai.com}）协议下是否经账号出站代理转发
 * @param modelName 向量模型 ID
 * @param requestedDimensions 可选期望输出维度
 */
@Builder
public record ResolvedEmbeddingConfig(
    String ownerId,
    String providerId,
    String providerName,
    EmbeddingApiStyle apiStyle,
    String baseUrl,
    String apiKey,
    boolean useProxy,
    String modelName,
    Integer requestedDimensions) {

  /** 脱敏构造器，避免日志或异常输出明文密钥。 */
  public static class ResolvedEmbeddingConfigBuilder {
    @Override
    public String toString() {
      return "ResolvedEmbeddingConfigBuilder[apiKey=REDACTED]";
    }
  }

  /** 生成缓存隔离键（不包含明文密钥）。 */
  public String configKey() {
    String dimPart = requestedDimensions == null ? "" : requestedDimensions.toString();
    return apiStyle.code() + "|" + baseUrl + "|" + modelName + "|" + dimPart;
  }

  /** 按上游实际返回的向量维度生成不可变的向量空间指纹。 */
  public String fingerprintForDimension(int actualDim) {
    return ContentDigests.sha256(
        apiStyle.code() + "|" + baseUrl + "|" + modelName + "|" + actualDim);
  }

  @Override
  public String toString() {
    return "ResolvedEmbeddingConfig[ownerId="
        + ownerId
        + ", providerId="
        + providerId
        + ", apiStyle="
        + apiStyle
        + ", modelName="
        + modelName
        + ", apiKey=REDACTED]";
  }
}
