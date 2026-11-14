package com.donts.backend.agent.application.content.artifact.dto;

/**
 * 上传异常仅保留业务恢复标记，底层凭据/响应/源码不进入工具错误。
 */
public final class ArtifactUploadPending extends RuntimeException {
  public ArtifactUploadPending() {
    super("artifact upload requires verification");
  }
}
