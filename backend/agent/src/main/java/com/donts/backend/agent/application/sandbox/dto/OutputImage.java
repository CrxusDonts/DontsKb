package com.donts.backend.agent.application.sandbox.dto;

/**
 * 供模型使用的已核验图片字节。
 *
 * @param mime 图片媒体类型
 * @param bytes 私有资产内容
 */
public record OutputImage(String mime, byte[] bytes) {
  public OutputImage {
    bytes = bytes.clone();
  }

  @Override
  public byte[] bytes() {
    return bytes.clone();
  }

  @Override
  public String toString() {
    return "OutputImage[" + mime + ", size=" + bytes.length + "]";
  }
}
