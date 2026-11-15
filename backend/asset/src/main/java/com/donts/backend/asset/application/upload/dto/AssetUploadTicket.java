package com.donts.backend.asset.application.upload.dto;

import com.donts.backend.asset.api.AssetApi;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.net.URI;
import java.time.Instant;
import java.util.Map;
import lombok.Builder;

/**
 * 供当前账号使用的临时上传凭据，不得记录签名地址或请求头。
 *
 * @param asset 固定附件的公开元数据，完成前不可据此读取附件
 * @param status 稳定状态编码 pending 或 completed
 * @param method 待上传为 PUT，完成后为空
 * @param url 临时上传地址，完成后为空
 * @param headers 对象存储签名所需的请求头，完成后为空映射
 * @param expiresAt 最初确定的失效时刻
 */
@Builder
public record AssetUploadTicket(
    AssetApi.AssetView asset,
    String status,
    @JsonInclude(JsonInclude.Include.ALWAYS) String method,
    @JsonInclude(JsonInclude.Include.ALWAYS) URI url,
    Map<String, String> headers,
    Instant expiresAt) {
  public AssetUploadTicket {
    headers = Map.copyOf(headers);
  }

  @Override
  public String toString() {
    return "AssetUploadTicket[assetId="
        + asset.id()
        + ", status="
        + status
        + ", capability=REDACTED]";
  }

  public static class AssetUploadTicketBuilder {
    @Override
    public String toString() {
      return "AssetUploadTicketBuilder[capability=REDACTED]";
    }
  }
}
