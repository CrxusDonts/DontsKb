package com.donts.backend.publishing.application.dto;

import com.donts.backend.publishing.domain.model.MediaBinding;

/**
 * 完成当前清单授权与字节完整性校验后的媒体。
 *
 * @param binding 当前公开清单项
 * @param bytes 不可变资源字节
 */
public record PublicMedia(MediaBinding binding, byte[] bytes) {
  public PublicMedia {
    bytes = bytes.clone();
  }

  @Override
  public byte[] bytes() {
    return bytes.clone();
  }
}
