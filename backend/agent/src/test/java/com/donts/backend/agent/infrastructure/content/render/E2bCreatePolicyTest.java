package com.donts.backend.agent.infrastructure.content.render;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.infrastructure.sandbox.*;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bControlClient;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bCreatePolicy;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bRuntime;
import com.donts.backend.common.json.JsonUtils;
import java.io.IOException;
import java.util.Map;
import okhttp3.*;
import okio.Buffer;
import org.junit.jupiter.api.Test;

class E2bCreatePolicyTest {
  @Test
  void creationIsOfflineSecuredTaggedAndSentOnlyOnce() throws Exception {
    String operation = "74d714a6-9290-4e27-aa1b-6e6df0cab707";
    E2bCreatePolicy policy = new E2bCreatePolicy(operation);
    Request request =
        new Request.Builder()
            .url("https://api.e2b.app/sandboxes")
            .post(
                RequestBody.create(
                    "{\"templateID\":\"fixed\",\"timeout\":60}", MediaType.get("application/json")))
            .build();
    Interceptor.Chain chain = mock(Interceptor.Chain.class);
    when(chain.request()).thenReturn(request);
    when(chain.proceed(any()))
        .thenAnswer(
            invocation -> {
              Request forwarded = invocation.getArgument(0);
              assertThat(forwarded.header("Idempotency-Key")).isEqualTo(operation);
              Buffer bytes = new Buffer();
              forwarded.body().writeTo(bytes);
              Map<?, ?> body = JsonUtils.fromJson(bytes.readUtf8(), Map.class);
              assertThat(body.get("allow_internet_access")).isEqualTo(false);
              assertThat(body.get("secure")).isEqualTo(true);
              assertThat(((Map<?, ?>) body.get("metadata")).get("dontskb_operation"))
                  .isEqualTo(operation);
              return new Response.Builder()
                  .request(forwarded)
                  .protocol(Protocol.HTTP_1_1)
                  .code(200)
                  .message("OK")
                  .body(ResponseBody.create("{}", MediaType.get("application/json")))
                  .build();
            });
    policy.intercept(chain).close();
    assertThatThrownBy(() -> policy.intercept(chain)).isInstanceOf(IOException.class);
    verify(chain, times(1)).proceed(any());
  }

  @Test
  void redirectsOrUntrustedHostsCannotReceiveCredentials() throws Exception {
    E2bCreatePolicy policy = new E2bCreatePolicy("operation");
    Interceptor.Chain chain = mock(Interceptor.Chain.class);
    when(chain.request())
        .thenReturn(new Request.Builder().url("https://attacker.example/sandboxes").build());
    assertThatThrownBy(() -> policy.intercept(chain)).isInstanceOf(IOException.class);
    verify(chain, never()).proceed(any());
  }

  @Test
  void missingConfigHasSafeUnavailableResultBeforeRemoteDispatch() {
    var connections =
        org.mockito.Mockito.mock(
            com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnections.class);
    E2bRuntime runtime =
        new E2bRuntime(
            connections,
            new E2bControlClient(
                connections,
                owner ->
                    com.donts.backend.agent.infrastructure.serviceconfig
                        .ToolServiceOutboundProxyResolver.resolveFrom(connections, owner, false)),
            owner ->
                com.donts.backend.agent.infrastructure.serviceconfig
                    .ToolServiceOutboundProxyResolver.resolveFrom(connections, owner, false));
    E2bArtifactRenderer renderer = new E2bArtifactRenderer(runtime);
    assertThatThrownBy(
            () ->
                renderer.render(
                    com.donts.backend.agent.ToolServiceFixtures.lease(),
                    ArtifactKind.MERMAID,
                    new ValidatedSource(
                        "graph TD; A-->B", java.util.List.of(), java.util.List.of())))
        .isInstanceOf(
            com.donts.backend.agent.application.content.artifact.dto.ArtifactSourceException.class);
  }
}
