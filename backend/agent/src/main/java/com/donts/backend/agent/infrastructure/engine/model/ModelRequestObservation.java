package com.donts.backend.agent.infrastructure.engine.model;

import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException;
import com.donts.backend.agent.application.model.TaskModelSelections;
import com.donts.backend.agent.application.model.dto.ModelRequestBinding;
import com.donts.backend.agent.application.model.dto.ModelTokenUsage;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.common.json.JsonUtils;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.google.genai.types.FinishReason;
import com.google.genai.types.GenerateContentResponse;
import com.google.genai.types.GenerateContentResponseUsageMetadata;
import io.agentscope.core.model.ChatResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Map;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import okhttp3.Interceptor;
import okhttp3.RequestBody;
import okhttp3.Response;
import okio.Buffer;

/** 只保留请求关联、策略及终态计数。模型消息、鉴权和私有推理不进入诊断。 */
@Slf4j
@RequiredArgsConstructor
public final class ModelRequestObservation {
  /** 请求体复核的内存上限，含大图片的请求只记录绑定值。 */
  private static final int MAX_SNAPSHOT_BYTES = 2 * 1024 * 1024;

  /** 关联派发与预算预留的不可变绑定。 */
  private final ModelRequestBinding binding;

  /** 单调计时用于记录本次派发耗时。 */
  private final long startNanos = System.nanoTime();

  /** 目标端点的不可逆诊断标识。 */
  private String endpointId;

  /** 请求模型名的不可逆诊断标识。 */
  private String requestedModel;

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

  /** 官方 Responses 适配器规整后的输入总量，仅供诊断。 */
  private Integer responsesInputTokens;

  /** 官方 Responses 适配器规整后的输出总量，仅供诊断。 */
  private Integer responsesOutputTokens;

  /** 每次派发只做一次观测总结。 */
  private boolean finished;

  synchronized void configure(String apiStyle, String baseUrl, String model, boolean useProxy) {
    transport = apiStyle;
    endpointId = fingerprint(baseUrl);
    requestedModel = fingerprint(model);
    relayed = useProxy;
  }

  int boundCap() {
    return binding.options().maxOutputTokens();
  }

  /** 观察 Google SDK 已经生成的 JSON；大请求仍由原生 formatter 设置额度。 */
  Response observeGeminiRequest(Interceptor.Chain chain) throws IOException {
    recordSerializedCap(chain.request().body());
    Response response = chain.proceed(chain.request());
    synchronized (this) {
      httpStatus = response.code();
      String id = response.header("x-request-id");
      providerRequestId = fingerprint(id == null ? response.header("x-goog-request-id") : id);
    }
    return response;
  }

  private void recordSerializedCap(RequestBody body) {
    WireRequest json;
    try {
      long length = body == null ? -1 : body.contentLength();
      if (length < 0 || length > MAX_SNAPSHOT_BYTES || body.isOneShot() || body.isDuplex()) {
        return;
      }
      try (Buffer snapshot = new Buffer()) {
        body.writeTo(snapshot);
        json = JsonUtils.fromJson(snapshot.readUtf8(), WireRequest.class);
      }
    } catch (IOException | RuntimeException invalid) {
      throw new WireCapVerificationException();
    }
    synchronized (this) {
      serializedCap =
          json != null && json.generationConfig() != null
              ? json.generationConfig().maxOutputTokens()
              : null;
      if (!Integer.valueOf(boundCap()).equals(serializedCap)) {
        throw new WireCapVerificationException();
      }
    }
  }

  synchronized void acceptGemini(GenerateContentResponse response) {
    response.responseId().ifPresent(id -> responseId = fingerprint(id));
    response.modelVersion().ifPresent(model -> responseModel = fingerprint(model));
    Optional<FinishReason> finish =
        response
            .candidates()
            .filter(candidates -> !candidates.isEmpty())
            .flatMap(candidates -> candidates.getFirst().finishReason());
    String end =
        finish
            .map(Object::toString)
            .orElseGet(() -> GeminiVisualFormatter.promptBlockReason(response));
    if (end != null) {
      if (terminal != null) {
        return;
      }
      terminal = safeCode(end);
    }
    if (terminal != null && response.usageMetadata().isPresent()) {
      geminiUsage = GeminiTokenUsage.from(response.usageMetadata().get());
      usageOnGeminiTerminal = end != null;
    }
  }

  public synchronized void acceptResponse(ChatResponse response) {
    if (!"responses".equals(transport) || response.getFinishReason() == null) {
      return;
    }
    terminal = safeCode(response.getFinishReason());
    responseId = fingerprint(response.getId());
    Map<String, Object> metadata = response.getMetadata();
    if (metadata != null) {
      if (metadata.get("openai.response.incomplete_reason") instanceof String reason) {
        incompleteReason = safeCode(reason);
      }
    }
    if (response.getUsage() != null) {
      responsesInputTokens = response.getUsage().getInputTokens();
      responsesOutputTokens = response.getUsage().getOutputTokens();
    }
  }

  public synchronized void finish(TaskModelSelections selections, RunLease lease) {
    finish(selections, lease, null, "complete", "STOP".equals(terminal));
  }

