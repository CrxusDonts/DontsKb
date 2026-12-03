package com.donts.backend.agent.infrastructure.persistence.approval;

import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.common.json.JsonUtils;
import java.time.Instant;
import lombok.Getter;
import lombok.Setter;

@Getter
@Setter
public class ProposalRow {
  /**
   * 持久化记录标识。
   */
  private String id;

  /**
   * 所属权威任务标识。
   */
  private String taskId;

  /**
   * 可信账号标识，用于读取与写入的归属校验。
   */
  private String ownerId;

  /**
   * 创建提案的执行标识。
   */
  private String runId;

  /**
   * 模型工具调用标识，与任务及目标修订共同保证提案幂等。
   */
  private String callId;

  /**
   * 任务或提案类型的持久化编码。
   */
  private String kind;

  /**
   * 提案作用的业务目标标识。
   */
  private String targetId;

  /**
   * 供用户确认的提案摘要。
   */
  private String summary;

  /**
   * 不可变提案正文的 SHA-256 摘要，用于确认内容一致性。
   */
  private String digest;

  /**
   * 持久化状态编码，沿用任务或提案对应的状态机。
   */
  private String status;

  /**
   * 提案正文 JSON；转存附件后可以为空。
   */
  private String body;

  /**
   * 转存正文的私有附件标识；正文内联时为空。
   */
  private String assetId;

  /**
   * 已执行业务操作的回执 JSON；尚无回执时为空。
   */
  private String receipt;

  /**
   * user_input 提案的用户提交答复 JSON；其他类型或未回复时为空。
   */
  private String response;

  /**
   * 提案基于的目标资源修订。
   */
  private long baseRevision;

  /**
   * 当前目标修订，旧执行结果不得写入新目标。
   */
  private long goalRevision;

  /**
   * 提案允许确认的截止时刻。
   */
  private Instant expiresAt;

  /**
   * 可选绑定的交付项标识，用于回执与逐项交付关联核验。
   */
  private String deliveryId;

  /** 是否在 Bypass 模式下自动批准应用。 */
  private boolean autoApproved;

  /** 最近一次状态更新时间。 */
  private Instant updatedAt;

  /**
   * 转换为公开提案摘要视图。
   *
   * @return 提案摘要
   */
  public ProposalSummary view() {
    return ProposalSummary.builder()
        .id(id)
        .taskId(taskId)
        .kind(kind)
        .targetId(targetId)
        .baseRevision(baseRevision)
        .goalRevision(goalRevision)
        .summary(summary)
        .digest(digest)
        .status(status)
        .expiresAt(expiresAt)
        .receipt(receipt == null ? null : JsonUtils.fromJson(receipt, OperationReceipt.class))
        .deliveryId(deliveryId)
        .autoApproved(autoApproved)
        .updatedAt(updatedAt)
        .build();
  }
}
