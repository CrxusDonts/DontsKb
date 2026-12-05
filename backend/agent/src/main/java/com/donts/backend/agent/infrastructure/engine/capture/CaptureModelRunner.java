package com.donts.backend.agent.infrastructure.engine.capture;

import com.donts.backend.agent.application.capture.CaptureEnrichmentParser;
import com.donts.backend.agent.application.model.dto.ModelCatalogHead;
import com.donts.backend.agent.application.model.dto.ModelConfiguration;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelProfileView;
import com.donts.backend.agent.application.model.port.ModelCredentials;
import com.donts.backend.agent.application.model.port.ModelProfileStore;
import com.donts.backend.agent.infrastructure.engine.capture.CaptureWebLookup.ActiveLookup;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.engine.observability.TraceRequest;
import com.donts.backend.capture.api.CaptureAiEnricher.EnrichmentRequest;
import com.donts.backend.common.net.OutboundProxyResolver;
import io.opentelemetry.api.trace.Span;
import io.opentelemetry.context.Scope;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicBoolean;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.apache.commons.lang3.exception.ExceptionUtils;

/**
 * 收集卡片后台理解的模型解析与执行运行器。
 *
 * <p>负责按账号解析默认模型与凭据、通过 {@link CaptureModelInvoker} 在共享截止时间预算内执行温度/工具/视觉多策略回退，
 * 并通过 {@link CaptureModelErrorClassifier} 将上游异常脱敏归类为固定受控错误码。
 */
@Slf4j
final class CaptureModelRunner {
  /**
   * 含温度回退与纯文本视觉降级在内的单次理解总时间预算（小于 120 秒后台租约）。
   */
  static final Duration TOTAL_DEADLINE = Duration.ofSeconds(70);

  /**
   * 模型目录未提供输出选项时的默认输出 token 上限。
   */
  private static final int DEFAULT_MAX_OUTPUT_TOKENS = 4096;

  /**
   * 包含温度、工具与视觉回退在内的最大模型调用尝试次数。
   */
  private static final int MAX_FALLBACK_ATTEMPTS = 4;

  /**
   * 不发送推理强度的固定选项标识。
   */
  private static final String EFFORT_NONE = "none";

  /**
   * 凭据解密失败或为空时的受控错误码。
   */
  private static final String ERROR_CREDENTIAL_UNAVAILABLE = "model_credential_unavailable";

  /**
   * 账号模型目录与版本配置读取端口。
   */
  private final ModelProfileStore modelProfiles;

  /**
   * 模型凭据解密端口。
   */
  private final ModelCredentials credentials;

  /**
   * Langfuse OTel 追踪门面。
   */
  private final AgentTracer tracer;

  /**
   * 单次模型尝试调用执行器。
   */
  private final CaptureModelInvoker invoker;

  CaptureModelRunner(
      ModelProfileStore modelProfiles,
      ModelCredentials credentials,
      CaptureEnrichmentParser parser,
      CaptureWebLookup webLookup,
      OutboundProxyResolver proxyResolver,
      AgentTracer tracer) {
    this.modelProfiles = modelProfiles;
    this.credentials = credentials;
    this.tracer = tracer == null ? AgentTracer.noop() : tracer;
    this.invoker = new CaptureModelInvoker(parser, webLookup, proxyResolver, this.tracer);
  }