  public synchronized void fail(
      TaskModelSelections selections, RunLease lease, Throwable providerFailure) {
    boolean trustworthyTerminal = usageOnGeminiTerminal && matchesProviderFailure(providerFailure);
    String outcome =
        providerFailure instanceof IncompleteModelOutputException incomplete
            ? incomplete.getReason().name()
            : providerFailure.getClass().getSimpleName();
    finish(selections, lease, providerFailure, outcome, trustworthyTerminal);
  }

  public synchronized void cancel() {
    finish(null, null, null, "cancelled", false);
  }

  private boolean matchesProviderFailure(Throwable failure) {
    if (!(failure instanceof IncompleteModelOutputException incomplete) || terminal == null) {
      return false;
    }
    return switch (incomplete.getReason()) {
      case MAX_TOKENS -> "MAX_TOKENS".equals(terminal);
      case MALFORMED_FUNCTION_CALL -> "MALFORMED_FUNCTION_CALL".equals(terminal);
      case UNEXPECTED_TOOL_CALL -> "UNEXPECTED_TOOL_CALL".equals(terminal);
      case CONTENT_FILTERED ->
          switch (terminal) {
            case "SAFETY",
                "RECITATION",
                "BLOCKLIST",
                "PROHIBITED_CONTENT",
                "SPII",
                "IMAGE_SAFETY",
                "IMAGE_PROHIBITED_CONTENT",
                "IMAGE_RECITATION" ->
                true;
            default -> false;
          };
      default -> false;
    };
  }

  private void finish(
      TaskModelSelections selections,
      RunLease lease,
      Throwable providerFailure,
      String outcome,
      boolean terminalUsage) {
    if (finished || transport == null) {
      return;
    }
    finished = true;
    GeminiTokenUsage gemini = geminiUsage;
    ModelTokenUsage settlement = terminalUsage && gemini != null ? gemini.settlement() : null;
    String state = settlement == null ? "reserved" : "pending_settlement";
    try {
      if (settlement != null) {
        selections.settle(lease, binding.requestId(), settlement);
        state = "settled";
      }
    } catch (RuntimeException settlementFailure) {
      state = "settlement_failed";
      if (providerFailure == null) {
        settlementFailure.addSuppressed(new SettlementFailure());
        throw settlementFailure;
      }
      // 保留提供方主异常。只附加无正文的标记以阻止自动恢复。
      providerFailure.addSuppressed(new SettlementFailure());
    } finally {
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
          gemini == null ? responsesOutputTokens : gemini.outputTokens(),
          gemini == null ? null : gemini.nonThinkingTokens(),
          gemini == null ? null : gemini.thinkingTokens(),
          gemini == null ? null : gemini.cachedTokens(),
          gemini == null || gemini.outputTokens() == null
              ? null
              : gemini.outputTokens() > binding.options().maxOutputTokens());
    }
  }

  /** 可信结算失败后保持停机，禁止本轮再发起模型请求。 */
  public static boolean settlementFailed(Throwable failure) {
    for (int depth = 0; failure != null && depth < 8; depth++, failure = failure.getCause()) {
      for (Throwable marker : failure.getSuppressed()) {
        if (marker instanceof SettlementFailure) {
          return true;
        }
      }
    }
    return false;
  }

  /** 本地额度核验失败，发生在网络出站之前且不携带请求体。 */
  static final class WireCapVerificationException extends IllegalStateException {
    WireCapVerificationException() {
      super("Could not verify serialized Gemini output cap");
    }
  }

  /** 仅用于阻断自动恢复的安全标记，不附带数据库或提供方内容。 */
  private static final class SettlementFailure extends RuntimeException {
    SettlementFailure() {
      super("Model usage settlement failed", null, false, false);
    }
  }

  // 采用有限白名单，避免把端点自定义的错误文本当作结束码写入日志。
  private static String safeCode(String value) {
    return switch (value) {
      case "STOP",
          "MAX_TOKENS",
          "SAFETY",
          "RECITATION",
          "LANGUAGE",
          "OTHER",
          "BLOCKLIST",
          "PROHIBITED_CONTENT",
          "SPII",
          "MALFORMED_FUNCTION_CALL",
          "UNEXPECTED_TOOL_CALL",
          "NO_IMAGE",
          "IMAGE_SAFETY",
          "IMAGE_PROHIBITED_CONTENT",
          "IMAGE_RECITATION",
          "IMAGE_OTHER",
          "completed",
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
    if (value == null || value.isBlank()) {
      return null;
    }
    try {
      byte[] bytes =
          MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
      return HexFormat.of().formatHex(bytes, 0, 12);
    } catch (NoSuchAlgorithmException impossible) {
      throw new IllegalStateException("Missing SHA-256", impossible);
    }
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
      Integer total = usage.totalTokenCount().orElse(null);
      Integer output = safeSum(nonThinking, thinking);
      // total 可证明未单列的 toolUsePromptTokenCount 为零，缺失的输出明细不据此作零。
      Integer allInput =
          input != null
                  && toolInput == null
                  && total != null
                  && total.equals(safeSum(input, output))
              ? input
              : safeSum(input, toolInput);
      boolean consistent =
          output != null
              && allInput != null
              && (total == null || total.equals(safeSum(allInput, output)))
              && cached != null
              && cached >= 0
              && cached <= allInput;
      return new GeminiTokenUsage(allInput, output, nonThinking, thinking, cached, consistent);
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
