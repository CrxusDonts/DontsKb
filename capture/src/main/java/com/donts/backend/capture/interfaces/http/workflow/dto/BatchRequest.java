package com.donts.backend.capture.interfaces.http.workflow.dto;

import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;
import java.util.List;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.Setter;

/**
 * 一次全成或全败的有序批处理。
 */
@Getter
@Setter
public class BatchRequest {
  /**
   * 本次批处理的幂等标识。
   */
  private String clientOperationId;

  /**
   * 1..50 张有序且不重复的卡片及修订。
   */
  @JsonSetter(nulls = Nulls.FAIL, contentNulls = Nulls.FAIL)
  private List<SelectionRequest> items;

  /**
   * archive、unarchive、trash、restore 或 link。
   */
  private String action;

  /**
   * 仅 link 提供的一至五十个活动目标。
   */
  @Setter(AccessLevel.NONE)
  private List<String> documentIds;

  /**
   * 是否实际提供 documentIds，不是公开输入属性。
   */
  @Getter(AccessLevel.NONE)
  @Setter(AccessLevel.NONE)
  private boolean documentIdsProvided;

  public void setDocumentIds(List<String> documentIds) {
    this.documentIds = documentIds;
    this.documentIdsProvided = true;
  }

  public boolean documentIdsProvided() {
    return documentIdsProvided;
  }
}
