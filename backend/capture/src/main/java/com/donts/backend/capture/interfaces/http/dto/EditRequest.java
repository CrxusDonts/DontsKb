package com.donts.backend.capture.interfaces.http.dto;

import lombok.AccessLevel;
import lombok.Getter;
import lombok.Setter;

/**
 * 标题与备注的部分更新，显式 null 清空，缺省保留原值。
 */
@Getter
public class EditRequest {
  /**
   * 必填整数，至少为一，缺省的零值在业务边界拒绝。
   */
  @Setter private long baseRevision;

  /**
   * 用户标题，可显式 null 清空。
   */
  private String userTitle;

  /**
   * 用户备注，可显式 null 清空。
   */
  private String note;

  /**
   * 标题是否实际出现在请求中，不是公开输入字段。
   */
  @Getter(AccessLevel.NONE)
  private boolean userTitleProvided;

  /**
   * 备注是否实际出现在请求中，不是公开输入字段。
   */
  @Getter(AccessLevel.NONE)
  private boolean noteProvided;

  public void setUserTitle(String userTitle) {
    this.userTitle = userTitle;
    this.userTitleProvided = true;
  }

  public void setNote(String note) {
    this.note = note;
    this.noteProvided = true;
  }

  public boolean userTitleProvided() {
    return userTitleProvided;
  }

  public boolean noteProvided() {
    return noteProvided;
  }
}
