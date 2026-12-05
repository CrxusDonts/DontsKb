package com.donts.backend.agent.infrastructure.engine.observability;

import io.opentelemetry.api.OpenTelemetry;
import io.opentelemetry.api.common.AttributeKey;
import io.opentelemetry.api.common.Attributes;
import io.opentelemetry.api.common.AttributesBuilder;
import io.opentelemetry.exporter.otlp.http.trace.OtlpHttpSpanExporter;
import io.opentelemetry.instrumentation.reactor.v3_1.ContextPropagationOperator;
import io.opentelemetry.sdk.OpenTelemetrySdk;
import io.opentelemetry.sdk.common.CompletableResultCode;
import io.opentelemetry.sdk.resources.Resource;
import io.opentelemetry.sdk.trace.SdkTracerProvider;
import io.opentelemetry.sdk.trace.SpanLimits;
import io.opentelemetry.sdk.trace.export.BatchSpanProcessor;
import java.time.Duration;
import java.util.concurrent.TimeUnit;
import lombok.extern.slf4j.Slf4j;

/**
 * 独立受管的 Langfuse OpenTelemetry SDK 生命周期句柄；不注册全局 OTel，配置缺失或非法时自动降级为 no-op。
 */
@Slf4j
public final class LangfuseSdkHandle implements AutoCloseable {
  /** 上报给 Langfuse 的服务名资源键。 */
  private static final AttributeKey<String> SERVICE_NAME_KEY =
      AttributeKey.stringKey("service.name");

  /** 上报给 Langfuse 的部署环境资源键。 */
  private static final AttributeKey<String> DEPLOYMENT_ENV_KEY =
      AttributeKey.stringKey("deployment.environment.name");

  /** 固定服务名称。 */
  private static final String SERVICE_NAME = "donts-backend";

  /** Langfuse OTLP v4 实时接入请求头名。 */
  private static final String HEADER_INGESTION_VERSION = "x-langfuse-ingestion-version";

  /** Langfuse OTLP v4 协议版本号。 */
  private static final String INGESTION_VERSION_V4 = "4";

  /** HTTP 鉴权头名称。 */
  private static final String HEADER_AUTHORIZATION = "Authorization";

  /** OTLP 压缩算法名称。 */
  private static final String COMPRESSION_GZIP = "gzip";

  /** 单属性字符上限（2 MiB 字符），避免正常长 Prompt 与工具结果被 OTel 默认限额截断。 */
  private static final int MAX_ATTRIBUTE_VALUE_LENGTH = 2 * 1024 * 1024;

  /** 单 Span 最大属性数。 */
  private static final int MAX_NUMBER_OF_ATTRIBUTES = 128;

  /** 停机时刷新缓冲队列的默认等待上限。 */
  private static final Duration SHUTDOWN_FLUSH_TIMEOUT = Duration.ofSeconds(5);

  /** Reactor OTel 上下文传播钩子是否已在当前 JVM 注册。 */
  private static volatile boolean reactorHookRegistered = false;

  /** 对外暴露的 OpenTelemetry 实例（关闭或降级时为 OpenTelemetry.noop()）。 */
  private final OpenTelemetry openTelemetry;

  /** 启用时持有的 SdkTracerProvider，用于刷新与优雅停机；降级时为 null。 */
  private final SdkTracerProvider tracerProvider;

  /** 归一化后的环境标识，可为空。 */
  private final String environment;

  private LangfuseSdkHandle(
      OpenTelemetry openTelemetry, SdkTracerProvider tracerProvider, String environment) {
    this.openTelemetry = openTelemetry;
    this.tracerProvider = tracerProvider;
    this.environment = environment;
  }

  /**
   * 创建静默关闭的 no-op 句柄。
   *
   * @return 零开销的 no-op 句柄
   */
  public static LangfuseSdkHandle noop() {
    return new LangfuseSdkHandle(OpenTelemetry.noop(), null, null);
  }

