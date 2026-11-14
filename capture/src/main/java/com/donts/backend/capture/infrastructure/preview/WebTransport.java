package com.donts.backend.capture.infrastructure.preview;

import java.io.IOException;
import java.net.InetAddress;
import java.net.URI;
import java.time.Duration;
import java.util.Arrays;
import java.util.Map;
import java.util.Objects;

/**
 * 已由业务策略验证的单跳传输，传入地址不能被再次DNS查询替换。
 */
public interface WebTransport {
  /**
   * 归一化小写响应头：Content-Type。
   */
  String HEADER_CONTENT_TYPE = "content-type";

  /**
   * 归一化小写响应头：Content-Length。
   */
  String HEADER_CONTENT_LENGTH = "content-length";

  /**
   * 归一化小写响应头：Content-Encoding。
   */
  String HEADER_CONTENT_ENCODING = "content-encoding";

  /**
   * 归一化小写响应头：Location。
   */
  String HEADER_LOCATION = "location";

  /**
   * 禁止解压旁路的直传编码标识。
   */
  String IDENTITY_ENCODING = "identity";

  Response get(URI uri, InetAddress address, Duration remaining)
      throws IOException, InterruptedException;

  /**
   * @param status  真实HTTP状态
   * @param headers 小写响应头，不携带请求鉴权
   * @param bytes   已有界读取的原始HTML
   */
  record Response(int status, Map<String, String> headers, byte[] bytes) {
    public Response {
      headers = Map.copyOf(headers);
      bytes = bytes.clone();
    }

    @Override
    public boolean equals(Object value) {
      if (this == value) {
        return true;
      }
      if (value == null || getClass() != value.getClass()) {
        return false;
      }
      // 类型已严格一致，比较内部字节，不经防御复制访问器分配整份副本。
      Response other = (Response) value;
      return status == other.status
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
