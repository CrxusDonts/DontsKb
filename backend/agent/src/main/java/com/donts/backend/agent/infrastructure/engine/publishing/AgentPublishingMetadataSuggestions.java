package com.donts.backend.agent.infrastructure.engine.publishing;

import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelProfileView;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import com.donts.backend.agent.infrastructure.engine.model.CompleteJsonReply;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import com.donts.backend.agent.infrastructure.execution.task.AgentModelGate;
import com.donts.backend.blog.api.PublishingMetadataSuggestions;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.model.Model;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.RejectedExecutionException;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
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
    try {
      return Mono.usingWhen(
              gate.acquire(),
              permit ->
                  model.stream(messages, List.of(), null)
                      .reduce(new CompleteJsonReply(), CompleteJsonReply::append)
                      .map(reply -> reply.value(Suggestion.class)),
              permit -> Mono.fromRunnable(permit::close))
          .block(Duration.ofSeconds(seconds));
    } catch (RejectedExecutionException busy) {
      throw new BusinessException(ErrorCode.RATE_LIMITED);
    } catch (RuntimeException failed) {
      throw new BusinessException(ErrorCode.PUBLISHING_SUGGESTION_FAILED);
    }
  }
}
