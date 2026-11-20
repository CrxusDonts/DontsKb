package com.donts.backend.agent.application.sandbox.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;
import lombok.Builder;

/**
 * 单任务右侧工作台完整只读快照。
 *
 * @param taskId 任务标识
 * @param goalRevision 当前目标修订
 * @param sandbox 沙箱状态快照
 * @param inputAssets 挂载的本地上传资产列表
 * @param outputs 自动同步或主动发布的产物列表
 * @param files 工作区文件树摘要
 * @param commands 沙箱命令执行记录
 */
@Builder
@JsonInclude(JsonInclude.Include.ALWAYS)
public record TaskWorkspaceView(
    String taskId,
    long goalRevision,
    SandboxTaskView sandbox,
    List<WorkspaceInputAssetView> inputAssets,
    List<WorkspaceOutputView> outputs,
    List<WorkspaceFileEntryView> files,
    List<SandboxCommandView> commands) {
  public TaskWorkspaceView {
    inputAssets = inputAssets == null ? List.of() : List.copyOf(inputAssets);
    outputs = outputs == null ? List.of() : List.copyOf(outputs);
    files = files == null ? List.of() : List.copyOf(files);
    commands = commands == null ? List.of() : List.copyOf(commands);
  }
}
