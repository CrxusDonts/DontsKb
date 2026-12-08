package com.donts.backend.agent.application.approval.dto;

import com.donts.backend.agent.domain.task.model.WorkRef;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonInclude.Include;
import java.util.List;
import java.util.Set;
import lombok.Builder;
import org.apache.commons.lang3.StringUtils;

/**
 * 供客户端渲染系统级操作审批卡片的结构化只读详情（用于 {@code system_action} 提案）。
 *
 * @param domain 业务领域标识（capture | document | blog | workspace）
 * @param action 领域内稳定动作名
 * @param title 中文操作标题
 * @param summary 一句话中文变更摘要
 * @param riskLevel 风险等级（low | medium | high）
 * @param requiresExplicitApproval 是否必须经人工显式确认（true 时 Bypass 模式也严禁自动批准）
 * @param targetRef 可选目标工作对象引用
 * @param targetLabel 可选目标资源可读名称
 * @param changes 字段级变更前后预览列表
 */
@JsonInclude(Include.ALWAYS)
@Builder(toBuilder = true)
public record SystemActionDetail(
    String domain,
    String action,
    String title,
    String summary,
    String riskLevel,
    boolean requiresExplicitApproval,
    WorkRef targetRef,
    String targetLabel,
    List<SystemActionChange> changes) {
  /** 领域编码：收集箱。 */
  public static final String DOMAIN_CAPTURE = "capture";

  /** 领域编码：知识文档。 */
  public static final String DOMAIN_DOCUMENT = "document";

  /** 领域编码：博客与分享。 */
  public static final String DOMAIN_BLOG = "blog";

  /** 领域编码：工作区。 */
  public static final String DOMAIN_WORKSPACE = "workspace";

  /** 风险等级：低风险。 */
  public static final String RISK_LOW = "low";

  /** 风险等级：中风险。 */
  public static final String RISK_MEDIUM = "medium";

  /** 风险等级：高风险。 */
  public static final String RISK_HIGH = "high";

  /** 允许的领域编码白名单。 */
  private static final Set<String> VALID_DOMAINS =
      Set.of(DOMAIN_CAPTURE, DOMAIN_DOCUMENT, DOMAIN_BLOG, DOMAIN_WORKSPACE);

  /** 允许的风险等级白名单。 */
  private static final Set<String> VALID_RISKS = Set.of(RISK_LOW, RISK_MEDIUM, RISK_HIGH);

  public SystemActionDetail {
    if (StringUtils.isBlank(domain)
        || !VALID_DOMAINS.contains(domain)
        || StringUtils.isBlank(action)
        || StringUtils.isBlank(title)
        || StringUtils.isBlank(summary)
        || StringUtils.isBlank(riskLevel)
        || !VALID_RISKS.contains(riskLevel)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    action = action.strip();
    title = title.strip();
    summary = summary.strip();
    targetLabel = StringUtils.isBlank(targetLabel) ? null : targetLabel.strip();
    changes = changes == null ? List.of() : List.copyOf(changes);
  }
}
