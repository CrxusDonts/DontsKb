package com.donts.backend.capture.interfaces.http.workflow.dto;

import com.donts.backend.capture.domain.workflow.model.CapturePreviewMode;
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
   * 仅新建模式允许的标题字段名。
   */
  private static final String FIELD_TITLE = "title";

  /**
   * 仅新建模式允许的父页面字段名。
   */
  private static final String FIELD_PARENT_ID = "parentId";

  /**
   * 仅新建模式允许的同级排序字段名。
   */
  private static final String FIELD_POSITION = "position";

  /**
   * 仅追加模式允许的目标文档字段名。
   */
  private static final String FIELD_TARGET_DOCUMENT_ID = "targetDocumentId";

  /**
   * 仅追加模式允许的目标文档基准修订字段名。
   */
  private static final String FIELD_TARGET_BASE_REVISION = "targetBaseRevision";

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
  private String mode = CapturePreviewMode.CREATE.getCode();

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
    providedFields.add(FIELD_TITLE);
  }

  public void setParentId(String parentId) {
    this.parentId = parentId;
    providedFields.add(FIELD_PARENT_ID);
  }

  public void setPosition(Integer position) {
    this.position = position;
    providedFields.add(FIELD_POSITION);
  }

  public void setTargetDocumentId(String targetDocumentId) {
    this.targetDocumentId = targetDocumentId;
    providedFields.add(FIELD_TARGET_DOCUMENT_ID);
  }

  public void setTargetBaseRevision(Long targetBaseRevision) {
    this.targetBaseRevision = targetBaseRevision;
    providedFields.add(FIELD_TARGET_BASE_REVISION);
  }

  public boolean hasCreateOnlyFields() {
    return providedFields.contains(FIELD_TITLE)
        || providedFields.contains(FIELD_PARENT_ID)
        || providedFields.contains(FIELD_POSITION);
  }

  public boolean hasAppendOnlyFields() {
    return providedFields.contains(FIELD_TARGET_DOCUMENT_ID)
        || providedFields.contains(FIELD_TARGET_BASE_REVISION);
  }

  public boolean provided(String name) {
    return providedFields.contains(name);
  }
}