  /**
   * 解析账号当前可用的默认模型配置与明文 API Key，并判定本次是否可发送图片样本。
   *
   * @param ownerId 可信所属账号标识
   * @param captureId 收集卡片标识（仅用于脱敏日志关联）
   * @param hasImages 卡片请求是否附带图片样本
   * @param hasText 卡片请求是否包含有效文本上下文
   * @return 模型解析结果（跳过、受控失败或就绪）
   */
  ModelResolution resolveModel(
      String ownerId, String captureId, boolean hasImages, boolean hasText) {
    // 1. 查询账号默认模型目录头、启用配置视图与不可变版本配置，缺失或停用时静默跳过。
    Optional<ResolvedDefaultModel> resolvedOpt = resolveDefaultModel(ownerId);
    if (resolvedOpt.isEmpty()) {
      return new ModelResolution.Skipped();
    }
    ModelProfileView profile = resolvedOpt.get().profile();
    ModelConfiguration config = resolvedOpt.get().config();

    // 2. 在解密凭据前先校验显式视觉能力标记：纯图片卡片且显式禁用视觉时直接跳过，避免无谓解密。
    boolean visionExplicitlyDisabled = Boolean.FALSE.equals(profile.supportsVision());
    boolean canUseImages = hasImages && !visionExplicitlyDisabled;
    if (hasImages && visionExplicitlyDisabled && !hasText) {
      return new ModelResolution.Skipped();
    }

    // 3. 解密账号模型凭据，解密失败或明文为空时记录脱敏告警并返回受控错误码。
    String apiKey;
    try {
      String credentialOwner = StringUtils.isBlank(config.ownerId()) ? ownerId : config.ownerId();
      apiKey =
          credentials.decrypt(credentialOwner, config.credentialBinding(), config.credential());
    } catch (RuntimeException failure) {
      log.warn("收集卡片 AI 理解凭据不可用，captureId={}，异常={}", captureId, failure.getClass().getSimpleName());
      return new ModelResolution.Failed(ERROR_CREDENTIAL_UNAVAILABLE);
    }
    if (StringUtils.isBlank(apiKey)) {
      return new ModelResolution.Failed(ERROR_CREDENTIAL_UNAVAILABLE);
    }
    return new ModelResolution.Ready(profile, config, apiKey, canUseImages);
  }

  /**
   * 在共享截止时间内执行模型调用，按上游错误特征自动完成温度、工具调用与纯文本视觉降级回退。
   *
   * @param request 收集卡片理解请求
   * @param readyModel 已解析的模型配置与凭据
   * @param hasText 卡片是否具备文本上下文（决定视觉不受支持时能否降级纯文本）
   * @param initialLookup 可选 Tavily 联网连接快照
   * @param totalDeadline 本次理解的共享总超时预算
   * @return 原始模型输出或归类后的受控失败码
   */
  RunOutcome execute(
      EnrichmentRequest request,
      ModelResolution.Ready readyModel,
      boolean hasText,
      ActiveLookup initialLookup,
      Duration totalDeadline) {
    Map<String, Object> metadata = new LinkedHashMap<>();
    if (request.captureId() != null) {
      metadata.put("capture_id", request.captureId());
    }
    metadata.put("web_lookup_enabled", initialLookup != null);
    metadata.put("has_text", hasText);
    TraceRequest traceRequest =
        TraceRequest.builder()
            .spanName("dontskb.capture.enrich")
            .traceName("agent.capture.enrich")
            .observationType("agent")
            .sessionId(request.captureId())
            .userId(request.ownerId())
            .input(request.rawText() != null ? request.rawText() : request.sourceUrl())
            .metadata(metadata)
            .build();
    Span rootSpan = tracer.startSpan(traceRequest);
    try (Scope ignored = rootSpan.makeCurrent()) {
      RunOutcome outcome =
          executeWithFallback(request, readyModel, hasText, initialLookup, totalDeadline);
      if (outcome instanceof RunOutcome.Completed completed) {
        tracer.finishSpan(rootSpan, completed.rawOutput(), AgentTracer.LEVEL_DEFAULT, "completed");
      } else if (outcome instanceof RunOutcome.Failed failed) {
        tracer.finishSpan(
            rootSpan, failed.errorCode(), AgentTracer.LEVEL_ERROR, failed.errorCode());
      } else {
        tracer.finishSpan(
            rootSpan, "insufficient_material", AgentTracer.LEVEL_DEFAULT, "insufficient_material");
      }
      return outcome;
    } catch (RuntimeException | Error failure) {
      tracer.failSpan(rootSpan, failure);
      throw failure;
    } finally {
      rootSpan.end();
    }
  }

  /**
   * 检测当前线程或异常因果链是否携带中断信号。
   *
   * @param error 捕获到的异常
   * @return 若线程已中断或因果链含中断异常则返回 true
   */
  static boolean isInterrupted(Throwable error) {
    return CaptureModelErrorClassifier.isInterrupted(error);
  }

