package com.donts.backend.agent.interfaces.http.model;

import com.donts.backend.agent.application.model.ModelSettings;
import com.donts.backend.agent.application.model.dto.*;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.identity.api.ExecutionIdentity;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

/**
 * 统一Bearer下的本人模型设置；凭据只接收，不回显。
 */
@RestController
@RequestMapping("/api/v1/agent/model-settings")
@RequiredArgsConstructor
public class ModelSettingsController {
  /**
   * 管理模型配置版本和操作回执。
   */
  private final ModelSettings settings;

  /**
   * 可信owner及设备会话。
   */
  private final ExecutionIdentity identity;

  @GetMapping
  public ApiResponse<ModelSettingsView> get(HttpServletResponse response) {
    response.setHeader("Cache-Control", "no-store");
    ModelSettingsView view = settings.get(identity.capture().ownerId());
    return ApiResponse.success(view);
  }

  @PutMapping
  public ApiResponse<ModelSettingsView> save(
      @RequestBody ModelSettingsCommand command, HttpServletResponse response) {
    response.setHeader("Cache-Control", "no-store");
    ModelSettingsView view = settings.save(identity.capture().ownerId(), command);
    return ApiResponse.success(view);
  }
}
