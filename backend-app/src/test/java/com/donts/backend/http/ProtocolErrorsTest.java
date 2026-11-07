package com.donts.backend.http;

import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

class ProtocolErrorsTest {
  /**
   * 只验证自定义异常边界，使用真实 MVC 协议处理，不连接外部服务。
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
