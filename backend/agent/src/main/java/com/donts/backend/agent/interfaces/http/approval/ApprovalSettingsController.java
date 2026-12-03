package com.donts.backend.agent.interfaces.http.approval;

import com.donts.backend.agent.application.approval.ApprovalSettingsService;
import com.donts.backend.agent.application.approval.dto.ApprovalSettingsCommand;
import com.donts.backend.agent.application.approval.dto.ApprovalSettingsView;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.identity.api.ExecutionIdentity;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** 账号默认 Agent 审批模式设置 HTTP 入口。 */
@RestController
@RequestMapping("/api/v1/agent/approval-settings")
@RequiredArgsConstructor
public class ApprovalSettingsController {
  /** 禁止缓存响应头键。 */
  private static final String CACHE_CONTROL = "Cache-Control";

  /** 禁止缓存响应头值。 */
  private static final String NO_STORE = "no-store";

  /** 审批设置用例服务。 */
  private final ApprovalSettingsService settings;

  /** 当前可信会话身份。 */
  private final ExecutionIdentity identity;

  /** 读取当前账号默认审批模式设置。 */
  @GetMapping
  public ApiResponse<ApprovalSettingsView> get(HttpServletResponse response) {
    response.setHeader(CACHE_CONTROL, NO_STORE);
    return ApiResponse.success(settings.get(identity.capture().ownerId()));
  }

  /** 幂等保存当前账号默认审批模式设置。 */
  @PutMapping
  public ApiResponse<ApprovalSettingsView> save(
      @RequestBody ApprovalSettingsCommand command, HttpServletResponse response) {
    response.setHeader(CACHE_CONTROL, NO_STORE);
    return ApiResponse.success(settings.save(identity.capture().ownerId(), command));
  }
}
