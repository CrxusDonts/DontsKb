package com.donts.backend.http;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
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
  void serverSideBusinessExceptionsLogSafeWarnWhileClientErrorsStayQuiet() throws Exception {
    Logger logger = (Logger) LoggerFactory.getLogger(ApiErrors.class);
    ListAppender<ILoggingEvent> logs = new ListAppender<>();
    logs.start();
    logger.addAppender(logs);
    try {
      mvc.perform(post("/protocol-probe/limited")).andExpect(status().isTooManyRequests());
      assertThat(logs.list).isEmpty();

      mvc.perform(
              post("/protocol-probe/unavailable")
                  .header("Authorization", "Bearer secret-token-xyz")
                  .contentType(MediaType.APPLICATION_JSON)
                  .content("{\"secret\":\"super-sensitive-body\"}"))
          .andExpect(status().isServiceUnavailable())
          .andExpect(header().string("Cache-Control", "no-store"))
          .andExpect(
              content()
                  .json(
                      "{\"code\":\"dependency_unavailable\",\"desc\":\"依赖服务暂不可用\",\"data\":null}"));

      mvc.perform(post("/protocol-probe/internal"))
          .andExpect(status().isInternalServerError())
          .andExpect(header().string("Cache-Control", "no-store"))
          .andExpect(
              content()
                  .json("{\"code\":\"internal_error\",\"desc\":\"服务暂时无法完成请求\",\"data\":null}"));

      assertThat(logs.list).hasSize(2);
      assertThat(logs.list.get(0).getLevel()).isEqualTo(Level.WARN);
      assertThat(logs.list.get(0).getFormattedMessage())
          .contains("dependency_unavailable")
          .contains("503")
          .doesNotContain("secret-token-xyz")
          .doesNotContain("super-sensitive-body");
      assertThat(logs.list.get(1).getLevel()).isEqualTo(Level.WARN);
      assertThat(logs.list.get(1).getFormattedMessage()).contains("internal_error").contains("500");
    } finally {
      logger.detachAppender(logs);
      logs.stop();
    }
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

    @PostMapping("/protocol-probe/unavailable")
    void unavailable() {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }

    @PostMapping("/protocol-probe/internal")
    void internal() {
      throw new BusinessException(ErrorCode.INTERNAL_ERROR);
    }

    @PostMapping(path = "/protocol-probe", consumes = MediaType.APPLICATION_JSON_VALUE)
    Map<String, String> accept(@RequestBody Map<String, String> input) {
      return input;
    }
  }
}
