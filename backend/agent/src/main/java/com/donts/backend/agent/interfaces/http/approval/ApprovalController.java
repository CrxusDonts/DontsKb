package com.donts.backend.agent.interfaces.http.approval;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.dto.ProposalDetail;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.content.artifact.DocumentArtifacts;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactReport;
import com.donts.backend.agent.interfaces.http.approval.dto.ProposalDecisionRequest;
import com.donts.backend.agent.interfaces.http.approval.dto.ProposalRespondRequest;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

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

  /**
   * 提案冻结的作品报告，按同一可信owner读取。
   */
  private final DocumentArtifacts artifacts;

  @GetMapping("/proposals/{id}")
  public ApiResponse<ProposalDetail> detail(@PathVariable String id) {
    SessionReference session = identity.capture();
    ProposalDetail detail = approvals.detail(session.ownerId(), id);
    ProposalDetail result =
        detail.toBuilder()
            .artifacts(
                artifacts.proposal(session.ownerId(), id).stream().map(ArtifactReport::of).toList())
            .build();
    return ApiResponse.success(result);
  }

  @PostMapping("/proposals/{id}/confirm")
  public ApiResponse<ProposalSummary> confirm(
      @PathVariable String id, @RequestBody ProposalDecisionRequest request) {
    SessionReference session = identity.capture();
    ProposalSummary proposal =
        approvals.confirm(session, id, request.operationId(), request.digest());
    return ApiResponse.success(proposal);
  }

  @PostMapping("/proposals/{id}/reconcile")
  public ApiResponse<ProposalSummary> reconcile(
      @PathVariable String id, @RequestBody ProposalDecisionRequest request) {
    SessionReference session = identity.capture();
    ProposalSummary proposal =
        approvals.reconcile(session, id, request.operationId(), request.digest());
    return ApiResponse.success(proposal);
  }

  @PostMapping("/proposals/{id}/reject")
  public ApiResponse<ProposalSummary> reject(
      @PathVariable String id, @RequestBody ProposalDecisionRequest request) {
    SessionReference session = identity.capture();
    ProposalSummary proposal =
        approvals.reject(session, id, request.operationId(), request.digest());
    return ApiResponse.success(proposal);
  }

  @PostMapping("/proposals/{id}/respond")
  public ApiResponse<ProposalSummary> respond(
      @PathVariable String id, @RequestBody ProposalRespondRequest request) {
    SessionReference session = identity.capture();
    ProposalSummary proposal =
        approvals.respond(
            session,
            id,
            request.operationId(),
            request.digest(),
            request.skipped(),
            request.answers());
    return ApiResponse.success(proposal);
  }

  @GetMapping("/operations/{operationId}")
  public ApiResponse<ProposalSummary> operation(@PathVariable String operationId) {
    SessionReference session = identity.capture();
    ProposalSummary proposal = approvals.operation(session.ownerId(), operationId);
    return ApiResponse.success(proposal);
  }
}
