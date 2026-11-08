package com.donts.backend.capture;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.*;

import com.donts.backend.capture.application.CaptureAgentFacade;
import com.donts.backend.capture.application.CaptureService;
import com.donts.backend.capture.interfaces.http.CaptureController;
import com.donts.backend.capture.interfaces.http.dto.CreateRequest;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.identity.api.CurrentActor;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletResponse;

class CaptureAgentApiTest {
  @Test
  void lowRiskScopeCannotCreateLinksAttachmentsOrEmptyNotes() {
    CaptureService service = mock(CaptureService.class);
    CaptureAgentFacade api = new CaptureAgentFacade(service);
    for (String text : List.of("", "  ", "https://example.com/secret", "https://127.0.0.1")) {
      assertThatThrownBy(() -> api.validateNote("标题", text)).isInstanceOf(BusinessException.class);
    }
    assertThat(api.validateNote(" 想法 ", "原文\n保留").text()).isEqualTo("原文\n保留");
    assertThat(api.validateNote(" 想法 ", "原文").title()).isEqualTo("想法");
    verifyNoInteractions(service);
  }

  @Test
  void ordinaryCaptureCreationCannotImpersonateAgentBusinessWrites() {
    CaptureService service = mock(CaptureService.class);
    CurrentActor actor = mock(CurrentActor.class);
    when(actor.requireUserId()).thenReturn("alice");
    CaptureController controller = new CaptureController(service, actor);
    CreateRequest request = new CreateRequest();
    request.setClientOperationId(UUID.randomUUID().toString());
    request.setRawText("手工文字");
    request.setSource("agent");
    MockHttpServletResponse response = new MockHttpServletResponse();
    assertThatThrownBy(() -> controller.create(request, response))
        .isInstanceOf(BusinessException.class);
    verifyNoInteractions(service);
  }
}
