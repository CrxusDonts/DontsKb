package com.donts.backend.capture.application.preview.port;

import java.net.URI;

public interface WebPageFetcher {
  FetchedPage fetch(String sourceUrl);

  /**
   * @param url 最后实际响应的安全目标
   * @param contentType 真实HTML类型及charset
   * @param bytes 已完整有界读取的原始字节
   */
  record FetchedPage(URI url, String contentType, byte[] bytes) {
    public FetchedPage {
      bytes = bytes.clone();
    }

    @Override
    public byte[] bytes() {
      return bytes.clone();
    }
  }
}
