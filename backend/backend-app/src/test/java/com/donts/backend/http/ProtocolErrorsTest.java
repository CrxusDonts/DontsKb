package com.donts.backend.http;

import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.request.async.AsyncRequestNotUsableException;

class ProtocolErrorsTest {
  /**
   * 测试异常的 MVC 响应，不连接外部服务。
   */
  private final MockMvc mvc =
      MockMvcBuilders.standaloneSetup(new ProtocolProbe())
          .setControllerAdvice(new ApiErrors(), new RequestBodyLimit())
          .build();

  @Test
  void unsupportedMethodRemainsMethodNotAllowed() throws Exception {
    mvc.perform(put("/protocol-probe"))
        .andExpect(status().isMethodNotAllowed())
        .andExpect(header().string("Allow", "POST"))
        .andExpect(header().string("Cache-Control", "no-store"))
        .andExpect(
            content()
                .json("{\"code\":\"method_not_allowed\",\"desc\":\"接口不支持此请求方法\",\"data\":null}"));
  }

  @Test
  void unsupportedMediaTypeIsNotReportedAsInternalFailure() throws Exception {
    mvc.perform(post("/protocol-probe").contentType(MediaType.TEXT_PLAIN).content("hello"))
        .andExpect(status().isUnsupportedMediaType())
        .andExpect(jsonPath("$.code").value("unsupported_media_type"))
        .andExpect(content().string(containsString("\"data\":null")));
  }

  @Test
  void malformedJsonReturnsPublicInputError() throws Exception {
    mvc.perform(post("/protocol-probe").contentType(MediaType.APPLICATION_JSON).content("{invalid"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("invalid_input"))
        .andExpect(content().string(containsString("\"data\":null")));
  }

  @Test
  void rateLimitedBusinessFailureKeepsHttpStatusAndRetryHeader() throws Exception {
    mvc.perform(post("/protocol-probe/limited"))
        .andExpect(status().isTooManyRequests())
        .andExpect(header().string("Retry-After", "60"))
        .andExpect(header().string("Cache-Control", "no-store"))
        .andExpect(
            content().json("{\"code\":\"rate_limited\",\"desc\":\"请求过于频繁，请稍后重试\",\"data\":null}"));
  }

  @Test
  void asyncDisconnectAndCommittedOrSseResponsesDoNotEmitJsonErrorBody() {
    ApiErrors handler = new ApiErrors();
    handler.asyncNotUsable(new AsyncRequestNotUsableException("broken pipe"));

    MockHttpServletResponse sseResponse = new MockHttpServletResponse();
    sseResponse.setContentType("text/event-stream;charset=UTF-8");
    org.assertj.core.api.Assertions.assertThat(
            handler.unexpected(new IllegalStateException("stream closed"), sseResponse))
        .isNull();
    org.assertj.core.api.Assertions.assertThat(sseResponse.getStatus()).isEqualTo(200);

    MockHttpServletResponse committed = new MockHttpServletResponse();
    committed.setCommitted(true);
    org.assertj.core.api.Assertions.assertThat(
            handler.unexpected(new IllegalStateException("already written"), committed))
        .isNull();

    MockHttpServletResponse normal = new MockHttpServletResponse();
    var jsonError = handler.unexpected(new IllegalStateException("boom"), normal);
    org.assertj.core.api.Assertions.assertThat(jsonError).isNotNull();
    org.assertj.core.api.Assertions.assertThat(jsonError.code()).isEqualTo("internal_error");
    org.assertj.core.api.Assertions.assertThat(normal.getStatus()).isEqualTo(500);
  }

  @RestController
  static class ProtocolProbe {
    @PostMapping("/protocol-probe/limited")
    void limited() {
      throw new BusinessException(ErrorCode.RATE_LIMITED);
    }

    @PostMapping(path = "/protocol-probe", consumes = MediaType.APPLICATION_JSON_VALUE)
    Map<String, String> accept(@RequestBody Map<String, String> input) {
      return input;
    }
  }
}
