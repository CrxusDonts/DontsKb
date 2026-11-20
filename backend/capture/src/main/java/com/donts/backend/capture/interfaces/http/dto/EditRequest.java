package com.donts.backend.capture.interfaces.http.dto;

import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;
import java.util.List;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.Setter;

/**
 * 标题、备注与标签的部分更新；标题与备注显式 null 清空，标签显式数组整集合替换，缺省保留原值。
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
   * 卡片标签集合，显式提供时整集合替换，不允许 null 或 null 元素。
   */
  private List<String> tags;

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

  /**
   * 标签是否实际出现在请求中，不是公开输入字段。
   */
  @Getter(AccessLevel.NONE)
  private boolean tagsProvided;

  public void setUserTitle(String userTitle) {
    this.userTitle = userTitle;
    this.userTitleProvided = true;
  }

  public void setNote(String note) {
    this.note = note;
    this.noteProvided = true;
  }

  @JsonSetter(nulls = Nulls.FAIL, contentNulls = Nulls.FAIL)
  public void setTags(List<String> tags) {
    this.tags = tags;
    this.tagsProvided = true;
  }

  public boolean userTitleProvided() {
    return userTitleProvided;
  }

  public boolean noteProvided() {
    return noteProvided;
  }

  public boolean tagsProvided() {
    return tagsProvided;
  }
}
