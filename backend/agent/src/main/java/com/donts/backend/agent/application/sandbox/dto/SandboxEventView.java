package com.donts.backend.agent.application.sandbox.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.Builder;

/**
 * @param kind 固定事件名
 * @param state 可公开运行状态，不含SDK状态
 * @param checkpointId 已保存检查点产品标识，不是S3地址
 * @param code 安全失败码
 * @param output 自动采集或主动发布的工作区产物
 * @param command 沙箱命令执行记录
 */
@Builder(toBuilder = true)
@JsonInclude(JsonInclude.Include.ALWAYS)
public record SandboxEventView(
    SandboxEventKind kind,
    SandboxTaskView state,
    String checkpointId,
    String code,
    WorkspaceOutputView output,
    SandboxCommandView command) {}
