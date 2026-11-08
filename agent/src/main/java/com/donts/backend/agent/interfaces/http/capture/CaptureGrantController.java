package com.donts.backend.agent.interfaces.http.capture;

import com.donts.backend.agent.application.capture.dto.CaptureGrantView;
import com.donts.backend.agent.application.capture.port.CaptureGrantStore;
import com.donts.backend.agent.interfaces.http.capture.dto.CaptureGrantRequest;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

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
    SessionReference session = identity.capture();
    List<CaptureGrantView> captureGrants = grants.list(session, id);
    return ApiResponse.success(captureGrants);
  }

  @PostMapping("/conversations/{id}/capture-grants")
  public ApiResponse<CaptureGrantView> grant(
      @PathVariable String id, @RequestBody CaptureGrantRequest request) {
    SessionReference session = identity.capture();
    CaptureGrantView grant = grants.grant(session, id, request.operationId(), request.seconds());
    return ApiResponse.success(grant);
  }

  @DeleteMapping("/capture-grants/{id}")
  public ApiResponse<Void> revoke(@PathVariable String id) {
    SessionReference session = identity.capture();
    grants.revoke(session, id);
    return ApiResponse.success(null);
  }
}