  private RunOutcome executeWithFallback(
      EnrichmentRequest request,
      ModelResolution.Ready readyModel,
      boolean hasText,
      ActiveLookup initialLookup,
      Duration totalDeadline) {
    // 1. 从模型目录选项推导推理强度、初始采样温度策略与最大输出 token，并冻结共享总截止时间。
    ModelExecutionOptions profileOptions = readyModel.profile().options();
    String reasoningEffort =
        profileOptions == null ? null : StringUtils.stripToNull(profileOptions.reasoningEffort());
    boolean useTemperature =
        reasoningEffort == null || EFFORT_NONE.equalsIgnoreCase(reasoningEffort);
    boolean useImages = readyModel.canUseImages();
    ActiveLookup useLookup = initialLookup;
    int maxOutputTokens = resolveMaxOutputTokens(profileOptions, reasoningEffort);
    long deadlineNanos = System.nanoTime() + totalDeadline.toNanos();

    // 2. 最多执行 4 次尝试：遇到温度/工具/图片参数不受支持时逐项降级重试，但始终受同一总截止时间约束。
    for (int attempt = 0; attempt < MAX_FALLBACK_ATTEMPTS; attempt++) {
      if (attempt > 0
          && CaptureModelInvoker.remainingMillis(deadlineNanos)
              < CaptureModelInvoker.MIN_ATTEMPT_BUDGET_MILLIS) {
        return new RunOutcome.Failed(CaptureModelErrorClassifier.ERROR_MODEL_TIMEOUT);
      }
      if (!useImages && !hasText && useLookup == null) {
        return new RunOutcome.InsufficientMaterial();
      }
      AttemptPlan plan =
          new AttemptPlan(maxOutputTokens, reasoningEffort, useTemperature, useImages, useLookup);
      try {
        AtomicBoolean receivedWebContent = new AtomicBoolean();
        String rawOutput =
            invoker.invokeOnce(request, readyModel, plan, deadlineNanos, receivedWebContent);
        return new RunOutcome.Completed(
            rawOutput, useImages, receivedWebContent.get(), readyModel.config().modelName());
      } catch (RuntimeException failure) {
        // 停机或取消中断必须原样传播并恢复中断标志，绝不转为失败扣减重试次数。
        if (CaptureModelErrorClassifier.isInterrupted(failure)) {
          Thread.currentThread().interrupt();
          throw failure;
        }
        if (useTemperature && CaptureModelErrorClassifier.isTemperatureUnsupportedError(failure)) {
          useTemperature = false;
          continue;
        }
        if (useLookup != null && CaptureModelErrorClassifier.isToolUnsupportedError(failure)) {
          log.info("收集卡片默认模型不支持工具调用，已降级为直接理解，captureId={}", request.captureId());
          useLookup = null;
          continue;
        }
        if (useImages && CaptureModelErrorClassifier.isImageUnsupportedError(failure)) {
          if (!hasText && (useLookup == null || StringUtils.isBlank(request.sourceUrl()))) {
            log.warn("收集卡片仅有图片且默认模型不支持图片输入，captureId={}", request.captureId());
            return new RunOutcome.Failed(CaptureModelErrorClassifier.ERROR_VISION_UNSUPPORTED);
          }
          log.info("收集卡片默认模型不支持图片输入，已降级为纯文本理解，captureId={}", request.captureId());
          useImages = false;
          continue;
        }
        // 不可回退错误仅记录脱敏摘要并映射为固定受控错误码。
        logControlledFailure(request.captureId(), failure);
        return new RunOutcome.Failed(CaptureModelErrorClassifier.classifyFailure(failure));
      }
    }
    return new RunOutcome.Failed(CaptureModelErrorClassifier.ERROR_MODEL_REQUEST_FAILED);
  }

  private Optional<ResolvedDefaultModel> resolveDefaultModel(String ownerId) {
    ModelCatalogHead head = modelProfiles.head(ownerId);
    if (head == null || StringUtils.isBlank(head.profileId())) {
      return Optional.empty();
    }
    Optional<ModelProfileView> profileOpt = modelProfiles.find(ownerId, head.profileId());
    if (profileOpt.isEmpty()) {
      return Optional.empty();
    }
    ModelProfileView profile = profileOpt.get();
    if (profile.archived()
        || !profile.enabled()
        || StringUtils.isBlank(profile.configurationVersionId())) {
      return Optional.empty();
    }
    Optional<ModelConfiguration> configOpt =
        modelProfiles.configuration(ownerId, profile.configurationVersionId());
    if (configOpt.isEmpty()) {
      return Optional.empty();
    }
    ModelConfiguration config = configOpt.get();
    if (!config.enabled()
        || StringUtils.isBlank(config.baseUrl())
        || StringUtils.isBlank(config.modelName())
        || StringUtils.isBlank(config.credential())) {
      return Optional.empty();
    }
    return Optional.of(new ResolvedDefaultModel(profile, config));
  }

