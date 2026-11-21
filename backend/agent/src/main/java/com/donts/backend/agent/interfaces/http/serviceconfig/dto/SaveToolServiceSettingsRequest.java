package com.donts.backend.agent.interfaces.http.serviceconfig.dto;

import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;
import lombok.Getter;
import lombok.Setter;

/** 保存工具服务配置的 HTTP 请求体；可选字段省略时按默认值处理，非空字段显式传入 null 拒绝。 */
@Getter
@Setter
public class SaveToolServiceSettingsRequest {
  /** 幂等操作标识（必填非 null）。 */
  @JsonSetter(nulls = Nulls.FAIL)
  private String operationId;

  /** 期望配置修订号（必填非 null）。 */
  @JsonSetter(nulls = Nulls.FAIL)
  private Long baseRevision;

  /** 是否启用（必填非 null）。 */
  @JsonSetter(nulls = Nulls.FAIL)
  private Boolean enabled;

  /** 新密钥或代理鉴权令牌；省略或 null 保留现值。 */
  private String apiKey;

  /** E2B 模板标识；省略或 null 清空。 */
  private String templateId;

  /** 是否明确清除已存密钥或令牌（必填非 null）。 */
  @JsonSetter(nulls = Nulls.FAIL)
  private Boolean clearCredential;

  /** E2B 沙箱是否允许访问公网；省略按 false 处理，显式 null 拒绝。 */
  @JsonSetter(nulls = Nulls.FAIL)
  private Boolean allowInternet;

  /** 仅 outbound_proxy 有效；代理服务根地址（省略或 null 清空）。 */
  private String endpointUrl;
}
