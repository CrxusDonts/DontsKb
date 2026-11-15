package com.donts.backend.http;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.identity.api.ExecutionIdentity;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class ModelProfilesHttpTest {
  @Test
  void listUsesAuthenticatedOwnerAndDisablesCaching() throws Exception {
    var identity = mock(ExecutionIdentity.class);
    when(identity.capture()).thenReturn(new ExecutionIdentity.SessionReference("owner", "digest"));
    var profiles = mock(ModelProfiles.class);
    var controller =
        Class.forName("com.donts.backend.agent.interfaces.http.model.ModelProfilesController")
            .getConstructor(ModelProfiles.class, ExecutionIdentity.class)
            .newInstance(profiles, identity);
    var mvc = MockMvcBuilders.standaloneSetup(controller).build();
    mvc.perform(get("/api/v1/agent/model-profiles"))
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "no-store"));
    verify(profiles)
        .listForSession(new ExecutionIdentity.SessionReference("owner", "digest"), null, 20);
    assertThat(controller).isNotNull();
  }
}
