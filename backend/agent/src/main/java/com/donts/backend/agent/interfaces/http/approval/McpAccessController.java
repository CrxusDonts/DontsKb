package com.donts.backend.agent.interfaces.http.approval;

import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.mcp.McpAccessRequests;
import com.donts.backend.agent.interfaces.http.approval.dto.McpAccessAuthorizeRequest;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/agent/proposals")
@RequiredArgsConstructor
public class McpAccessController {
  /** 访问请求与用户授权的应用服务。 */
  private final McpAccessRequests access;

  /** HTTP 请求绑定的可信设备会话。 */
  private final ExecutionIdentity identity;

  @PostMapping("/{id}/authorize-mcp")
  public ApiResponse<ProposalSummary> authorize(
      @PathVariable String id, @RequestBody McpAccessAuthorizeRequest request) {
    SessionReference session = identity.capture();
    ProposalSummary proposal =
        access.authorize(
            session,
            id,
            request.operationId(),
            request.digest(),
            request.connectionId(),
            request.resource());
    return ApiResponse.success(proposal);
  }
}
