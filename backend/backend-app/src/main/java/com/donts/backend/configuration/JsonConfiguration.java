package com.donts.backend.configuration;

import com.donts.backend.common.json.JsonUtils;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import tools.jackson.databind.json.JsonMapper;

@Configuration
public class JsonConfiguration {
  @Bean
  public JsonMapper jsonMapper() {
    // HTTP 与公共工具共用不可变实例，不再维护第二套 Jackson 配置。
    return JsonUtils.sharedMapper();
  }
}
