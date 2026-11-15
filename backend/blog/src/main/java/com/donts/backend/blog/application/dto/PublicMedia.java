package com.donts.backend.blog.application.dto;

import com.donts.backend.blog.domain.model.MediaBinding;
import java.util.Arrays;
import java.util.Objects;

/**
 * 完成当前清单授权与字节完整性校验后的媒体。
 *
 * @param binding 当前公开清单项
 * @param bytes   不可变资源字节
 */
public record PublicMedia(MediaBinding binding, byte[] bytes) {
  public PublicMedia {
    bytes = bytes.clone();
  }

  @Override
  public byte[] bytes() {
    return bytes.clone();
  }

  @Override
  public boolean equals(Object other) {
    if (this == other) {
      return true;
    }
    if (other == null || getClass() != other.getClass()) {
      return false;
    }
    // 类型已严格一致，比较内部字节，不经防御复制访问器分配整份副本。
    PublicMedia media = (PublicMedia) other;
    return Objects.equals(binding, media.binding) && Arrays.equals(bytes, media.bytes);
  }

  @Override
  public int hashCode() {
    return 31 * Objects.hashCode(binding) + Arrays.hashCode(bytes);
  }

  @Override
  public String toString() {
    return "PublicMedia[key=" + (binding == null ? null : binding.key()) + ", bytes=REDACTED]";
  }
}
