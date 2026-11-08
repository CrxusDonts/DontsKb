package com.donts.backend.capture.application.preview.port;

import java.net.URI;
import java.util.Arrays;
import java.util.Objects;

public interface WebPageFetcher {
  FetchedPage fetch(String sourceUrl);

  /**
   * @param url         最后实际响应的安全目标
   * @param contentType 真实HTML类型及charset
   * @param bytes       已完整有界读取的原始字节
   */
  record FetchedPage(URI url, String contentType, byte[] bytes) {
    public FetchedPage {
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
      FetchedPage other = (FetchedPage) value;
      return Objects.equals(url, other.url)
          && Objects.equals(contentType, other.contentType)
          && Arrays.equals(bytes, other.bytes);
    }

    @Override
    public int hashCode() {
      return 31 * Objects.hash(url, contentType) + Arrays.hashCode(bytes);
    }

    @Override
    public String toString() {
      return "FetchedPage[bytes=<redacted>, byteLength=" + bytes.length + "]";
    }

    @Override
    public byte[] bytes() {
      return bytes.clone();
    }
  }
}
