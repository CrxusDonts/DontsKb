package com.donts.backend.http.application;

import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.http.application.dto.ApplicationView;
import com.donts.backend.identity.api.ApplicationMetadataApi;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 客户端所需的可信部署地址，不暴露中间件或凭据。
 */
@RestController
@RequiredArgsConstructor
public class ApplicationController {
  /**
   * 与设备确认入口共用的可信应用元数据契约。
   */
  private final ApplicationMetadataApi metadata;

  @GetMapping("/api/v1/application")
  public ApiResponse<ApplicationView> read() {
    return ApiResponse.success(new ApplicationView(metadata.appOrigin()));
  }
}
