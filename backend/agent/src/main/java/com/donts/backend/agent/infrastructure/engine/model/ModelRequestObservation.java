package com.donts.backend.agent.infrastructure.engine.model;

import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException;
import com.donts.backend.agent.application.model.dto.ModelRequestBinding;
import com.donts.backend.agent.application.model.dto.ModelTokenUsage;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.infrastructure.engine.observability.LangfuseUsageDetails;
import com.donts.backend.common.json.JsonUtils;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.google.genai.types.FinishReason;
import com.google.genai.types.GenerateContentResponse;
import com.google.genai.types.GenerateContentResponseUsageMetadata;
import io.agentscope.core.model.ChatResponse;
import java.io.IOException;
import java.util.Arrays;
import java.util.Objects;
import java.util.Set;
import java.util.function.Consumer;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import okhttp3.Interceptor;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okio.Buffer;
import org.apache.commons.lang3.StringUtils;

/** 只保留请求关联、策略及终态计数。模型消息、鉴权和私有推理不进入诊断。 */
@Slf4j
@RequiredArgsConstructor
public final class ModelRequestObservation {
  /** 请求体复核的内存上限，含大图片的请求只记录绑定值。 */
  private static final int MAX_SNAPSHOT_BYTES = 2 * 1024 * 1024;

  /** OpenAI Responses 传输协议标识。 */
  private static final String TRANSPORT_RESPONSES = "responses";

  /** OpenAI Responses 完整结束终态码。 */
  private static final String TERMINAL_COMPLETED = "completed";

  /** 日志只接受当前官方 SDK 定义的结束码。 */
  private static final Set<String> GEMINI_FINISH_CODES =
      Arrays.stream(FinishReason.Known.values())
          .map(Enum::name)
          .collect(Collectors.toUnmodifiableSet());

  /** 关联派发与预算预留的不可变绑定。 */
  private final ModelRequestBinding binding;

  /** 将可信用量结算到该请求的原预留。 */
  private final Consumer<ModelTokenUsage> settleUsage;

  /** 单调计时用于记录本次派发耗时。 */
  private final long startNanos = System.nanoTime();

  /** 目标端点的不可逆诊断标识。 */
  private String endpointId;

  /** 请求模型名的不可逆诊断标识。 */
  private String requestedModel;

  /** 原始请求模型名（仅内存供可观测导出使用，不写入应用日志）。 */
  private String rawRequestedModel;

  /** 固定提供商协议名。 */
  private String transport;

  /** 由实际 Gemini 请求 JSON 复核的上限值。 */
  private Integer serializedCap;

  /** 请求是否经本应用配置的代理。 */
  private boolean relayed;

  /** HTTP 请求回执的不可逆诊断标识。 */
  private String providerRequestId;

  /** 提供方响应的不可逆诊断标识。 */
  private String responseId;

  /** 提供方模型版本的不可逆诊断标识。 */
  private String responseModel;

  /** 原始提供方响应模型版本号（仅内存供可观测导出使用，不写入应用日志）。 */
  private String rawResponseModel;

  /** 已观察到的提供方终态。 */
  private String terminal;

  /** Responses 不完整终态的原因。 */
  private String incompleteReason;

  /** Gemini SDK 获取的 HTTP 状态。 */
  private Integer httpStatus;

  /** 仅来自 Gemini 终态或正常流尾的用量。 */
  private GeminiTokenUsage geminiUsage;

  /** 用量是否来自和终态同一个包。 */
  private boolean usageOnGeminiTerminal;

  /** 官方 Responses 适配器规整后的输入总量，用于结算与诊断。 */
  private Integer responsesInputTokens;

  /** 官方 Responses 适配器规整后的输出总量，用于结算与诊断。 */
  private Integer responsesOutputTokens;

  /** 官方 Responses 适配器规整后的命中缓存输入总量，未提供时按 0 结算。 */
  private Integer responsesCachedTokens;

  /** 官方 Responses 适配器上报的推理思考输出总量（输出的子集）。 */
  private Integer responsesReasoningTokens;

  /** 每次派发只做一次观测总结。 */
  private boolean finished;

  synchronized void configure(String apiStyle, String baseUrl, String model, boolean useProxy) {
    transport = apiStyle;
    endpointId = fingerprint(baseUrl);
    requestedModel = fingerprint(model);
    rawRequestedModel = model;
    relayed = useProxy;
  }