  /**
   * 按配置装配 Langfuse OpenTelemetry SDK；配置不完整或校验失败时仅打安全日志并降级为 no-op，绝不阻断应用启动。
   *
   * @param properties Langfuse 导出属性
   * @param allowLoopbackHttp 是否允许测试环境使用本机回环 HTTP
   * @return 受管生命周期句柄
   */
  public static LangfuseSdkHandle create(
      LangfuseTracingProperties properties, boolean allowLoopbackHttp) {
    if (properties == null || !properties.isActive()) {
      if (properties != null && Boolean.TRUE.equals(properties.getEnabled())) {
        log.warn("Langfuse 追踪已显式启用但配置不完整，已自动降级为关闭状态");
      }
      return noop();
    }
    String endpoint;
    try {
      endpoint = properties.resolvedTracesEndpoint(allowLoopbackHttp);
    } catch (IllegalArgumentException invalid) {
      log.warn("Langfuse 端点配置无效，已自动降级为关闭状态：reason={}", invalid.getMessage());
      return noop();
    }
    try {
      Duration exportTimeout =
          positiveOrDefault(properties.getExportTimeout(), Duration.ofSeconds(10));
      Duration scheduleDelay =
          positiveOrDefault(properties.getScheduleDelay(), Duration.ofSeconds(2));
      int queueSize = properties.getMaxQueueSize() > 0 ? properties.getMaxQueueSize() : 2048;
      int batchSize =
          properties.getMaxExportBatchSize() > 0 ? properties.getMaxExportBatchSize() : 64;
      OtlpHttpSpanExporter exporter =
          OtlpHttpSpanExporter.builder()
              .setEndpoint(endpoint)
              .setCompression(COMPRESSION_GZIP)
              .setTimeout(exportTimeout)
              .addHeader(HEADER_AUTHORIZATION, properties.basicAuthHeaderValue())
              .addHeader(HEADER_INGESTION_VERSION, INGESTION_VERSION_V4)
              .build();
      BatchSpanProcessor processor =
          BatchSpanProcessor.builder(exporter)
              .setScheduleDelay(scheduleDelay)
              .setExporterTimeout(exportTimeout)
              .setMaxQueueSize(queueSize)
              .setMaxExportBatchSize(Math.min(batchSize, queueSize))
              .build();
      String env = properties.effectiveEnvironment();
      AttributesBuilder resourceAttributes =
          Attributes.builder().put(SERVICE_NAME_KEY, SERVICE_NAME);
      if (env != null) {
        resourceAttributes.put(DEPLOYMENT_ENV_KEY, env);
      }
      Attributes builtResourceAttributes = resourceAttributes.build();
      Resource resource = Resource.getDefault().merge(Resource.create(builtResourceAttributes));
      SpanLimits limits =
          SpanLimits.builder()
              .setMaxAttributeValueLength(MAX_ATTRIBUTE_VALUE_LENGTH)
              .setMaxNumberOfAttributes(MAX_NUMBER_OF_ATTRIBUTES)
              .build();
      SdkTracerProvider provider =
          SdkTracerProvider.builder()
              .setResource(resource)
              .setSpanLimits(limits)
              .addSpanProcessor(processor)
              .build();
      OpenTelemetrySdk sdk = OpenTelemetrySdk.builder().setTracerProvider(provider).build();
      ensureReactorPropagationHook();
      log.info(
          "Langfuse OpenTelemetry 追踪已启用：endpoint={}, environment={}",
          endpoint,
          env == null ? "default" : env);
      return new LangfuseSdkHandle(sdk, provider, env);
    } catch (RuntimeException failure) {
      log.warn(
          "Langfuse OpenTelemetry 初始化失败，已自动降级为关闭状态：cause={}", failure.getClass().getSimpleName());
      return noop();
    }
  }

  /**
   * 返回受管的 OpenTelemetry 实例。
   *
   * @return 启用时为独立 SDK，禁用时为 no-op 实例
   */
  public OpenTelemetry openTelemetry() {
    return openTelemetry;
  }

  /**
   * 判断 Langfuse 导出器是否已成功启用。
   *
   * @return 已启用返回 true
   */
  public boolean isEnabled() {
    return tracerProvider != null;
  }

  /**
   * 返回配置的环境标签，未设置时为空。
   *
   * @return 环境名称或 null
   */
  public String environment() {
    return environment;
  }

  /**
   * 显式触发批量队列刷新，供优雅停机与测试验证使用；导出异常时不向调用方抛错。
   *
   * @param timeout 最长等待时间
   * @return 刷新完成且成功返回 true
   */
  public boolean forceFlush(Duration timeout) {
    if (tracerProvider == null) {
      return true;
    }
    Duration bounded = positiveOrDefault(timeout, SHUTDOWN_FLUSH_TIMEOUT);
    try {
      CompletableResultCode result = tracerProvider.forceFlush();
      result.join(bounded.toMillis(), TimeUnit.MILLISECONDS);
      return result.isSuccess();
    } catch (RuntimeException ignored) {
      return false;
    }
  }

  @Override
  public void close() {
    if (tracerProvider == null) {
      return;
    }
    forceFlush(SHUTDOWN_FLUSH_TIMEOUT);
    try {
      tracerProvider.shutdown().join(SHUTDOWN_FLUSH_TIMEOUT.toMillis(), TimeUnit.MILLISECONDS);
    } catch (RuntimeException ignored) {
      /* 停机关闭失败不阻断应用退出。 */
    }
  }

  private static Duration positiveOrDefault(Duration candidate, Duration fallback) {
    return candidate != null && !candidate.isZero() && !candidate.isNegative()
        ? candidate
        : fallback;
  }

  static void ensureReactorPropagationHook() {
    if (reactorHookRegistered) {
      return;
    }
    synchronized (LangfuseSdkHandle.class) {
      if (!reactorHookRegistered) {
        ContextPropagationOperator.builder().build().registerOnEachOperator();
        reactorHookRegistered = true;
      }
    }
  }
}
