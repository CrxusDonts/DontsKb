package com.donts.backend.agent.infrastructure.engine.publishing;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelProfileView;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import com.donts.backend.agent.infrastructure.execution.task.AgentModelGate;
import com.donts.backend.blog.api.PublishingMetadataSuggestions.Article;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.Model;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Stream;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import reactor.core.publisher.Flux;

class PublishingMetadataOutputTest {
  private static final String JSON =
      """
      {"title":"示例","summary":"摘要","slug":"a-post","tags":["读书","写作"]}
      """;

  static Stream<Arguments> rejectedReplies() {
    return Stream.of(
        Arguments.of(JSON, null),
        Arguments.of(JSON, "incomplete"),
        Arguments.of(JSON, "MAX_TOKENS"),
        Arguments.of(JSON.replace("a-post", "../post"), "completed"),
        Arguments.of(JSON.replace("读书", "写作"), "STOP"),
        Arguments.of(JSON.replace("\"摘要\"", "false"), "completed"),
        Arguments.of(JSON + JSON, "completed"),
        Arguments.of("null", "completed"));
  }

  @ParameterizedTest
  @MethodSource("rejectedReplies")
  void rejectsIncompleteOrUnusableSuggestionsWithoutReturningTheProviderPayload(
      String text, String finish) {
    var profiles = mock(ModelProfiles.class);
    var models = mock(AgentModelFactory.class);
    var model = mock(Model.class);
    var profile =
        ModelProfileView.builder()
            .configurationVersionId("version")
            .options(ModelExecutionOptions.defaults())
            .build();
    when(profiles.defaultProfile("alice")).thenReturn(Optional.of(profile));
    when(models.create(eq("alice"), eq("version"), any())).thenReturn(model);
    var reply =
        new ChatResponse(
            "sample", List.of(TextBlock.builder().text(text).build()), null, Map.of(), finish);
    when(model.stream(anyList(), eq(List.of()), isNull())).thenReturn(Flux.just(reply));
    var suggestions =
        new AgentPublishingMetadataSuggestions(profiles, models, new AgentModelGate());
    assertThatThrownBy(() -> suggestions.suggest("alice", new Article("", "文章")))
        .isInstanceOfSatisfying(
            BusinessException.class,
            failure ->
                assertThat(failure.getCode()).isEqualTo(ErrorCode.PUBLISHING_SUGGESTION_FAILED))
        .hasNoCause();
  }
}
