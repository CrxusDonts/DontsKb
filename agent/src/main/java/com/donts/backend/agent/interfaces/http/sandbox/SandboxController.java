package com.donts.backend.agent.interfaces.http.sandbox;

import com.donts.backend.agent.application.sandbox.dto.SandboxCapabilityView;
import com.donts.backend.agent.application.sandbox.port.SandboxAvailability;
import com.donts.backend.asset.api.*;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.identity.api.ExecutionIdentity;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.web.bind.annotation.*;

/**
 * 查询沙箱可用性，不返回密钥或模板连接令牌。
 */
@RestController
@RequestMapping("/api/v1/agent/sandbox")
@RequiredArgsConstructor
public class SandboxController {
  /**
   * 查询后端缺少的配置。
   */
  private final SandboxAvailability availability;

  /**
   * 获取当前设备会话的可信身份。
   */
  private final ExecutionIdentity identity;

  /**
   * 可选私有存储。
   */
  private final ObjectProvider<AssetApi> assets;

  /**
   * 上传不可变附件。
   */
  private final ObjectProvider<AssetUploadApi> uploads;

  /**
   * 管理临时附件。
   */
  private final ObjectProvider<AssetMaintenanceApi> temporary;

  @GetMapping("/capabilities")
  public ApiResponse<SandboxCapabilityView> capabilities() {
    identity.capture();
    List<String> missing = new ArrayList<>(availability.missing());
    if (assets.getIfAvailable() == null
        || uploads.getIfAvailable() == null
        || temporary.getIfAvailable() == null) {
      missing.add("assets");
    }
    SandboxCapabilityView view =
        SandboxCapabilityView.builder()
            .available(availability.available() && missing.isEmpty())
            .missing(missing)
            .maxInputAssets(5)
            .maxFileBytes(6291456)
            .maxArtifactFiles(32)
            .maxArtifactBytes(33554432)
            .maxOwnerSandboxes(1)
            .modelRequests(30)
            .toolCalls(80)
            .activeMillis(600000)
            .build();
    return ApiResponse.success(view);
  }
}