  private static int resolveMaxOutputTokens(ModelExecutionOptions options, String reasoningEffort) {
    if (options == null || options.maxOutputTokens() <= 0) {
      return DEFAULT_MAX_OUTPUT_TOKENS;
    }
    if (reasoningEffort != null && !EFFORT_NONE.equalsIgnoreCase(reasoningEffort)) {
      return options.maxOutputTokens();
    }
    return Math.min(options.maxOutputTokens(), DEFAULT_MAX_OUTPUT_TOKENS);
  }

  private void logControlledFailure(String captureId, Throwable failure) {
    Integer statusCode = CaptureModelErrorClassifier.extractStatusCode(failure);
    Throwable root = Objects.requireNonNullElse(ExceptionUtils.getRootCause(failure), failure);
    log.warn(
        "收集卡片 AI 理解调用失败，captureId={}，异常={}，根因={}，状态码={}",
        captureId,
        failure.getClass().getSimpleName(),
        root.getClass().getSimpleName(),
        statusCode);
  }

  /**
   * 账号当前已确认且可用的默认模型目录视图与不可变版本配置。
   *
   * @param profile 模型目录视图
   * @param config 不可变版本连接与凭据密文配置
   */
  private record ResolvedDefaultModel(ModelProfileView profile, ModelConfiguration config) {}

  /**
   * 单次模型调用尝试的可变降级参数组合。
   *
   * @param maxOutputTokens 单次请求最大输出 token 上限
   * @param reasoningEffort 可选推理强度，为 null 时不下发
   * @param sendTemperature 本次尝试是否下发低采样温度
   * @param includeImages 本次尝试是否发送多模态图片样本
   * @param webLookup 本次尝试是否挂载 Tavily 联网检索工具，为 null 时直接单轮调用
   */
  record AttemptPlan(
      int maxOutputTokens,
      String reasoningEffort,
      boolean sendTemperature,
      boolean includeImages,
      ActiveLookup webLookup) {}

  /**
   * 账号默认模型与凭据解析结果。
   */
  sealed interface ModelResolution
      permits ModelResolution.Skipped, ModelResolution.Failed, ModelResolution.Ready {
    /**
     * 未配置默认模型、模型停用或纯图片卡片显式禁用视觉时的静默跳过结果。
     */
    record Skipped() implements ModelResolution {}

    /**
     * 凭据解密失败或为空时的受控失败结果。
     *
     * @param errorCode 固定受控错误码
     */
    record Failed(String errorCode) implements ModelResolution {}

    /**
     * 已就绪的模型配置与解密凭据快照；{@code toString} 显式脱敏 API Key 防止凭据泄漏。
     *
     * @param profile 模型目录视图
     * @param config 不可变版本模型配置
     * @param apiKey 已解密的临时模型调用密钥
     * @param canUseImages 初始尝试是否允许随请求发送图片样本
     */
    record Ready(
        ModelProfileView profile, ModelConfiguration config, String apiKey, boolean canUseImages)
        implements ModelResolution {
      @Override
      public String toString() {
        return "Ready[profileId="
            + profile.id()
            + ", modelName="
            + config.modelName()
            + ", canUseImages="
            + canUseImages
            + ", apiKey=[REDACTED]]";
      }
    }
  }

  /**
   * 单轮或含回退重试的模型执行结果。
   */
  sealed interface RunOutcome
      permits RunOutcome.Completed, RunOutcome.InsufficientMaterial, RunOutcome.Failed {
    /**
     * 模型调用成功返回的原始文本与实际生效的多模态标记。
     *
     * @param rawOutput 模型返回的原始文本输出
     * @param usedImages 最终成功尝试是否实际发送了图片样本
     * @param receivedWebContent 最终模型请求是否实际收到工具返回的来源正文或搜索节选
     * @param modelName 实际调用的模型名称
     */
    record Completed(
        String rawOutput, boolean usedImages, boolean receivedWebContent, String modelName)
        implements RunOutcome {}

    /** 降级后没有可用的文字、图片或检索材料。 */
    record InsufficientMaterial() implements RunOutcome {}

    /**
     * 模型调用在所有允许回退尝试后仍失败时的受控错误码。
     *
     * @param errorCode 固定受控错误码
     */
    record Failed(String errorCode) implements RunOutcome {}
  }
}