  /**
   * 返回原始请求模型名供可观测追踪使用。
   *
   * @return 原始模型名，未配置时为空
   */
  public synchronized String rawRequestedModel() {
    return rawRequestedModel;
  }

  /**
   * 返回上游响应模型版本号供可观测追踪使用。
   *
   * @return 原始响应模型版本，未上报时为空
   */
  public synchronized String rawResponseModel() {
    return rawResponseModel;
  }

  /**
   * 返回当前模型协议标识（gemini / responses）。
   *
   * @return 协议标识或 null
   */
  public synchronized String transport() {
    return transport;
  }

  /**
   * 返回用于 Langfuse 互斥分桶的原始汇总用量。
   *
   * @return 汇总用量，尚未收到有效用量时返回 null
   */
  public synchronized LangfuseUsageDetails.TokenBreakdown tokenBreakdown() {
    if (geminiUsage != null) {
      return new LangfuseUsageDetails.TokenBreakdown(
          geminiUsage.inputTokens(),
          geminiUsage.outputTokens(),
          geminiUsage.cachedTokens(),
          geminiUsage.thinkingTokens());
    }
    if (responsesInputTokens != null || responsesOutputTokens != null) {
      return new LangfuseUsageDetails.TokenBreakdown(
          responsesInputTokens,
          responsesOutputTokens,
          responsesCachedTokens,
          responsesReasoningTokens);
    }
    return null;
  }

  /** 只派发已核验的同一份字节。大型、单次写入和双工请求沿原 SDK 路径发送。 */
  Response observeGeminiRequest(Interceptor.Chain chain) throws IOException {
    Response response = chain.proceed(verifyGeminiCap(chain.request()));
    synchronized (this) {
      httpStatus = response.code();
      String id = response.header("x-request-id");
      providerRequestId = fingerprint(id == null ? response.header("x-goog-request-id") : id);
    }
    return response;
  }

  private Request verifyGeminiCap(Request request) {
    RequestBody body = request.body();
    try (Buffer bytes = new Buffer()) {
      long length = body == null ? -1 : body.contentLength();
      if (length < 0 || length > MAX_SNAPSHOT_BYTES || body.isOneShot() || body.isDuplex()) {
        return request;
      }
      body.writeTo(bytes);
      WireRequest wire = JsonUtils.fromJson(bytes.peek().inputStream(), WireRequest.class);
      Integer cap =
          wire == null || wire.generationConfig() == null
              ? null
              : wire.generationConfig().maxOutputTokens();
      if (!Integer.valueOf(binding.options().maxOutputTokens()).equals(cap)) {
        throw new WireCapVerificationException();
      }
      synchronized (this) {
        serializedCap = cap;
      }
      RequestBody verified = RequestBody.create(bytes.readByteString(), body.contentType());
      return request.newBuilder().method(request.method(), verified).build();
    } catch (IOException | RuntimeException invalid) {
      throw new WireCapVerificationException();
    }
  }

  synchronized void acceptGemini(GenerateContentResponse response, String end) {
    response.responseId().ifPresent(id -> responseId = fingerprint(id));
    response
        .modelVersion()
        .ifPresent(
            model -> {
              rawResponseModel = model;
              responseModel = fingerprint(model);
            });
    if (end != null) {
      if (terminal != null) {
        return;
      }
      terminal = GEMINI_FINISH_CODES.contains(end) ? end : "other";
    }
    if (terminal != null && response.usageMetadata().isPresent()) {
      geminiUsage = GeminiTokenUsage.from(response.usageMetadata().get());
      usageOnGeminiTerminal = end != null;
    }
  }

  public synchronized void acceptResponse(ChatResponse response) {
    if (!TRANSPORT_RESPONSES.equals(transport) || response == null) {
      return;
    }
    if (response.getUsage() != null) {
      responsesInputTokens = response.getUsage().getInputTokens();
      responsesOutputTokens = response.getUsage().getOutputTokens();
      responsesCachedTokens = response.getUsage().getCachedTokens();
      responsesReasoningTokens = response.getUsage().getReasoningTokens();
    }
    if (response.getFinishReason() == null) {
      return;
    }
    terminal = safeCode(response.getFinishReason());
    responseId = fingerprint(response.getId());
    String reason = StructuredModelOutput.responsesIncompleteReason(response);
    if (reason != null) {
      incompleteReason = safeCode(reason);
    }
  }

