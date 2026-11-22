package com.donts.backend.agent.application.approval.port;

import com.donts.backend.agent.application.approval.dto.CreateProposalContent;
import com.donts.backend.agent.application.approval.dto.EditProposalContent;
import com.donts.backend.agent.application.approval.dto.PreparedProposalBody;
import com.donts.backend.agent.application.approval.dto.ProposalResolution;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.dto.UserInputAnswer;
import com.donts.backend.agent.application.approval.dto.UserInputContent;
import com.donts.backend.agent.application.approval.dto.UserInputDetail;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.capture.api.CaptureAgentApi.Note;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.List;
import java.util.Optional;

public interface ApprovalStore {
  ProposalSummary prepare(
      ExecutionLease lease, String call, String document, EditProposalContent content);

  ProposalSummary prepareCreate(ExecutionLease lease, String call, CreateProposalContent content);

  ProposalSummary freezeWorkflow(
      ExecutionLease lease, String target, Object content, PreparedProposalBody body);

  ProposalSummary confirmCreate(
      SessionReference session,
      String id,
      String operation,
      String digest,
      CreateProposalContent content);

  Optional<ProposalSummary> byCall(String owner, String task, long revision, String call);

  ProposalSummary prepareCapture(ExecutionLease lease, String call, Note note);

  boolean autoCapture(ExecutionLease lease, String id);

  ProposalSummary confirmCapture(
      SessionReference session, String id, String operation, String digest);

  ProposalSummary prepareUserInput(ExecutionLease lease, String call, UserInputContent content);

  UserInputDetail userInput(String owner, String id);

  ProposalSummary respondUserInput(
      SessionReference session,
      String id,
      String operation,
      String digest,
      boolean skipped,
      List<UserInputAnswer> answers);

  ProposalSummary inspect(String owner, String id);

  String body(String owner, String id);

  void offload(ExecutionLease lease, String id, String asset);

  ProposalSummary confirm(
      SessionReference session,
      String id,
      String operation,
      String digest,
      EditProposalContent content);

  ProposalSummary reject(SessionReference session, String id, String operation, String digest);

  List<ProposalResolution> resolutions(ExecutionLease lease);

  ProposalSummary operation(String owner, String operation);
}
