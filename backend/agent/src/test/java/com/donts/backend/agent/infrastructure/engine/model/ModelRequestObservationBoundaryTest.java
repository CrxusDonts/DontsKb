package com.donts.backend.agent.infrastructure.engine.model;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException;
import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException.Reason;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelRequestBinding;
import com.donts.backend.agent.application.model.dto.ModelTokenUsage;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.google.genai.types.BlockedReason;
import com.google.genai.types.Candidate;
import com.google.genai.types.FinishReason;
import com.google.genai.types.GenerateContentResponse;
import com.google.genai.types.GenerateContentResponsePromptFeedback;
import com.google.genai.types.GenerateContentResponseUsageMetadata;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.function.Consumer;
import okhttp3.Interceptor;
import okhttp3.MediaType;
import okhttp3.Request;
import okhttp3.RequestBody;
import okio.Buffer;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.ValueSource;

class ModelRequestObservationBoundaryTest {
  @ParameterizedTest
  @EnumSource(
      value = Reason.class,
      names = {
        "TRANSPORT_INTERRUPTED",
        "REQUEST_TIMEOUT",
        "MISSING_TERMINAL",
        "PROVIDER_INCOMPLETE"
      })
  void stopUsageStaysReservedWhenTheFlowDoesNotComplete(Reason reason) {
    Consumer<ModelTokenUsage> settlement = mock();
    var observation = observation(settlement);
    observation.acceptGemini(terminalUsage(), "STOP");
    var abort = new IncompleteModelOutputException(reason);
    observation.fail(abort);
    verifyNoInteractions(settlement);
    assertThat(abort.isUsageSettlementFailed()).isFalse();
  }

  @Test
  void settlesTerminalUsageWhenRecoveryRejectsARepeatedReadLocally() {
    Consumer<ModelTokenUsage> settlement = mock();
    var observation = observation(settlement);
    observation.acceptGemini(terminalUsage(), "STOP");
    observation.fail(new IncompleteModelOutputException(Reason.RECOVERY_NO_PROGRESS, true));
    verify(settlement).accept(new ModelTokenUsage(10, 14, 0));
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

    assertThatThrownBy(
            () -> observation(usage -> fail("Unexpected settlement")).observeGeminiRequest(chain))
        .isInstanceOf(ModelRequestObservation.WireCapVerificationException.class)
        .isNotInstanceOf(IOException.class)
        .hasNoCause()
        .hasMessageNotContaining("private argument");
    verify(chain, never()).proceed(any());
  }

  @Test
  void unspecifiedPromptFeedbackIsAnIntermediateFrame() {
    var feedback =
        GenerateContentResponsePromptFeedback.builder()
            .blockReason(BlockedReason.Known.BLOCKED_REASON_UNSPECIFIED)
            .build();
    var packet = GenerateContentResponse.builder().promptFeedback(feedback).build();

    var parsed = new GeminiVisualFormatter(null).parseResponse(packet, Instant.now());
    assertThat(parsed.getFinishReason()).isNull();
  }

  @Test
  void sendsExactlyTheVerifiedBytesWithoutAskingTheSdkToWriteAgain() throws IOException {
    byte[] json =
        "{ \"contents\":[\"中文\"], \"generationConfig\":{\"maxOutputTokens\":512} }"
            .getBytes(StandardCharsets.UTF_8);
    var sdkBody = mock(RequestBody.class);
    when(sdkBody.contentLength()).thenReturn((long) json.length);
    doAnswer(invocation -> invocation.getArgument(0, okio.BufferedSink.class).write(json))
        .when(sdkBody)
        .writeTo(any());
    var chain = mock(Interceptor.Chain.class);
    var request = new Request.Builder().url("http://localhost/probe").post(sdkBody).build();
    when(chain.request()).thenReturn(request);
    when(chain.proceed(any()))
        .thenAnswer(
            invocation -> {
              Request outbound = invocation.getArgument(0);
              try (var sink = new Buffer()) {
                outbound.body().writeTo(sink);
                assertThat(sink.readByteArray()).isEqualTo(json);
              }
              return mock(okhttp3.Response.class);
            });

    observation(usage -> fail("Unexpected settlement")).observeGeminiRequest(chain);
    verify(sdkBody, times(1)).writeTo(any());
  }

  @ParameterizedTest
  @EnumSource(
      value = ErrorCode.class,
      names = {"AGENT_LEASE_LOST", "UNAUTHENTICATED", "AGENT_BUDGET_EXHAUSTED"})
  void completeResponsePropagatesAuthoritativeSettlementFailure(ErrorCode code) {
    Consumer<ModelTokenUsage> settlement = mock();
    var observation = observation(settlement);
    var failure = new BusinessException(code);
    doThrow(failure).when(settlement).accept(any());
    observation.acceptGemini(terminalUsage(), "STOP");

    assertThatThrownBy(observation::complete).isSameAs(failure);
    observation.complete();
    observation.cancel();
    verify(settlement).accept(new ModelTokenUsage(10, 14, 0));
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

  private static ModelRequestObservation observation(Consumer<ModelTokenUsage> settleUsage) {
    var binding =
        ModelRequestBinding.builder()
            .requestId("request")
            .options(new ModelExecutionOptions(null, 512, 30))
            .build();
    var observation = new ModelRequestObservation(binding, settleUsage);
    observation.configure("gemini", "http://localhost", "fixture", false);
    return observation;
  }
}