  public synchronized void complete() {
    boolean trustedTerminal =
        "gemini".equals(transport) ? "STOP".equals(terminal) : TERMINAL_COMPLETED.equals(terminal);
    finish(null, "complete", trustedTerminal);
  }

  public synchronized void fail(Throwable failure) {
    if (failure instanceof IncompleteModelOutputException incomplete) {
      IncompleteModelOutputException.Reason reason = incomplete.getReason();
      finish(incomplete, reason.name(), isTrustedFailureUsage(reason));
    } else {
      finish(null, failure.getClass().getSimpleName(), false);
    }
  }

  private boolean isTrustedFailureUsage(IncompleteModelOutputException.Reason reason) {
    if (reason == IncompleteModelOutputException.Reason.PROVIDER_INCOMPLETE) {
      return false;
    }
    if ("gemini".equals(transport)) {
      boolean recoveryStopped =
          reason == IncompleteModelOutputException.Reason.RECOVERY_NO_PROGRESS
              && "STOP".equals(terminal);
      return usageOnGeminiTerminal
          && (recoveryStopped || reason == StructuredModelOutput.geminiFailure(terminal));
    }
    if (TRANSPORT_RESPONSES.equals(transport)) {
      if (reason == IncompleteModelOutputException.Reason.RECOVERY_NO_PROGRESS) {
        return TERMINAL_COMPLETED.equals(terminal);
      }
      return reason == IncompleteModelOutputException.Reason.MAX_TOKENS
          && "incomplete".equals(terminal)
          && "max_output_tokens".equals(incompleteReason);
    }
    return false;
  }

  private ModelTokenUsage resolveSettlement(boolean terminalUsage, GeminiTokenUsage gemini) {
    if (!terminalUsage) {
      return null;
    }
    if (gemini != null) {
      return gemini.settlement();
    }
    if (TRANSPORT_RESPONSES.equals(transport)
        && responsesInputTokens != null
        && responsesOutputTokens != null) {
      int cached = Objects.requireNonNullElse(responsesCachedTokens, 0);
      ModelTokenUsage candidate =
          new ModelTokenUsage(responsesInputTokens, responsesOutputTokens, cached);
      return candidate.isTrustworthy() ? candidate : null;
    }
    return null;
  }

  public synchronized void cancel() {
    finish(null, "cancelled", false);
  }

  private void finish(
      IncompleteModelOutputException providerFailure, String outcome, boolean terminalUsage) {
    if (finished || transport == null) {
      return;
    }
    finished = true;
    GeminiTokenUsage gemini = geminiUsage;
    ModelTokenUsage settlement = resolveSettlement(terminalUsage, gemini);
    String state = settlement == null ? "reserved" : "pending_settlement";
    try {
      if (settlement != null) {
        settleUsage.accept(settlement);
        state = "settled";
      }
    } catch (RuntimeException settlementFailure) {
      state = "settlement_failed";
      if (providerFailure == null) {
        throw settlementFailure;
      }
      providerFailure.markUsageSettlementFailed();
    } finally {
      Integer reportedOutput = gemini == null ? responsesOutputTokens : gemini.outputTokens();
      log.info(
          "Agent model request summary taskId={} runId={} requestId={} transport={} endpointId={}"
              + " requestedModelId={} responseModelId={} responseId={} providerRequestId={}"
              + " relayed={} httpStatus={} boundCap={} capSource={} serializedCap={}"
              + " terminal={} incompleteReason={} outcome={} elapsedMillis={} settlement={}"
              + " usageSource={} inputTokens={} outputTokens={} nonThinkingOutputTokens={}"
              + " thinkingTokens={} cachedInputTokens={} overCap={}",
          binding.taskId(),
          binding.runId(),
          binding.requestId(),
          transport,
          endpointId,
          requestedModel,
          responseModel,
          responseId,
          providerRequestId,
          relayed,
          httpStatus,
          binding.options().maxOutputTokens(),
          binding.options().outputCapSource(),
          serializedCap,
          terminal,
          incompleteReason,
          outcome,
          (System.nanoTime() - startNanos) / 1_000_000,
          state,
          gemini != null ? "gemini_wire" : responsesInputTokens != null ? "sdk_normalized" : null,
          gemini == null ? responsesInputTokens : gemini.inputTokens(),
          reportedOutput,
          gemini == null ? null : gemini.nonThinkingTokens(),
          gemini == null ? null : gemini.thinkingTokens(),
          gemini == null ? responsesCachedTokens : gemini.cachedTokens(),
          reportedOutput == null ? null : reportedOutput > binding.options().maxOutputTokens());
    }
  }

