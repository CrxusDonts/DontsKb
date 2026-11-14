package com.donts.backend.asset.domain.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 受管上传请求在落库账本中的结算状态。
 */
@Getter
@RequiredArgsConstructor
public enum ManagedUploadState {
  /**
   * 已预留对象键，等待对象存储核实写入结果。
   */
  PENDING("pending", "待核实写入"),

  /**
   * 已确认写入对象存储且完整性校验通过。
   */
  STORED("stored", "已确认存储"),

  /**
   * 未完成发布且已按保留期过期清理。
   */
  EXPIRED("expired", "已过期清理"),

  /**
   * 对象读回摘要或字节大小与预留元数据冲突。
   */
  CONFLICT("conflict", "内容冲突");

  /**
   * 数据库持久化编码。
   */
  private final String code;

  /**
   * 中文状态说明。
   */
  private final String desc;

  /**
   * 按数据库编码解析受管上传状态。
   *
   * @param code 数据库状态编码
   * @return 对应的受管上传状态枚举
   */
  public static ManagedUploadState fromCode(String code) {
    for (ManagedUploadState value : values()) {
      if (value.code.equals(code)) {
        return value;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
