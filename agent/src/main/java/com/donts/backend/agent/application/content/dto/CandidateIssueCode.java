package com.donts.backend.agent.application.content.dto;

import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 文档候选准备、检查与批准请求阶段的结构化诊断编码。
 */
@Getter
@RequiredArgsConstructor
public enum CandidateIssueCode {
  /**
   * 正文中的图表或HTML作品缺少当前任务READY作品的真实证明。
   */
  ARTIFACT_PROOF_REQUIRED("ARTIFACT_PROOF_REQUIRED", "新作品必须引用当前任务READY版本"),

  /**
   * 已提交或停止的候选版本冲突，不可原地修改。
   */
  CANDIDATE_CONFLICT("CANDIDATE_CONFLICT", "候选状态或版本冲突，不可原地修改"),

  /**
   * 当前目标的候选自动修正预算已耗尽。
   */
  REPAIR_BUDGET_EXHAUSTED("REPAIR_BUDGET_EXHAUSTED", "当前目标的候选自动修正预算已耗尽"),

  /**
   * 基于的文章修订已过期，需要重新读取后再准备。
   */
  REVISION_CONFLICT("REVISION_CONFLICT", "文档修订冲突，需要重新读取最新修订"),

  /**
   * 候选标题为空、超长或包含控制字符。
   */
  TITLE_INVALID("TITLE_INVALID", "标题不符合长度或字符限制"),

  /**
   * 工具参数缺失或类型、取值范围不合法。
   */
  INVALID_ARGUMENT("INVALID_ARGUMENT", "工具参数不合法"),

  /**
   * 原生编辑操作不符合已读块、匹配规则或结构约束。
   */
  CONTENT_INVALID("CONTENT_INVALID", "编辑操作不符合正文结构或约束"),

  /**
   * 当前目标下不存在指定候选。
   */
  CANDIDATE_NOT_FOUND("CANDIDATE_NOT_FOUND", "当前目标下未找到指定候选"),

  /**
   * 仅可请求批准当前READY版本且摘要一致的候选。
   */
  CANDIDATE_NOT_READY("CANDIDATE_NOT_READY", "候选未处于可批准的就绪版本或摘要不一致"),

  /**
   * 候选引用的作品在提交前发生了版本或内容变化。
   */
  ARTIFACT_VERSION_CHANGED("ARTIFACT_VERSION_CHANGED", "候选引用的作品版本已变化"),

  /**
   * 分页游标格式无效或不属于当前文档、子树和修订。
   */
  INVALID_CURSOR("INVALID_CURSOR", "分页游标无效或范围不匹配"),

  /**
   * 请求了不受支持的文档能力族名称。
   */
  UNSUPPORTED_CONTENT_FAMILY("UNSUPPORTED_CONTENT_FAMILY", "不支持的文档能力族"),

  /**
   * 请求了不受支持的文档或候选检查视图模式。
   */
  UNSUPPORTED_VIEW("UNSUPPORTED_VIEW", "不支持的检查视图模式"),

  /**
   * 工具参数包含schema之外的未知字段。
   */
  UNKNOWN_FIELD("UNKNOWN_FIELD", "工具参数包含未知字段"),

  /**
   * 单次工具输入序列化体积超出64KiB限制。
   */
  PAYLOAD_TOO_LARGE("PAYLOAD_TOO_LARGE", "工具输入体积超出上限");

  /**
   * 稳定诊断协议编码。
   */
  private final String code;

  /**
   * 诊断编码的中文说明。
   */
  private final String desc;
}
