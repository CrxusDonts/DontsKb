package com.donts.backend.http;

import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.donts.backend.agent.application.model.ModelProviders;
import com.donts.backend.agent.application.model.dto.ModelProviderList;
import com.donts.backend.agent.application.model.dto.ModelProviderView;
import com.donts.backend.agent.interfaces.http.model.ModelProvidersController;
import com.donts.backend.identity.api.ExecutionIdentity;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class ModelProvidersHttpTest {
  @Test
  void listReturnsOnlyPublicProviderFieldsForCapturedOwner() throws Exception {
    var identity = mock(ExecutionIdentity.class);
    var session = new ExecutionIdentity.SessionReference("owner", "digest");
    when(identity.capture()).thenReturn(session);
    var providers = mock(ModelProviders.class);
    when(providers.list(session))
        .thenReturn(
            new ModelProviderList(
                1,
                List.of(
                    new ModelProviderView(
                        "provider",
                        "Provider",
                        "gemini",
                        "https://example.test",
                        true,
                        1,
                        true,
                        false))));
    var mvc =
        MockMvcBuilders.standaloneSetup(new ModelProvidersController(providers, identity)).build();
    mvc.perform(get("/api/v1/agent/model-providers"))
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "no-store"))
        .andExpect(jsonPath("$.data.items[0].apiStyle").value("gemini"))
        .andExpect(jsonPath("$.data.items[0].hasApiKey").value(true))
        .andExpect(jsonPath("$.data.items[0].credential").doesNotExist())
        .andExpect(jsonPath("$.data.items[0].apiKey").doesNotExist());
    verify(providers).list(session);
  }
}
