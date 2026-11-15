package com.donts.backend.http;

import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.donts.backend.agent.application.model.TaskModelSelections;
import com.donts.backend.identity.api.ExecutionIdentity;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class ConversationModelHttpTest {
  @Test
  void selectionReadUsesAuthenticatedOwnerAndNoStore() throws Exception {
    var selections = mock(TaskModelSelections.class);
    var identity = mock(ExecutionIdentity.class);
    when(identity.capture()).thenReturn(new ExecutionIdentity.SessionReference("owner", "digest"));
    var controller =
        Class.forName("com.donts.backend.agent.interfaces.http.model.ConversationModelController")
            .getConstructor(TaskModelSelections.class, ExecutionIdentity.class)
            .newInstance(selections, identity);
    var mvc = MockMvcBuilders.standaloneSetup(controller).build();
    mvc.perform(get("/api/v1/agent/conversations/conversation/model"))
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "no-store"));
    verify(selections)
        .getForSession(new ExecutionIdentity.SessionReference("owner", "digest"), "conversation");
  }
}
