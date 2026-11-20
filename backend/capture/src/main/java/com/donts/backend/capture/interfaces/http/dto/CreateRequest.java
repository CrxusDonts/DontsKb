package com.donts.backend.capture.interfaces.http.dto;

import com.donts.backend.capture.domain.model.CaptureSource;
import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;
import java.util.List;
import lombok.Getter;
import lombok.Setter;

/**
 * 创建输入；原始材料和来源只在此入口指定，后续编辑不能替换。
 */
@Getter
@Setter
public class CreateRequest {
  /**
   * 必填完整 UUID，同账号同操作号重放原始创建回执。
   */
  private String clientOperationId;

  /**
   * 必填原始文字，最多 20000 码点；有来源或资源时可为空。
   */
  private String rawText;

  /**
   * web、cli 或 extension，省略为 web，显式 null 拒绝。
   */
  @JsonSetter(nulls = Nulls.FAIL)
  private String source = CaptureSource.WEB.getCode();

  /**
   * 可选 HTTP(S) 来源，禁止嵌入账号凭据，不自动抓取。
   */
  private String sourceUrl;

  /**
   * 用户标题，最多 300 码点。
   */
  private String userTitle;

  /**
   * 用户备注，最多 10000 码点。
   */
  private String note;

  /**
   * 最多二十个私有资源标识，省略为空数组，显式 null 或 null 元素拒绝。
   */
  @JsonSetter(nulls = Nulls.FAIL, contentNulls = Nulls.FAIL)
  private List<String> assetIds = List.of();

  /**
   * 最多二十个卡片标签，省略为空数组，显式 null 或 null 元素拒绝。
   */
  @JsonSetter(nulls = Nulls.FAIL, contentNulls = Nulls.FAIL)
  private List<String> tags = List.of();
}
