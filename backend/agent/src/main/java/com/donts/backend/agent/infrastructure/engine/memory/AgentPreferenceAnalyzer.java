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
import com.donts.backend.agent.domain.memory.service.PreferenceEvidencePolicy;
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
import org.springframework.stereotype.Component;
import reactor.core.publisher.Flux;

/** 无工具的后台偏好分析。输入和建议均不具备修改记忆的权限。 */
@Component
@RequiredArgsConstructor
public final class AgentPreferenceAnalyzer implements PreferenceAnalyzer {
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
    if (evidenceText == null
        || evidenceText.isBlank()
        || evidenceText.length() > 8192
        || active.size() > 50
        || pending.size() > 100) {
      throw new PreferenceAnalysisException(Reason.MODEL_FAILED);
    }
    Input input = new Input(evidenceText, List.copyOf(active), List.copyOf(pending));
    String payload = JsonUtils.toJson(input);
    if (payload.length() > 65_536) {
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
      // 等到槽位后才复查可信目的地。来源和配置失效时不向账号默认模型兜底。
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
      String modelName =
          model.getModelName() != null && !model.getModelName().isBlank()
              ? model.getModelName()
              : bound.name();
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
      // 第三方异常和 JSON 错误可能带私有输入；后台作业只接收安全分类。
      throw new PreferenceAnalysisException(Reason.MODEL_FAILED);
    } finally {
      rootSpan.end();
    }
  }

  /**
   * 送往模型的非授权投影。
   * @param message 当前消息经过来源筛选的完整句子
   * @param active 本人当前生效的偏好
   * @param pending 本人以前的未决观察
   */
  private record Input(
      String message, List<PreferenceCandidate> active, List<PendingPreferenceCandidate> pending) {
    @Override
    public String toString() {
      return "PreferenceAnalysisInput[redacted]";
    }
  }

  /**
   * 模型返回的封闭建议集合。引用必须来自本次投影。
   * @param suggestions 纯建议，空数组表示成功且无需处理
   */
  private record Reply(List<PreferenceSuggestion> suggestions) {
    List<PreferenceSuggestion> checked(Input input) {
      if (suggestions == null || suggestions.size() > 4) {
        throw new PreferenceAnalysisException(Reason.MODEL_FAILED);
      }
      Set<String> targets = new HashSet<>();
      for (PreferenceSuggestion suggestion : suggestions) {
        if (suggestion == null
            || suggestion.action() == null
            || !validEvidence(input.message(), suggestion)) {
          throw new PreferenceAnalysisException(Reason.MODEL_FAILED);
        }
        String target = suggestion.memoryId();
        Long revision = suggestion.revision();
        boolean known =
            switch (suggestion.action()) {
              case OBSERVE -> target == null && revision == null;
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

    private boolean validEvidence(String message, PreferenceSuggestion suggestion) {
      PreferenceEvidence evidence = suggestion.evidence();
      if (evidence == null
          || !bounded(evidence.quote(), 1024)
          || !PreferenceEvidencePolicy.contains(message, evidence.quote())) {
        return false;
      }
      if (suggestion.action() == PreferenceSuggestion.Action.FORGET) {
        return true;
      }
      return bounded(evidence.topic(), 80)
          && bounded(evidence.assertion(), 180)
          && (evidence.scope() == null || bounded(evidence.scope(), 100));
    }

    private boolean bounded(String value, int maximum) {
      return value != null
          && !value.isBlank()
          && value.codePointCount(0, value.length()) <= maximum;
    }
  }
}
