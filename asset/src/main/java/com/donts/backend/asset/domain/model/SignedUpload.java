package com.donts.backend.asset.domain.model;

import java.net.URI;
import java.util.Map;

/**
 * 仅供客户端原始 PUT 使用的短时能力，禁止写入日志。
 *
 * @param url 临时上传地址，不携带业务会话凭据
 * @param headers 浏览器必须显式发送的签名头，不含 Host 或 Content-Length
 */
public record SignedUpload(URI url, Map<String, String> headers) {
  public SignedUpload {
    headers = Map.copyOf(headers);
  }

  @Override
  public String toString() {
    return "SignedUpload[redacted]";
  }
}
