package com.donts.backend.capture.infrastructure.preview;

import java.io.IOException;
import java.net.InetAddress;
import java.net.URI;
import java.time.Duration;
import java.util.Arrays;
import java.util.Map;
import java.util.Objects;

/** 已由业务策略验证的单跳传输，传入地址不能被再次DNS查询替换。 */
public interface WebTransport {
  Response get(URI uri, InetAddress address, Duration remaining)
      throws IOException, InterruptedException;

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
    public boolean equals(Object value) {
      // 同类直接比较内部字段，避免record解构调用防御复制访问器而额外克隆整个响应体。
      return value instanceof Response other
          && status == other.status
          && Objects.equals(headers, other.headers)
          && Arrays.equals(bytes, other.bytes);
    }

    @Override
    public int hashCode() {
      return 31 * Objects.hash(status, headers) + Arrays.hashCode(bytes);
    }

    @Override
    public String toString() {
      return "Response[bytes=<redacted>, byteLength=" + bytes.length + "]";
    }

    @Override
    public byte[] bytes() {
      return bytes.clone();
    }
  }
}
