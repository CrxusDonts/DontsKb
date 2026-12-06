package com.donts.backend.agent.infrastructure.engine.model;

import com.donts.backend.agent.application.model.ModelReasoningEffortPolicy;
import com.donts.backend.agent.application.model.ModelReasoningEffortPolicy.GeminiThinkingMode;
import com.donts.backend.agent.application.model.ModelVersions;
import com.donts.backend.agent.application.model.dto.ModelConfiguration;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelRequestBinding;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.net.OutboundProxyConfig;
import com.donts.backend.common.net.OutboundProxyResolver;
import com.google.genai.types.ClientOptions;
import com.google.genai.types.HttpOptions;
import com.google.genai.types.HttpRetryOptions;
import io.agentscope.core.model.*;
import io.agentscope.extensions.model.gemini.GeminiChatModel;
import io.agentscope.extensions.model.openaiofficial.OpenAIResponsesChatModel;
import java.io.IOException;
import java.net.Proxy;
import java.net.URI;
import java.time.Duration;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import org.springframework.stereotype.Component;

/**
 * 按配置装配官方模型；预算和临时记忆由原生模型钩子接入。
 */
@Component
@RequiredArgsConstructor
public class AgentModelFactory {
  /** Gemini HTTP 建连超时上限，避免将长推理读取超时误用于死链建连等待。 */
  private static final Duration GEMINI_CONNECT_TIMEOUT = Duration.ofSeconds(15);

  /** Gemini HTTP 写入超时上限。 */
  private static final Duration GEMINI_WRITE_TIMEOUT = Duration.ofSeconds(30);

  /** 多次模型调用共享连接池，凭据和代理拦截器只绑定各自模型实例。 */
  private static final OkHttpClient GEMINI_HTTP =
      new OkHttpClient.Builder()
          .proxy(Proxy.NO_PROXY)
          .followRedirects(false)
          .followSslRedirects(false)
          .retryOnConnectionFailure(false)
          .build();

  /**
   * 账号当前配置与任务冻结版本的权威入口。
   */
  private final ModelVersions modelSettings;

  /** 按可信账号解析出站代理。 */
  private final OutboundProxyResolver proxyResolver;

  /** 根据已提交的不可变请求绑定创建本次模型。 */
  public Model createBound(ModelRequestBinding binding) {
    return createBound(binding, null);
  }

  public Model createBound(ModelRequestBinding binding, ModelRequestObservation observation) {
    return create(binding.ownerId(), binding.model().version(), binding.options(), observation);
  }

  /** 按会话或任务已确认的模型版本及输出限额构造无状态模型。 */
  public Model create(String ownerId, String version, ModelExecutionOptions selected) {
    return create(ownerId, version, selected, null);
  }

