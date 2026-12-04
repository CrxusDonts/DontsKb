package com.donts.backend.agent.application.task.dto;

import com.donts.backend.agent.application.approval.EditSegments;
import com.donts.backend.agent.application.approval.dto.EditSegment;
import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.ProposalKind;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.domain.task.model.DeliveryItem;
import com.donts.backend.agent.domain.task.model.DeliveryKind;
import java.util.List;
import java.util.Optional;
import lombok.Builder;

/**
 * 当前任务目标的文章保存与续改位置。
 *
 * @param readBeforeSave 已读取文章且没有任何保存回执
 * @param savedSegments 当前目标已保存的编辑次数
 * @param lastSavedLabel 最近一次正式保存的段名或修改摘要
 * @param lastSavedRevision 最近一次正式保存的文章修订
 * @param nextSegmentLabel 尚待处理的下一段
 * @param nextDocumentId 下一段所属的文章标识
 * @param documentId 最近一次正式保存的文章标识
 */
@Builder
public record DocumentEditProgress(
    int savedSegments,
    boolean readBeforeSave,
    String lastSavedLabel,
    Long lastSavedRevision,
    String nextSegmentLabel,
    String nextDocumentId,
    String documentId) {

  public static DocumentEditProgress from(
      List<ProposalSummary> proposals,
      long goalRevision,
      List<DeliveryItem> deliveries,
      boolean documentContext,
      boolean documentRead) {
    List<ProposalSummary> saved = EditSegments.saved(proposals, goalRevision);
    if (saved.isEmpty()) {
      boolean hasEdit =
          documentContext
              || deliveries.stream().anyMatch(item -> item.kindEnum() == DeliveryKind.DOCUMENT_EDIT)
              || proposals.stream()
                  .anyMatch(
                      p ->
                          p.goalRevision() == goalRevision
                              && ProposalKind.DOCUMENT_EDIT.getCode().equals(p.kind()));
      return hasEdit || documentRead
          ? new DocumentEditProgress(0, documentRead, null, null, null, null, null)
          : null;
    }
    ProposalSummary last = saved.getLast();
    OperationReceipt receipt = last.receipt();
    EditSegment segment = receipt.segment();
    Optional<ProposalSummary> next = EditSegments.nextOpen(saved);
    return new DocumentEditProgress(
        saved.size(),
        false,
        segment == null ? last.summary() : segment.label(),
        receipt.revision(),
        next.map(p -> p.receipt().segment().next()).orElse(null),
        next.map(ProposalSummary::targetId).orElse(null),
        receipt.targetId());
  }
}
