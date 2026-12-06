package com.donts.backend.agent.application.embedding.dto;

import java.util.Locale;

/** 语义检索 Embedding 上游协议类型。 */
public enum EmbeddingApiStyle {
  /** OpenAI 兼容协议（{@code POST /embeddings}）。 */
  OPENAI("openai"),
  /** Google Gemini 原生协议（{@code :embedContent} / {@code :batchEmbedContents}）。 */
  GEMINI("gemini");

  /** 协议持久化与指纹编码。 */
  private final String code;

  EmbeddingApiStyle(String code) {
    this.code = code;
  }

  /** 返回小写协议编码。 */
  public String code() {
    return code;
  }

  /** 将模型服务商协议风格映射为对应的 Embedding 协议。 */
  public static EmbeddingApiStyle fromProviderApiStyle(String providerApiStyle) {
    if (providerApiStyle == null) {
      throw new IllegalArgumentException("Missing provider apiStyle");
    }
    String normalized = providerApiStyle.strip().toLowerCase(Locale.ROOT);
    return switch (normalized) {
      case "responses", "openai" -> OPENAI;
      case "gemini" -> GEMINI;
      default -> throw new IllegalArgumentException("Unsupported provider apiStyle");
    };
  }
}
