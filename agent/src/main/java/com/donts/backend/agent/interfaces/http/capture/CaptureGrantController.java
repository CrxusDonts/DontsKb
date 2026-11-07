package com.donts.backend.agent.interfaces.http.capture;

import com.donts.backend.agent.application.capture.dto.CaptureGrantView;
import com.donts.backend.agent.application.capture.port.CaptureGrantStore;
import com.donts.backend.agent.interfaces.http.capture.dto.CaptureGrantRequest;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.identity.api.ExecutionIdentity;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/agent")
@RequiredArgsConstructor
public class CaptureGrantController {
  /**
   * 会话与设备范围的收集授权及撤销边界。
   */
  private final CaptureGrantStore grants;

  /**
   * 提供当前账号与设备会话身份，不从请求读取归属。
   */
  private final ExecutionIdentity identity;

  @GetMapping("/conversations/{id}/capture-grants")
  public ApiResponse<List<CaptureGrantView>> list(@PathVariable String id) {
    return ApiResponse.success(grants.list(identity.capture(), id));
  }

  @PostMapping("/conversations/{id}/capture-grants")
  public ApiResponse<CaptureGrantView> grant(
      @PathVariable String id, @RequestBody CaptureGrantRequest request) {
    return ApiResponse.success(
        grants.grant(identity.capture(), id, request.operationId(), request.seconds()));
  }

  @DeleteMapping("/capture-grants/{id}")
  public ApiResponse<Void> revoke(@PathVariable String id) {
    grants.revoke(identity.capture(), id);
    return ApiResponse.success(null);
  }
}
