package com.donts.backend.agent.infrastructure.engine.memory;

import com.donts.backend.agent.application.memory.dto.*;
import com.donts.backend.agent.application.memory.port.PreferenceAnalysisException;
import com.donts.backend.agent.application.memory.port.PreferenceAnalysisException.Reason;
import com.donts.backend.agent.application.memory.port.PreferenceAnalyzer;
import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelSelection;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.model.port.TaskModelSelectionStore;
import com.donts.backend.agent.domain.memory.service.PersonalMemoryPolicy;
import com.donts.backend.agent.domain.memory.service.PreferenceTextSanitizer;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import com.donts.backend.agent.infrastructure.engine.model.CompleteJsonReply;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.engine.observability.ModelCallTraceContext;
import com.donts.backend.agent.infrastructure.engine.observability.TraceRequest;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import com.donts.backend.agent.infrastructure.execution.task.AgentModelGate;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.Model;
import io.opentelemetry.api.trace.Span;
import io.opentelemetry.context.Scope;
import java.time.Duration;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Flux;

/** 无工具的后台偏好语义分析器：按上限预算打包既有记忆与待印证观察，输入和建议均不具备直接修改记忆的权限。 */
@Component
@RequiredArgsConstructor
public final class AgentPreferenceAnalyzer implements PreferenceAnalyzer {
  /** 允许进入分析的生效记忆条数上限。 */
  private static final int MAX_ACTIVE_ITEMS = 500;

  /** 允许进入分析的待印证观察条数上限。 */
  private static final int MAX_PENDING_ITEMS = 500;

  /** 送往后台模型的 JSON 总字符预算，超预算时保留最近更新条目而不直接报错。 */
  private static final int MAX_PAYLOAD_CHARS = 120_000;

  /** 单条待印证观察允许占用的预算上限，避免挤占生效记忆对比空间。 */
  private static final int MAX_PENDING_BUDGET_CHARS = 30_000;

  /** 规则正文最大码点数（与前台工具保持一致）。 */
  private static final int MAX_ASSERTION_LENGTH = 1000;

  /** 只读助手答复消歧上下文字符上限。 */
  private static final int MAX_ASSISTANT_CONTEXT_CHARS = 600;

  /** 单轮后台回顾最多允许输出的建议条数。 */
  private static final int MAX_SUGGESTIONS = 2;

  /** 与当前会话选择、来源任务及请求绑定核对获准的目标模型。 */
  private final TaskModelSelectionStore selections;

  /** 复查个人模型是否仍可用，读取用户配置的预算。 */
  private final ModelProfiles profiles;

  /** 只从账号的不可变配置版本取得凭据和代理。 */
  private final AgentModelFactory factory;

  /** 与交互请求共享槽位，排队时间也计入本次调用。 */
  private final AgentModelGate gate;

  /** Langfuse OTel 追踪门面。 */
  private final AgentTracer tracer;

  /** 包括等待并发许可的分析时限，短于后台作业租约。 */
  private static final Duration DEADLINE = Duration.ofSeconds(45);

