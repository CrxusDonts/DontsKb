package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bCreatePolicy;
import com.donts.backend.common.json.JsonUtils;
import java.io.IOException;
import java.util.*;
import okhttp3.*;
import okio.Buffer;
import org.junit.jupiter.api.Test;

class SandboxTransportTest {
  @Test
  void creationIsSingleOfflineTaggedDispatchEvenIfResponseIsLost() throws Exception {
    var policy = new E2bCreatePolicy("fixed-operation");
    var chain = mock(Interceptor.Chain.class);
    when(chain.request())
        .thenReturn(
            new Request.Builder()
                .url("https://api.e2b.app/sandboxes")
                .post(
                    RequestBody.create(
                        "{\"templateID\":\"fixed\",\"timeout\":60}",
                        MediaType.get("application/json")))
                .build());
    when(chain.proceed(any()))
        .thenAnswer(
            c -> {
              Request request = c.getArgument(0);
              var bytes = new Buffer();
              request.body().writeTo(bytes);
              var body = JsonUtils.fromJson(bytes.readUtf8(), Map.class);
              assertThat(body.get("allow_internet_access")).isEqualTo(false);
              assertThat(body.get("secure")).isEqualTo(true);
              assertThat(((Map<?, ?>) body.get("metadata")).get("dontskb_role"))
                  .isEqualTo("agent-code-v1");
              throw new IOException("lost response");
            });
    assertThatThrownBy(() -> policy.intercept(chain)).isInstanceOf(IOException.class);
    assertThatThrownBy(() -> policy.intercept(chain)).isInstanceOf(IOException.class);
    verify(chain, times(1)).proceed(any());
  }

  @Test
  void apiCredentialNeverFlowsToSandboxPortOrRedirect() throws Exception {
    var policy = new E2bCreatePolicy("operation");
    var chain = mock(Interceptor.Chain.class);
    when(chain.request())
        .thenReturn(
            new Request.Builder()
                .url("https://49983-test.e2b.app/files")
                .header("X-API-Key", "fixture")
                .build());
    assertThatThrownBy(() -> policy.intercept(chain)).isInstanceOf(IOException.class);
    verify(chain, never()).proceed(any());
  }
}
