package com.donts.backend.capture.application.snapshot.port;

import java.net.URI;
import java.util.Arrays;
import java.util.Objects;

/**
 * 具备 SSRF 防护（DNS 钉住、私有网段拒绝、每跳重校验、全链路超时）的公共网页与封面图抓取端口。
 */
public interface WebPageFetcher {
  /**
   * 抓取目标网页的原始 HTML 字节（上限 2 MiB）。
   *
   * @param source 目标公开 HTTP(S) URL
   * @return 抓取结果
   */
  FetchedPage fetch(String source);

  /**
   * 按所属账号策略（可选经出站代理）抓取目标网页的原始 HTML 字节（上限 2 MiB）。
   *
   * @param ownerId 可信账号标识（可为空，空时直连）
   * @param source  目标公开 HTTP(S) URL
   * @return 抓取结果
   */
  default FetchedPage fetch(String ownerId, String source) {
    return fetch(source);
  }

  /**
   * 安全下载目标网页封面图原始字节（上限 3 MiB）。
   *
   * @param source 封面图公开 HTTP(S) URL
   * @return 图片抓取结果
   */
  FetchedImage fetchImage(String source);

  /**
   * 按所属账号策略（可选经出站代理）安全下载目标网页封面图原始字节（上限 3 MiB）。
   *
   * @param ownerId 可信账号标识（可为空，空时直连）
   * @param source  封面图公开 HTTP(S) URL
   * @return 图片抓取结果
   */
  default FetchedImage fetchImage(String ownerId, String source) {
    return fetchImage(source);
  }

  /**
   * 有界 HTML 抓取结果；防御性复制字节，{@code toString} 脱敏。
   *
   * @param url         最终跳转后的规范地址
   * @param contentType 响应 Content-Type 头
   * @param bytes       有界原始 HTML 字节
   */
  record FetchedPage(URI url, String contentType, byte[] bytes) {
    public FetchedPage {
      bytes = bytes.clone();
    }

    @Override
    public byte[] bytes() {
      return bytes.clone();
    }

    @Override
    public boolean equals(Object value) {
      if (this == value) {
        return true;
      }
      if (value == null || getClass() != value.getClass()) {
        return false;
      }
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
      return "FetchedPage[url=" + url + ", byteLength=" + bytes.length + "]";
    }
  }

  /**
   * 有界封面图片抓取结果；防御性复制字节，{@code toString} 脱敏。
   *
   * @param url         最终跳转后的规范地址
   * @param contentType 响应 Content-Type 头
   * @param bytes       有界图片原始字节
   */
  record FetchedImage(URI url, String contentType, byte[] bytes) {
    public FetchedImage {
      bytes = bytes.clone();
    }

    @Override
    public byte[] bytes() {
      return bytes.clone();
    }

    @Override
    public boolean equals(Object value) {
      if (this == value) {
        return true;
      }
      if (value == null || getClass() != value.getClass()) {
        return false;
      }
      FetchedImage other = (FetchedImage) value;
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
      return "FetchedImage[url=" + url + ", byteLength=" + bytes.length + "]";
    }
  }
}