  @Override
  public List<PreferenceSuggestion> analyze(
      MemoryReviewSource source,
      String evidenceText,
      List<PreferenceCandidate> active,
      List<PendingPreferenceCandidate> pending) {
    if (StringUtils.isBlank(evidenceText)
        || evidenceText.length() > PreferenceTextSanitizer.MAX_REVIEW_CHARS
        || active.size() > MAX_ACTIVE_ITEMS
        || pending.size() > MAX_PENDING_ITEMS) {
      throw new PreferenceAnalysisException(Reason.MODEL_FAILED);
    }
    String assistantContext = sanitizeAssistantContext(source.assistantContext());
    Input input = packWithinBudget(evidenceText, assistantContext, active, pending);
    String payload = JsonUtils.toJson(input);
    if (payload.length() > MAX_PAYLOAD_CHARS) {
      throw new PreferenceAnalysisException(Reason.MODEL_FAILED);
    }
    Msg system =
        Msg.builder()
            .role(MsgRole.SYSTEM)
            .textContent(AgentPrompt.PREFERENCE_ANALYSIS.text())
            .build();
    Msg user = Msg.builder().role(MsgRole.USER).textContent(payload).build();
    List<Msg> messages = List.of(system, user);

    long deadline = System.nanoTime() + DEADLINE.toNanos();
    Map<String, Object> metadata = new LinkedHashMap<>();
    if (source.taskId() != null) {
      metadata.put("task_id", source.taskId());
    }
    if (source.messageId() != null) {
      metadata.put("message_id", source.messageId());
    }
    TraceRequest traceRequest =
        TraceRequest.builder()
            .spanName("dontskb.memory.preference_review")
            .traceName("agent.memory.preference_review")
            .observationType("span")
            .sessionId(source.conversationId())
            .userId(source.ownerId())
            .input(payload)
            .metadata(metadata)
            .build();
    Span rootSpan = tracer.startSpan(traceRequest);
    try (Scope ignored = rootSpan.makeCurrent();
        AgentModelGate.Permit permit = gate.acquire().block(DEADLINE)) {
      Objects.requireNonNull(permit);
      ModelSelection selection =
          selections
              .usedSelection(
                  source.ownerId(), source.conversationId(), source.taskId(), source.messageId())
              .orElseThrow(() -> new PreferenceAnalysisException(Reason.MODEL_UNAVAILABLE));
      ModelView bound = profiles.resolveForDispatch(source.ownerId(), selection);
      ModelExecutionOptions configured = profiles.optionsForDispatch(source.ownerId(), selection);
      int timeout = Math.min(45, configured.requestTimeoutSeconds());
      ModelExecutionOptions limited =
          new ModelExecutionOptions(
              configured.reasoningEffort(), Math.min(2048, configured.maxOutputTokens()), timeout);
      Model model = factory.create(source.ownerId(), bound.version(), limited);
      long remaining =
          Math.min(Duration.ofSeconds(timeout).toNanos(), deadline - System.nanoTime());
      if (remaining <= 0) {
        throw new PreferenceAnalysisException(Reason.MODEL_FAILED);
      }
      String modelName = StringUtils.defaultIfBlank(model.getModelName(), bound.name());
      ModelCallTraceContext traceContext =
          ModelCallTraceContext.builder()
              .modelName(modelName)
              .apiStyle(bound.apiStyle())
              .metadata(metadata)
              .build();
      Flux<ChatResponse> stream =
          tracer.traceModelStream(
              traceContext, messages, List.of(), null, model.stream(messages, List.of(), null));
      Reply reply =
          stream
              .reduce(new CompleteJsonReply(), CompleteJsonReply::append)
              .map(complete -> complete.value(Reply.class))
              .block(Duration.ofNanos(remaining));
      List<PreferenceSuggestion> suggestions = Objects.requireNonNull(reply).checked(input);
      tracer.finishSpan(rootSpan, suggestions, AgentTracer.LEVEL_DEFAULT, null);
      return suggestions;
    } catch (PreferenceAnalysisException classified) {
      tracer.failSpan(rootSpan, classified);
      throw classified;
    } catch (BusinessException failed) {
      tracer.failSpan(rootSpan, failed);
      ErrorCode code = failed.getCode();
      if (code == ErrorCode.AGENT_MODEL_UNAVAILABLE
          || code == ErrorCode.REVISION_CONFLICT
          || code == ErrorCode.NOT_FOUND) {
        throw new PreferenceAnalysisException(Reason.MODEL_UNAVAILABLE);
      }
      throw new PreferenceAnalysisException(Reason.MODEL_FAILED);
    } catch (RuntimeException failed) {
      tracer.failSpan(rootSpan, failed);
      throw new PreferenceAnalysisException(Reason.MODEL_FAILED);
    } finally {
      rootSpan.end();
    }
  }

  private static String sanitizeAssistantContext(String raw) {
    if (StringUtils.isBlank(raw)) {
      return null;
    }
    String cleaned = PreferenceTextSanitizer.forReview(raw);
    if (cleaned.isEmpty()) {
      return null;
    }
    if (cleaned.length() > MAX_ASSISTANT_CONTEXT_CHARS) {
      return cleaned.substring(0, MAX_ASSISTANT_CONTEXT_CHARS);
    }
    return cleaned;
  }

