package com.donts.backend.agent.application.content.artifact.dto;

import lombok.Builder;

/**
 * 准备完整作品，不含业务写入指令。
 *
 * @param kind              固定作品格式
 * @param source            完整UTF-8源码
 * @param externalResources HTML外部资源显式声明
 * @param artifactId        修正原作品身份
 * @param expectedVersion   修正CAS版本
 * @param title             显示标题
 * @param imageBytes        沙箱读取的原始图片字节（仅 kind=IMAGE 使用）
 * @param fileName          图片展示文件名（仅 kind=IMAGE 使用）
 * @param sourceOrigin     局部编辑的冻结原块
 * @param alt               图片替代文本（仅 kind=IMAGE 使用）
 */
@Builder(toBuilder = true)
public record ArtifactCommand(
    ArtifactKind kind,
    String source,
    boolean externalResources,
    String artifactId,
    Integer expectedVersion,
    String title,
    byte[] imageBytes,
    String fileName,
    String alt,
    ArtifactOrigin sourceOrigin) {
  public ArtifactCommand(
      ArtifactKind kind,
      String source,
      boolean externalResources,
      String artifactId,
      Integer expectedVersion,
      String title) {
    this(
        kind,
        source,
        externalResources,
        artifactId,
        expectedVersion,
        title,
        null,
        null,
        null,
        null);
  }

  @Override
  public String toString() {
    return "ArtifactCommand[kind=" + kind + ",source=REDACTED]";
  }

  /**
   * 不记录私有源码的命名构造器。
   */
  public static class ArtifactCommandBuilder {
    @Override
    public String toString() {
      return "ArtifactCommandBuilder[source=REDACTED]";
    }
  }
}
