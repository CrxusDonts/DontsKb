package com.donts.backend.asset.domain.model;

import lombok.Getter;
import lombok.RequiredArgsConstructor;

@Getter
@RequiredArgsConstructor
public enum AssetState {
  /**
   * 原始对象已写入，元数据可用于受权下载。
   */
  STORED("stored", "已存储");

  /**
   * 持久化状态编码，不使用枚举序号或名称。
   */
  private final String code;

  /**
   * 状态的中文业务说明。
   */
  private final String desc;

  public static AssetState fromCode(String code) {
    for (AssetState state : values()) {
      if (state.code.equals(code)) {
        return state;
      }
    }
    throw new IllegalStateException("附件存储状态不合法");
  }
}