  private static Input packWithinBudget(
      String evidenceText,
      String assistantContext,
      List<PreferenceCandidate> active,
      List<PendingPreferenceCandidate> pending) {
    Input full =
        new Input(evidenceText, assistantContext, List.copyOf(active), List.copyOf(pending));
    if (JsonUtils.toJson(full).length() <= MAX_PAYLOAD_CHARS) {
      return full;
    }
    int baseChars =
        JsonUtils.toJson(new Input(evidenceText, assistantContext, List.of(), List.of())).length();
    int remaining = Math.max(0, MAX_PAYLOAD_CHARS - baseChars - 256);
    int pendingBudget = Math.min(MAX_PENDING_BUDGET_CHARS, remaining / 4);
    int activeBudget = remaining - pendingBudget;
    List<PreferenceCandidate> packedActive = packList(active, activeBudget);
    List<PendingPreferenceCandidate> packedPending = packList(pending, pendingBudget);
    return new Input(evidenceText, assistantContext, packedActive, packedPending);
  }

  private static <T> List<T> packList(List<T> items, int budgetChars) {
    List<T> selected = new ArrayList<>();
    int used = 0;
    for (T item : items) {
      int cost = JsonUtils.toJson(item).length() + 1;
      if (used + cost > budgetChars) {
        break;
      }
      selected.add(item);
      used += cost;
    }
    return List.copyOf(selected);
  }

  /**
   * 送往模型的非授权投影。
   *
   * @param message 当前消息经过结构清洗后的文本
   * @param assistantContext 来源任务最终答复的有界只读摘录（仅供消歧，不作为用户偏好证据），可为空
   * @param active 本人当前生效的偏好
   * @param pending 本人以前的待印证观察
   */
  private record Input(
      String message,
      String assistantContext,
      List<PreferenceCandidate> active,
      List<PendingPreferenceCandidate> pending) {
    @Override
    public String toString() {
      return "PreferenceAnalysisInput[redacted]";
    }
  }

  /**
   * 模型返回的封闭建议集合。引用必须来自本次投影且通过安全校验。
   *
   * @param suggestions 纯建议，空数组表示成功且无需处理
   */
  private record Reply(List<PreferenceSuggestion> suggestions) {
    List<PreferenceSuggestion> checked(Input input) {
      if (suggestions == null || suggestions.size() > MAX_SUGGESTIONS) {
        throw new PreferenceAnalysisException(Reason.MODEL_FAILED);
      }
      Set<String> targets = new HashSet<>();
      for (PreferenceSuggestion suggestion : suggestions) {
        if (suggestion == null || suggestion.action() == null || !validEvidence(suggestion)) {
          throw new PreferenceAnalysisException(Reason.MODEL_FAILED);
        }
        String target = suggestion.memoryId();
        Long revision = suggestion.revision();
        boolean known =
            switch (suggestion.action()) {
              case SAVE, OBSERVE -> target == null && revision == null;
              case CONFIRM ->
                  revision == null
                      && input.pending().stream().anyMatch(p -> p.key().equals(target));
              case DUPLICATE, CORRECT, FORGET ->
                  revision != null
                      && input.active().stream()
                          .anyMatch(a -> a.id().equals(target) && a.revision() == revision);
            };
        if (!known || (target != null && !targets.add(target))) {
          throw new PreferenceAnalysisException(Reason.MODEL_FAILED);
        }
      }
      return List.copyOf(suggestions);
    }

    private boolean validEvidence(PreferenceSuggestion suggestion) {
      if (suggestion.action() == PreferenceSuggestion.Action.FORGET) {
        return true;
      }
      PreferenceEvidence evidence = suggestion.evidence();
      if (evidence == null) {
        return false;
      }
      return boundedSafe(evidence.topic(), 2, 80)
          && boundedSafe(evidence.assertion(), 1, MAX_ASSERTION_LENGTH)
          && (StringUtils.isBlank(evidence.scope()) || boundedSafe(evidence.scope(), 1, 100))
          && (StringUtils.isBlank(evidence.quote()) || boundedSafe(evidence.quote(), 1, 1024));
    }

    private boolean boundedSafe(String value, int minimum, int maximum) {
      if (StringUtils.isBlank(value) || !PersonalMemoryPolicy.accepts(value)) {
        return false;
      }
      int count = value.strip().codePointCount(0, value.strip().length());
      return count >= minimum && count <= maximum;
    }
  }
}
