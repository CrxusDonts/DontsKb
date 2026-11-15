package com.donts.backend.agent.interfaces.http.serviceconfig;

import com.donts.backend.agent.application.serviceconfig.ToolServiceSettings;
import com.donts.backend.agent.application.serviceconfig.dto.*;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.identity.api.ExecutionIdentity;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/v1/agent/service-settings/{provider}")
public class ToolServiceSettingsController {
  /** 本人服务配置用例。 */
  private final ToolServiceSettings settings;

  /** 认证会话校验。 */
  private final ExecutionIdentity identity;

  @GetMapping
  public ApiResponse<ToolServiceSettingsView> read(
      @PathVariable String provider, HttpServletResponse response) {
    response.setHeader("Cache-Control", "no-store");
    return ApiResponse.success(settings.read(identity.capture(), provider));
  }

  @PutMapping
  public ApiResponse<ToolServiceSettingsView> save(
      @PathVariable String provider,
      @RequestBody ToolServiceSettingsCommand command,
      HttpServletResponse response) {
    response.setHeader("Cache-Control", "no-store");
    return ApiResponse.success(settings.save(identity.capture(), provider, command));
  }
}
