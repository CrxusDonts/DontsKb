package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.Locale;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 会话内可引用工作对象的稳定类型枚举。
 */
@Getter
@RequiredArgsConstructor
public enum WorkRefType {
  /**
   * 冻结在某次任务中的研究或文档材料。
   */
  MATERIAL("material", "冻结材料", "m"),

  /**
   * 知识库正式文档页面。
   */
  DOCUMENT("document", "知识文档", "d"),

  /**
   * 收集模块卡片条目。
   */
  CAPTURE("capture", "收集卡片", "c"),

  /**
   * 工作区发布或采集的文件产物。
   */
  OUTPUT("output", "工作区产物", "o"),

  /**
   * 审批或用户澄清提案。
   */
  PROPOSAL("proposal", "审批提案", "p"),

  /**
   * 会话中的历史或当前任务。
   */
  TASK("task", "会话任务", "t");

  /** 会话级短句柄格式（单字母类型前缀 + 正整数序号，不区分大小写）。 */
  private static final Pattern SHORT_HANDLE_PATTERN = Pattern.compile("(?i)([a-z])[0-9]+");

  /**
   * 数据库、JSON 与公开契约沿用的稳定小写类型编码。
   */
  private final String code;

  /**
   * 引用类型的中文说明。
   */
  private final String desc;

  /**
   * 模型可见短句柄的稳定字母前缀。
   */
  private final String handlePrefix;

  /**
   * 判断该工作对象类型是否允许作为 {@code dontskb-material:<handle>} 知识来源引用。
   *
   * @return 材料、知识文档、收集卡片返回 {@code true}；产物、提案、任务返回 {@code false}
   */
  public boolean isCitableAsMaterial() {
    return switch (this) {
      case MATERIAL, DOCUMENT, CAPTURE -> true;
      case OUTPUT, PROPOSAL, TASK -> false;
    };
  }

  /**
   * 判断该工作对象类型是否允许作为 {@code dontskb-ref:<handle>} 行内对象链接。
   *
   * @return 工作区产物、知识文档、收集卡片返回 {@code true}；材料、提案、任务返回 {@code false}
   */
  public boolean isLinkableAsInlineRef() {
    return switch (this) {
      case OUTPUT, DOCUMENT, CAPTURE -> true;
      case MATERIAL, PROPOSAL, TASK -> false;
    };
  }

  /**
   * 按稳定编码解析引用类型；未知编码按非法输入拒绝。
   *
   * @param code 引用类型编码
   * @return 对应的引用类型枚举
   */
  public static WorkRefType fromCode(String code) {
    for (WorkRefType type : values()) {
      if (type.code.equals(code)) {
        return type;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }

  /**
   * 按会话短句柄前缀（不区分大小写，如 {@code m1}/{@code D3}/{@code o2}）解析工作对象类型。
   *
   * @param handle 候选短句柄字符串
   * @return 匹配的工作对象类型，不合法或未注册前缀返回空
   */
  public static Optional<WorkRefType> fromHandle(String handle) {
    if (handle == null) {
      return Optional.empty();
    }
    Matcher matcher = SHORT_HANDLE_PATTERN.matcher(handle.strip());
    if (!matcher.matches()) {
      return Optional.empty();
    }
    String prefix = matcher.group(1).toLowerCase(Locale.ROOT);
    for (WorkRefType type : values()) {
      if (type.handlePrefix.equals(prefix)) {
        return Optional.of(type);
      }
    }
    return Optional.empty();
  }
}
