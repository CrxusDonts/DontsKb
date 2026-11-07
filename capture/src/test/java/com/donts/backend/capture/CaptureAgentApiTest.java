package com.donts.backend.capture;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.capture.application.CaptureAgentFacade;
import com.donts.backend.capture.application.CaptureService;
import com.donts.backend.common.error.BusinessException;
import org.junit.jupiter.api.Test;

class CaptureAgentApiTest {
  @Test
  void lowRiskScopeCannotCreateLinksAttachmentsOrEmptyNotes() {
    var service = mock(CaptureService.class);
    var api = new CaptureAgentFacade(service);
    for (String text :
        java.util.List.of("", "  ", "https://example.com/secret", "https://127.0.0.1")) {
      assertThatThrownBy(() -> api.validateNote("标题", text)).isInstanceOf(BusinessException.class);
    }
    assertThat(api.validateNote(" 想法 ", "原文\n保留").text()).isEqualTo("原文\n保留");
    assertThat(api.validateNote(" 想法 ", "原文").title()).isEqualTo("想法");
    verifyNoInteractions(service);
  }

  @Test
  void ordinaryCaptureCreationCannotImpersonateAgentBusinessWrites() {
    var service = mock(CaptureService.class);
    var actor = mock(com.donts.backend.identity.api.CurrentActor.class);
    when(actor.requireUserId()).thenReturn("alice");
    var controller =
        new com.donts.backend.capture.interfaces.http.CaptureController(service, actor);
    var request = new com.donts.backend.capture.interfaces.http.dto.CreateRequest();
    request.setClientOperationId(java.util.UUID.randomUUID().toString());
    request.setRawText("手工文字");
    request.setSource("agent");
    assertThatThrownBy(
            () ->
                controller.create(
                    request, new org.springframework.mock.web.MockHttpServletResponse()))
        .isInstanceOf(BusinessException.class);
    verifyNoInteractions(service);
  }
}
