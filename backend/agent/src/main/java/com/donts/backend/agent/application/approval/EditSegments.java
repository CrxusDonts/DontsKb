package com.donts.backend.agent.application.approval;

import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.ProposalKind;
import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Optional;
import java.util.Set;

/** 从任务的正式审批回执重建文章保存进度，兼容分段能力上线前的单次编辑。 */
public final class EditSegments {
  private EditSegments() {}

  public static List<ProposalSummary> saved(List<ProposalSummary> proposals, long goalRevision) {
    Set<String> seen = new HashSet<>();
    return proposals.stream()
        .filter(p -> p.goalRevision() == goalRevision && isSavedEdit(p))
        .sorted(
            Comparator.comparing(
                    ProposalSummary::updatedAt, Comparator.nullsFirst(Comparator.naturalOrder()))
                .thenComparing(ProposalSummary::id))
        .filter(p -> seen.add(p.receipt().operationId()))
        .toList();
  }

  /** 多篇文章交错保存时，只以各篇最新一段的回执决定是否还需续改。 */
  public static Optional<ProposalSummary> nextOpen(List<ProposalSummary> saved) {
    LinkedHashMap<String, ProposalSummary> latest = new LinkedHashMap<>();
    for (ProposalSummary p : saved) {
      if (p.receipt().segment() != null) {
        latest.putLast(p.targetId(), p);
      }
    }
    return latest.values().stream().filter(p -> p.receipt().segment().next() != null).findFirst();
  }

  public static boolean isSavedEdit(ProposalSummary proposal) {
    OperationReceipt receipt = proposal.receipt();
    return ProposalKind.DOCUMENT_EDIT.getCode().equals(proposal.kind())
        && ProposalStatus.APPLIED.getCode().equals(proposal.status())
        && receipt != null
        && proposal.kind().equals(receipt.action())
        && receipt.targetId() != null
        && receipt.targetId().equals(proposal.targetId())
        && receipt.operationId() != null
        && !receipt.operationId().isBlank()
        && receipt.revision() > proposal.baseRevision();
  }
}
