package com.donts.backend.capture.infrastructure.preview;

import java.net.InetAddress;
import java.net.URI;
import java.time.Duration;
import java.util.Map;

/** 已由业务策略验证的单跳传输，传入地址不能被再次DNS查询替换。 */
public interface WebTransport {
  Response get(URI uri, InetAddress address, Duration remaining) throws Exception;

  /**
   * @param status 真实HTTP状态
   * @param headers 小写响应头，不携带请求鉴权
   * @param bytes 已有界读取的原始HTML
   */
  record Response(int status, Map<String, String> headers, byte[] bytes) {
    public Response {
      headers = Map.copyOf(headers);
      bytes = bytes.clone();
    }

    @Override
    public byte[] bytes() {
      return bytes.clone();
    }
  }
}
