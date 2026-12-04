package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.common.json.JsonUtils;
import java.time.Duration;
import org.junit.jupiter.api.Test;

class ModelExecutionOptionsTest {
  @Test
  void rejectsMissingOrLegacyOutputCapSourceAndAcceptsExplicitOrModelDefault() {
    assertThatThrownBy(
            () ->
                JsonUtils.fromJson(
                    "{\"maxOutputTokens\":7777,\"requestTimeoutSeconds\":90}",
                    ModelExecutionOptions.class))
        .isInstanceOf(RuntimeException.class);
    assertThatThrownBy(() -> new ModelExecutionOptions(null, 7777, 90, "legacy"))
        .isInstanceOf(IllegalArgumentException.class);
    var explicit =
        JsonUtils.fromJson(
            "{\"maxOutputTokens\":7777,\"requestTimeoutSeconds\":90,\"outputCapSource\":\"explicit\"}",
            ModelExecutionOptions.class);
    assertThat(explicit.outputCapSource()).isEqualTo("explicit");
    assertThat(explicit.maxOutputTokens()).isEqualTo(7777);
    assertThat(ModelExecutionOptions.defaults().outputCapSource()).isEqualTo("model_default");
  }

  @Test
  void requestDeadlineIsBoundByRemainingTimeWithoutAStatic180SecondCeiling() {
    var options = new ModelExecutionOptions(null, 16_384, 300);
    assertThat(options.requestDeadline(600_000)).isEqualTo(Duration.ofSeconds(300));
    assertThat(options.requestDeadline(45_000)).isEqualTo(Duration.ofSeconds(45));
    assertThatThrownBy(() -> options.requestDeadline(29_999))
        .isInstanceOf(IllegalStateException.class);
    assertThat(options.idleDeadline(45_000)).isEqualTo(Duration.ofSeconds(45));
    // 深度思考模型配置 300s 超时时，idleDeadline 上限提升至 240s，避免在 90s 被误杀。
    assertThat(options.idleDeadline(600_000)).isEqualTo(Duration.ofSeconds(240));
    assertThat(new ModelExecutionOptions(null, 16_384, 180).idleDeadline(600_000))
        .isEqualTo(Duration.ofSeconds(180));
    assertThat(new ModelExecutionOptions(null, 16_384, 60).idleDeadline(600_000))
        .isEqualTo(Duration.ofSeconds(60));
  }
}
