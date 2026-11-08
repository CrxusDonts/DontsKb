package com.donts.backend.capture.interfaces.http.workflow.dto;

import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.Setter;

/**
 * 冻结预览输入；追踪禁止字段是否出现，防止追加模式静默忽略布局或标题。
 */
@Getter
@Setter
public class PreviewRequest {
  /**
   * 追踪互斥模式字段的实际出现，不是公开输入属性。
   */
  @Getter(AccessLevel.NONE)
  @Setter(AccessLevel.NONE)
  private final Set<String> providedFields = new HashSet<>();

  /**
   * 预览与确认共用的幂等操作标识。
   */
  private String clientOperationId;

  /**
   * create 或 append，省略为 create，显式 null 拒绝。
   */
  @JsonSetter(nulls = Nulls.FAIL)
  private String mode = "create";

  /**
   * 1..50 张有序且不重复的卡片。
   */
  @JsonSetter(nulls = Nulls.FAIL, contentNulls = Nulls.FAIL)
  private List<SelectionRequest> items;

  /**
   * 仅新建提供的非空标题，最多 200 码点。
   */
  @Setter(AccessLevel.NONE)
  private String title;

  /**
   * 仅新建提供的父页面，null 表示根。
   */
  @Setter(AccessLevel.NONE)
  private String parentId;

  /**
   * 仅新建提供的同级位置，null 表示末尾。
   */
  @Setter(AccessLevel.NONE)
  private Integer position;

  /**
   * 仅追加模式提供的活动原生页面标识。
   */
  @Setter(AccessLevel.NONE)
  private String targetDocumentId;

  /**
   * 仅追加模式提供的目标修订，必须匹配当前值。
   */
  @Setter(AccessLevel.NONE)
  private Long targetBaseRevision;

  public void setTitle(String title) {
    this.title = title;
    providedFields.add("title");
  }

  public void setParentId(String parentId) {
    this.parentId = parentId;
    providedFields.add("parentId");
  }

  public void setPosition(Integer position) {
    this.position = position;
    providedFields.add("position");
  }

  public void setTargetDocumentId(String targetDocumentId) {
    this.targetDocumentId = targetDocumentId;
    providedFields.add("targetDocumentId");
  }

  public void setTargetBaseRevision(Long targetBaseRevision) {
    this.targetBaseRevision = targetBaseRevision;
    providedFields.add("targetBaseRevision");
  }

  public boolean provided(String name) {
    return providedFields.contains(name);
  }
}
