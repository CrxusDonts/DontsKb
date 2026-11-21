package com.donts.backend.capture.application.port;

import com.donts.backend.capture.domain.snapshot.model.ImageMetadata;
import java.util.Optional;

/**
 * 校验图片魔数并解码真实像素宽高的出站端口。
 */
public interface CaptureAssetInspector {
  /**
   * 检查给定字节是否为受支持的光栅图片，并解析其 MIME 类型与像素尺寸。
   *
   * @param bytes 原始文件字节
   * @return 校验通过时返回真实图片元信息，否则返回空
   */
  Optional<ImageMetadata> inspect(byte[] bytes);
}
