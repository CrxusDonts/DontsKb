package com.donts.backend.agent.infrastructure.engine.model;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException;
import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException.Reason;
import com.donts.backend.agent.application.model.TaskModelSelections;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelRequestBinding;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.google.genai.types.Candidate;
import com.google.genai.types.FinishReason;
import com.google.genai.types.GenerateContentResponse;
import com.google.genai.types.GenerateContentResponseUsageMetadata;
import java.io.IOException;
import okhttp3.Interceptor;
import okhttp3.MediaType;
import okhttp3.Request;
import okhttp3.RequestBody;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.ValueSource;

class ModelRequestObservationBoundaryTest {
  @ParameterizedTest
  @EnumSource(
      value = Reason.class,
      names = {"TRANSPORT_INTERRUPTED", "MISSING_TERMINAL", "PROVIDER_INCOMPLETE"})
  void stopUsageStaysReservedWhenTheFlowDoesNotComplete(Reason reason) {
    var observation = observation();
    var selections = mock(TaskModelSelections.class);
    var lease = RunLease.builder().ownerId("owner").taskId("task").runId("run").build();
    observation.acceptGemini(terminalUsage());
    var abort = new IncompleteModelOutputException(reason);
    observation.fail(selections, lease, abort);
    verifyNoInteractions(selections);
    assertThat(ModelRequestObservation.settlementFailed(abort)).isFalse();
  }

  @ParameterizedTest
  @ValueSource(
      strings = {
        "{bad JSON and private argument",
        "{\"contents\":[\"private argument\"],\"generationConfig\":{\"maxOutputTokens\":9999}}"
      })
  void refusesMalformedOrUnsafeSerializedCapBeforeDispatch(String payload) throws IOException {
    var chain = mock(Interceptor.Chain.class);
    var body = RequestBody.create(payload, MediaType.get("application/json"));
    var request = new Request.Builder().url("http://localhost/probe").post(body).build();
    when(chain.request()).thenReturn(request);

    assertThatThrownBy(() -> observation().observeGeminiRequest(chain))
        .isInstanceOf(ModelRequestObservation.WireCapVerificationException.class)
        .isNotInstanceOf(IOException.class)
        .hasNoCause()
        .hasMessageNotContaining("private argument");
    verify(chain, never()).proceed(any());
  }

  @ParameterizedTest
  @EnumSource(
      value = ErrorCode.class,
      names = {"AGENT_LEASE_LOST", "UNAUTHENTICATED", "AGENT_BUDGET_EXHAUSTED"})
  void completeResponsePropagatesAuthoritativeSettlementFailure(ErrorCode code) {
    var observation = observation();
    var selections = mock(TaskModelSelections.class);
    var lease = RunLease.builder().ownerId("owner").taskId("task").runId("run").build();
    var failure = new BusinessException(code);
    doThrow(failure).when(selections).settle(eq(lease), eq("request"), any());
    observation.acceptGemini(terminalUsage());

    assertThatThrownBy(() -> observation.finish(selections, lease)).isSameAs(failure);
    assertThat(ModelRequestObservation.settlementFailed(failure)).isTrue();
    observation.finish(selections, lease);
    observation.cancel();
    verify(selections).settle(eq(lease), eq("request"), any());
  }

  private static GenerateContentResponse terminalUsage() {
    var usage =
        GenerateContentResponseUsageMetadata.builder()
            .promptTokenCount(10)
            .candidatesTokenCount(12)
            .thoughtsTokenCount(2)
            .cachedContentTokenCount(0)
            .totalTokenCount(24)
            .build();
    var candidate = Candidate.builder().finishReason(FinishReason.Known.STOP).build();
    var terminal =
        GenerateContentResponse.builder().candidates(candidate).usageMetadata(usage).build();
    return terminal;
  }

  private static ModelRequestObservation observation() {
    var binding =
        ModelRequestBinding.builder()
            .requestId("request")
            .options(new ModelExecutionOptions(null, 512, 30))
            .build();
    var observation = new ModelRequestObservation(binding);
    observation.configure("gemini", "http://localhost", "fixture", false);
    return observation;
  }
}
