package com.donts.backend.http.application;

import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.http.application.dto.ApplicationView;
import com.donts.backend.identity.application.device.DeviceIdentityProperties;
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
   * 与设备确认入口共用的受校验部署配置。
   */
  private final DeviceIdentityProperties deployment;

  @GetMapping("/api/v1/application")
  public ApiResponse<ApplicationView> read() {
    return ApiResponse.success(new ApplicationView(deployment.appOrigin()));
  }
}
