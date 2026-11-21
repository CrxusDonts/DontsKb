package com.donts.backend.capture.interfaces.http.dto;

import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;
import lombok.Getter;
import lombok.Setter;

/**
 * 为收集卡片添加单个用户标签的请求体。
 */
@Getter
@Setter
public class AddTagRequest {
  /**
   * 标签名称（非空白，最多 50 码点）。
   */
  @JsonSetter(nulls = Nulls.FAIL)
  private String name;
}
