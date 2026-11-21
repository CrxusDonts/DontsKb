package com.donts.backend.capture.interfaces.http.dto;

import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;
import lombok.Getter;
import lombok.Setter;

/**
 * 新增或修改卡片轻追记的请求体。
 */
@Getter
@Setter
public class CaptureEntryRequest {
  /**
   * 轻追记正文文本（1..10000 码点）。
   */
  @JsonSetter(nulls = Nulls.FAIL)
  private String body;
}