  private Model create(
      String ownerId,
      String version,
      ModelExecutionOptions selected,
      ModelRequestObservation observation) {
    if (selected == null) {
      throw new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE);
    }
    ModelConfiguration config =
        modelSettings
            .pinned(ownerId, version)
            .orElseThrow(() -> new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE));
    if (!config.enabled()) {
      throw new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE);
    }
    if (observation != null) {
      observation.configure(
          config.apiStyle(), config.baseUrl(), config.modelName(), config.useProxy());
    }
    return buildModel(
        config,
        modelSettings.key(config),
        selected.maxOutputTokens(),
        selected.reasoningEffort(),
        null,
        Duration.ofSeconds(selected.requestTimeoutSeconds()),
        proxyResolver,
        observation);
  }

  public static Model buildModel(
      ModelConfiguration config,
      String apiKey,
      int maxOutputTokens,
      String reasoningEffort,
      Double temperature,
      Duration timeout,
      OutboundProxyResolver proxyResolver) {
    return buildModel(
        config,
        apiKey,
        maxOutputTokens,
        reasoningEffort,
        temperature,
        timeout,
        proxyResolver,
        null);
  }

  private static Model buildModel(
      ModelConfiguration config,
      String apiKey,
      int maxOutputTokens,
      String reasoningEffort,
      Double temperature,
      Duration timeout,
      OutboundProxyResolver proxyResolver,
      ModelRequestObservation observation) {
    if (ModelReasoningEffortPolicy.API_STYLE_RESPONSES.equals(config.apiStyle())) {
      return buildResponsesModelForConfig(
          config, apiKey, maxOutputTokens, reasoningEffort, temperature, timeout, proxyResolver);
    }
    if (!ModelReasoningEffortPolicy.API_STYLE_GEMINI.equals(config.apiStyle())) {
      throw new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE);
    }
    GeminiThinkingMode thinkingMode =
        ModelReasoningEffortPolicy.geminiThinkingMode(config.modelName());
    if ((config.reasoningSummary() || reasoningEffort != null)
        && thinkingMode == GeminiThinkingMode.UNSUPPORTED) {
      throw new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE);
    }
    if (reasoningEffort != null
        && !ModelReasoningEffortPolicy.isAllowedEffort(
            ModelReasoningEffortPolicy.API_STYLE_GEMINI, config.modelName(), reasoningEffort)) {
      throw new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE);
    }
    return buildGeminiModel(
        config,
        apiKey,
        maxOutputTokens,
        reasoningEffort,
        temperature,
        timeout,
        proxyResolver,
        observation);
  }

  private static Model buildGeminiModel(
      ModelConfiguration config,
      String apiKey,
      int maxOutputTokens,
      String reasoningEffort,
      Double temperature,
      Duration timeout,
      OutboundProxyResolver proxyResolver,
      ModelRequestObservation observation) {
    OutboundProxyConfig proxy =
        config.useProxy()
            ? proxyResolver
                .resolve(config.ownerId())
                .orElseThrow(() -> new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE))
            : null;
    Duration connectTimeout =
        timeout.compareTo(GEMINI_CONNECT_TIMEOUT) < 0 ? timeout : GEMINI_CONNECT_TIMEOUT;
    Duration writeTimeout =
        timeout.compareTo(GEMINI_WRITE_TIMEOUT) < 0 ? timeout : GEMINI_WRITE_TIMEOUT;
    OkHttpClient.Builder http =
        GEMINI_HTTP
            .newBuilder()
            .callTimeout(timeout)
            .connectTimeout(connectTimeout)
            .readTimeout(timeout)
            .writeTimeout(writeTimeout);
    if (observation != null) {
      http.addInterceptor(observation::observeGeminiRequest);
    }
    if (proxy != null) {
      http.addInterceptor(
          chain -> {
            Request request = chain.request();
            if (!request.url().isHttps()) {
              throw new IOException("Model proxy requires HTTPS target");
            }
            Request relayed =
                request
                    .newBuilder()
                    .url(proxy.proxyUri(request.url().toString()).toString())
                    .header(OutboundProxyConfig.PROXY_AUTH_HEADER, proxy.bearerHeaderValue())
                    .build();
            return chain.proceed(relayed);
          });
    }
    OkHttpClient transport = http.build();
    ClientOptions clientOptions = ClientOptions.builder().customHttpClient(transport).build();
    HttpRetryOptions retry = HttpRetryOptions.builder().attempts(1).build();
    HttpOptions httpOptions =
        HttpOptions.builder().timeout((int) timeout.toMillis()).retryOptions(retry).build();
    ExecutionConfig execution = ExecutionConfig.builder().maxAttempts(1).timeout(timeout).build();
    GenerateOptions.Builder options =
        GenerateOptions.builder().maxTokens(maxOutputTokens).executionConfig(execution);
    if (reasoningEffort != null) {
      options.reasoningEffort(reasoningEffort);
    }
    if (temperature != null) {
      options.temperature(temperature);
    }
    GenerateOptions configuredOptions = options.build();
    return GeminiChatModel.builder()
        .formatter(
            new GeminiVisualFormatter(observation, config.modelName(), config.reasoningSummary()))
        .apiKey(apiKey)
        .baseUrl(config.baseUrl())
        .modelName(config.modelName())
        .streamEnabled(true)
        .httpOptions(httpOptions)
        .clientOptions(clientOptions)
        .defaultOptions(configuredOptions)
        .build();
  }

  private static OpenAIResponsesChatModel buildResponsesModelForConfig(
      ModelConfiguration config,
      String apiKey,
      int maxOutputTokens,
      String reasoningEffort,
      Double temperature,
      Duration timeout,
      OutboundProxyResolver proxyResolver) {
    String effectiveBaseUrl = config.baseUrl();
    Map<String, String> additionalHeaders = Map.of();
    if (config.useProxy()) {
      if (!OutboundProxyConfig.isOfficialOpenAiEndpoint(config.baseUrl())) {
        throw new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE);
      }
      OutboundProxyConfig proxy =
          proxyResolver
              .resolve(config.ownerId())
              .orElseThrow(() -> new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE));
      URI targetUri = URI.create(config.baseUrl().strip());
      effectiveBaseUrl = proxy.openaiUri(targetUri.getRawPath()).toString();
      additionalHeaders = Map.of(OutboundProxyConfig.PROXY_AUTH_HEADER, proxy.bearerHeaderValue());
    }
    return buildResponsesModel(
        effectiveBaseUrl,
        config.modelName(),
        apiKey,
        config.reasoningSummary(),
        maxOutputTokens,
        reasoningEffort,
        temperature,
        timeout,
        additionalHeaders);
  }

  /**
   * 构建使用官方 Responses 公开 Builder 的无状态流式模型。
   *
   * @param baseUrl 服务端 API 基础地址
   * @param modelName 模型名称
   * @param apiKey 鉴权密钥
   * @param reasoningSummary 是否请求服务端返回推理摘要
   * @param maxOutputTokens 单次生成最大输出 token 数
   * @param reasoningEffort 可选推理强度
   * @param temperature 可选采样温度，为 null 时不下发
   * @param timeout 单次请求超时时长
   * @return 官方 Responses 流式模型实例
   */
  public static OpenAIResponsesChatModel buildResponsesModel(
      String baseUrl,
      String modelName,
      String apiKey,
      boolean reasoningSummary,
      int maxOutputTokens,
      String reasoningEffort,
      Double temperature,
      Duration timeout) {
    return buildResponsesModel(
        baseUrl,
        modelName,
        apiKey,
        reasoningSummary,
        maxOutputTokens,
        reasoningEffort,
        temperature,
        timeout,
        Map.of());
  }

  private static OpenAIResponsesChatModel buildResponsesModel(
      String baseUrl,
      String modelName,
      String apiKey,
      boolean reasoningSummary,
      int maxOutputTokens,
      String reasoningEffort,
      Double temperature,
      Duration timeout,
      Map<String, String> additionalHeaders) {
    ExecutionConfig execution = ExecutionConfig.builder().maxAttempts(1).timeout(timeout).build();
    GenerateOptions.Builder optionBuilder =
        GenerateOptions.builder().maxTokens(maxOutputTokens).executionConfig(execution);
    if (reasoningEffort != null) {
      optionBuilder.reasoningEffort(reasoningEffort);
    }
    if (temperature != null) {
      optionBuilder.temperature(temperature);
    }
    GenerateOptions options = optionBuilder.build();
    Map<String, Object> parameters =
        reasoningSummary
            ? Map.of("store", false, "reasoning.summary", "auto")
            : Map.of("store", false);
    GenerateOptions connection =
        GenerateOptions.builder().apiKey(apiKey).baseUrl(baseUrl).modelName(modelName).stream(true)
            .additionalBodyParams(parameters)
            .build();
    GenerateOptions configured = GenerateOptions.mergeOptions(connection, options);
    OpenAIResponsesChatModel.Builder modelBuilder =
        OpenAIResponsesChatModel.builder().generateOptions(configured).modelName(modelName);
    if (additionalHeaders != null && !additionalHeaders.isEmpty()) {
      modelBuilder.additionalHeaders(additionalHeaders);
    }
    return modelBuilder.build();
  }
}
