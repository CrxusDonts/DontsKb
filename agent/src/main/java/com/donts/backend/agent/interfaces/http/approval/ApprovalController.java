package com.donts.backend.agent.interfaces.http.approval;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.dto.ProposalDetail;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.interfaces.http.approval.dto.ProposalDecisionRequest;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.identity.api.ExecutionIdentity;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/agent")
@RequiredArgsConstructor
public class ApprovalController {
  /**
   * 不可变提案的展示、明确决定与原操作核实用例。
   */
  private final ApprovalService approvals;

  /**
   * 服务端可信设备会话，客户端不能自报所属账号。
   */
  private final ExecutionIdentity identity;

  @GetMapping("/proposals/{id}")
  public ApiResponse<ProposalDetail> detail(@PathVariable String id) {
    return ApiResponse.success(approvals.detail(identity.capture().ownerId(), id));
  }

  @PostMapping("/proposals/{id}/confirm")
  public ApiResponse<ProposalSummary> confirm(
      @PathVariable String id, @RequestBody ProposalDecisionRequest request) {
    return ApiResponse.success(
        approvals.confirm(identity.capture(), id, request.operationId(), request.digest()));
  }

  @PostMapping("/proposals/{id}/reconcile")
  public ApiResponse<ProposalSummary> reconcile(
      @PathVariable String id, @RequestBody ProposalDecisionRequest request) {
    return ApiResponse.success(
        approvals.reconcile(identity.capture(), id, request.operationId(), request.digest()));
  }

  @PostMapping("/proposals/{id}/reject")
  public ApiResponse<ProposalSummary> reject(
      @PathVariable String id, @RequestBody ProposalDecisionRequest request) {
    return ApiResponse.success(
        approvals.reject(identity.capture(), id, request.operationId(), request.digest()));
  }

  @GetMapping("/operations/{operationId}")
  public ApiResponse<ProposalSummary> operation(@PathVariable String operationId) {
    return ApiResponse.success(approvals.operation(identity.capture().ownerId(), operationId));
  }
}
