package com.donts.backend.agent.application.content.artifact.dto;

/**
 * 实际浏览器导出的不可变PNG。
 *
 * @param name   完整页名
 * @param png    PNG字节
 * @param width  像素宽
 * @param height 像素高
 */
public record RenderedPage(String name, byte[] png, int width, int height) {
  public RenderedPage {
    png = png.clone();
  }

  @Override
  public byte[] png() {
    return png.clone();
  }

  @Override
  public String toString() {
    return "RenderedPage[" + width + "x" + height + "]";
  }
}
