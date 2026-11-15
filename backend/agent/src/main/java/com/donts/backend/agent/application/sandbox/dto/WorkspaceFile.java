package com.donts.backend.agent.application.sandbox.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * @param relativePath 已校验且无链接的工作区相对文件
 * @param bytes        有界文件字节，防御复制
 */
@JsonInclude(JsonInclude.Include.ALWAYS)
public record WorkspaceFile(String relativePath, byte[] bytes) {
  public WorkspaceFile {
    bytes = bytes.clone();
  }

  @Override
  public byte[] bytes() {
    return bytes.clone();
  }

  @Override
  public String toString() {
    return "WorkspaceFile[path=" + relativePath + ", bytes=REDACTED]";
  }
}
