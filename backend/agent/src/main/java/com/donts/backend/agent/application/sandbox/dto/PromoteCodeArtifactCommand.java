package com.donts.backend.agent.application.sandbox.dto;

import java.util.List;
import lombok.Builder;

/**
 * 将任务工作区已持久化文件一键固化为正式代码作品的请求命令。
 *
 * @param operationId 幂等操作 UUID
 * @param title 作品标题
 * @param entrypoint 入口文件相对路径
 * @param runtime 运行时（python 或 node）
 * @param paths 选定的工作区文件相对路径列表
 */
@Builder
public record PromoteCodeArtifactCommand(
    String operationId, String title, String entrypoint, String runtime, List<String> paths) {
  public PromoteCodeArtifactCommand {
    paths = paths == null ? List.of() : List.copyOf(paths);
  }
}
