package com.donts.backend.agent.infrastructure.sandbox.shared;

import lombok.Builder;

/**
 * 服务端预置程序与文件协议，不接受模型提供的命令模板。
 *
 * @param id                    稳定程序身份
 * @param command               固定远端命令
 * @param inputFile             固定输入文件
 * @param outputFile            固定结果文件
 * @param maximumBytes          单文件上限
 * @param commandTimeoutSeconds 命令期限
 */
@Builder
public record SandboxExecutionTemplate(
    String id,
    String command,
    String inputFile,
    String outputFile,
    int maximumBytes,
    int commandTimeoutSeconds) {
  public SandboxExecutionTemplate {
    if (id == null
        || !id.matches("[a-z][a-z0-9-]{0,62}")
        || command == null
        || command.isBlank()
        || inputFile == null
        || !inputFile.matches("/tmp/[a-zA-Z0-9._-]+")
        || outputFile == null
        || !outputFile.matches("/tmp/[a-zA-Z0-9._-]+")
        || inputFile.equals(outputFile)
        || maximumBytes < 1
        || maximumBytes > 32 * 1024 * 1024
        || commandTimeoutSeconds < 1
        || commandTimeoutSeconds > 60) {
      throw new IllegalArgumentException("Invalid sandbox execution template");
    }
  }
}
