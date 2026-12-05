package com.donts.backend.agent.infrastructure.engine.publishing;

import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelProfileView;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import com.donts.backend.agent.infrastructure.engine.model.CompleteJsonReply;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.engine.observability.ModelCallTraceContext;
import com.donts.backend.agent.infrastructure.engine.observability.TraceRequest;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import com.donts.backend.agent.infrastructure.execution.task.AgentModelGate;
import com.donts.backend.blog.api.PublishingMetadataSuggestions;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.Model;
import io.agentscope.extensions.model.gemini.GeminiChatModel;
import io.agentscope.extensions.model.openaiofficial.OpenAIResponsesChatModel;
import io.opentelemetry.api.trace.Span;
import io.opentelemetry.context.Scope;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.RejectedExecutionException;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

/** 直接向当前账号的默认模型请求一份发布建议。 */
@Component
@RequiredArgsConstructor
public class AgentPublishingMetadataSuggestions implements PublishingMetadataSuggestions {
  /** 只读的账号模型选择。 */
  private final ModelProfiles profiles;

  /** 使用个人凭据及代理的模型工厂。 */
  private final AgentModelFactory models;

  /** 与其他交互式模型请求共享并发预算。 */
  private final AgentModelGate gate;

  /** Langfuse OTel 追踪门面。 */
  private final AgentTracer tracer;

  @Override
  public Suggestion suggest(String owner, Article article) {
    ModelProfileView profile =
        profiles
            .defaultProfile(owner)
            .orElseThrow(() -> new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE));
    ModelExecutionOptions configured = profile.options();
    int seconds = Math.min(45, configured.requestTimeoutSeconds());
    ModelExecutionOptions options =
        new ModelExecutionOptions(
            configured.reasoningEffort(), Math.min(4096, configured.maxOutputTokens()), seconds);
    Model model;
    try {
      model = models.create(owner, profile.configurationVersionId(), options);
    } catch (RuntimeException unavailable) {
      throw new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE);
    }
    Msg system =
        Msg.builder()
            .role(MsgRole.SYSTEM)
            .textContent(AgentPrompt.PUBLISHING_METADATA.text())
            .build();
    Msg user = Msg.builder().role(MsgRole.USER).textContent(JsonUtils.toJson(article)).build();
    List<Msg> messages = List.of(system, user);
    String modelName =
        profile.modelName() != null && !profile.modelName().isBlank()
            ? profile.modelName()
            : model.getModelName();
    String apiStyle =
        model instanceof GeminiChatModel
            ? "gemini"
            : model instanceof OpenAIResponsesChatModel ? "responses" : null;
    ModelCallTraceContext traceContext =
        ModelCallTraceContext.builder().modelName(modelName).apiStyle(apiStyle).build();
    TraceRequest traceRequest =
        TraceRequest.builder()
            .spanName("dontskb.publishing.metadata_suggest")
            .traceName("agent.publishing.metadata_suggest")
            .observationType("span")
            .userId(owner)
            .input(article)
            .build();
    Span rootSpan = tracer.startSpan(traceRequest);
    try (Scope ignored = rootSpan.makeCurrent()) {
      io.opentelemetry.context.Context currentOtel = io.opentelemetry.context.Context.current();
      Mono<Suggestion> pipeline =
          Mono.usingWhen(
              gate.acquire(),
              permit -> {
                Flux<ChatResponse> stream =
                    tracer.traceModelStream(
                        traceContext,
                        messages,
                        List.of(),
                        null,
                        model.stream(messages, List.of(), null));
                return stream
                    .reduce(new CompleteJsonReply(), CompleteJsonReply::append)
                    .map(reply -> reply.value(Suggestion.class));
              },
              permit -> Mono.fromRunnable(permit::close));
      Suggestion result =
          tracer.withOtelContext(pipeline, currentOtel).block(Duration.ofSeconds(seconds));
      tracer.finishSpan(rootSpan, result, AgentTracer.LEVEL_DEFAULT, null);
      return result;
    } catch (RejectedExecutionException busy) {
      tracer.failSpan(rootSpan, busy);
      throw new BusinessException(ErrorCode.RATE_LIMITED);
    } catch (RuntimeException failed) {
      tracer.failSpan(rootSpan, failed);
      throw new BusinessException(ErrorCode.PUBLISHING_SUGGESTION_FAILED);
    } finally {
      rootSpan.end();
    }
  }
}