  /** 本地额度核验失败，发生在网络出站之前且不携带请求体。 */
  static final class WireCapVerificationException extends IllegalStateException {
    WireCapVerificationException() {
      super("Could not verify serialized Gemini output cap");
    }
  }

  // 采用有限白名单，避免把端点自定义的错误文本当作结束码写入日志。
  private static String safeCode(String value) {
    return switch (value) {
      case "completed",
          "incomplete",
          "failed",
          "cancelled",
          "content_filter",
          "max_output_tokens" ->
          value;
      default -> "other";
    };
  }

  private static String fingerprint(String value) {
    if (StringUtils.isBlank(value)) {
      return null;
    }
    return ContentDigests.sha256(value).substring(0, 24);
  }

  /**
   * 只读取已序列化请求中的生成配置，忽略消息、工具和其他数据。
   *
   * @param generationConfig 本次生成配置
   */
  @JsonIgnoreProperties(ignoreUnknown = true)
  private record WireRequest(WireGenerationConfig generationConfig) {}

  /**
   * 只读取生成配置中的输出额度。
   *
   * @param maxOutputTokens 请求中实际序列化的额度
   */
  @JsonIgnoreProperties(ignoreUnknown = true)
  private record WireGenerationConfig(Integer maxOutputTokens) {}

  /**
   * Gemini 提供方用量，仅从明确的字段和可核验合计计算。
   *
   * @param inputTokens 提供方报告的提示和工具输入总数
   * @param outputTokens 生成总数，已含推理用量
   * @param nonThinkingTokens 候选生成量，包含文字及工具参数
   * @param thinkingTokens 推理 token 数
   * @param cachedTokens 已包含在输入中的缓存命中
   * @param consistent 计数完整且可以结算
   */
  private record GeminiTokenUsage(
      Integer inputTokens,
      Integer outputTokens,
      Integer nonThinkingTokens,
      Integer thinkingTokens,
      Integer cachedTokens,
      boolean consistent) {

    static GeminiTokenUsage from(GenerateContentResponseUsageMetadata usage) {
      if (usage == null) {
        return null;
      }
      Integer input = usage.promptTokenCount().orElse(null);
      Integer toolInput = usage.toolUsePromptTokenCount().orElse(null);
      Integer nonThinking = usage.candidatesTokenCount().orElse(null);
      Integer thinking = usage.thoughtsTokenCount().orElse(null);
      Integer cached = usage.cachedContentTokenCount().orElse(null);
      int effectiveCached = Objects.requireNonNullElse(cached, 0);
      Integer total = usage.totalTokenCount().orElse(null);
      // Gemini 在未触发工具提示、未产生思考或未命中缓存时会省略对应字段，缺省按 0 参与核验；
      // 若提供方同时上报了 totalTokenCount，则仍须满足 allInput + output == totalTokenCount 才允许结算。
      Integer allInput =
          input == null ? null : safeSum(input, Objects.requireNonNullElse(toolInput, 0));
      Integer output =
          nonThinking == null && thinking == null
              ? null
              : safeSum(
                  Objects.requireNonNullElse(nonThinking, 0),
                  Objects.requireNonNullElse(thinking, 0));
      boolean consistent =
          output != null
              && allInput != null
              && (total == null || total.equals(safeSum(allInput, output)))
              && effectiveCached >= 0
              && effectiveCached <= allInput;
      return new GeminiTokenUsage(
          allInput, output, nonThinking, thinking, effectiveCached, consistent);
    }

    ModelTokenUsage settlement() {
      return consistent ? new ModelTokenUsage(inputTokens, outputTokens, cachedTokens) : null;
    }

    private static Integer safeSum(Integer first, Integer second) {
      return first != null
              && second != null
              && first >= 0
              && second >= 0
              && (long) first + second <= Integer.MAX_VALUE
          ? first + second
          : null;
    }
  }
}
