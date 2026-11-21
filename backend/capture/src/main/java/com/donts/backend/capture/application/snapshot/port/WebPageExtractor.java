package com.donts.backend.capture.application.snapshot.port;

import com.donts.backend.capture.domain.snapshot.model.ExtractedWebPage;
import java.net.URI;

/**
 * 纯本地字节 HTML 解析与主文可读 Markdown 提取出站端口。
 */
public interface WebPageExtractor {
  /**
   * 从已下载 HTML 字节提取网页元信息、主文 Markdown 与可选封面图地址。
   *
   * @param bytes       有界原始 HTML 字节
   * @param contentType HTTP 响应 Content-Type
   * @param source      最终跳转后的网页地址（用于解析相对路径）
   * @return 结构化提取结果
   */
  ExtractedWebPage extract(byte[] bytes, String contentType, URI source);
}
