package com.donts.backend.agent.application.execution.dto;

import java.time.Instant;
import lombok.Builder;

/**
 * 执行时间线的公开安全投影。
 *
 * @param id 产品执行项 ID
 * @param taskId 所属任务
 * @param callId 框架调用或响应 ID
 * @param kind tool、compaction 或 message
 * @param name 工具名或 assistant
 * @param status 真实执行或返回状态
 * @param preview 有界脱敏输入或说明
 * @param outputPreview 有界脱敏返回摘要
 * @param errorCode 稳定诊断编码，可空
 * @param durationMillis 单次调用耗时，毫秒
 * @param startedAt 开始时刻
 * @param finishedAt 结束时刻，可空
 * @param revision 防止延迟事件覆盖新状态的版本
 * @param retryOf 同 callId 前次派发，可空
 * @param displayLabel 服务端权威工具中文展示名称，非工具项可空
 * @param category 服务端权威工具语义分类编码，非工具项可空
 * @param batchable 是否可与相邻只读调用连续折叠展示，非工具项可空
 * @param workspacePath 沙箱工作区文件类工具关联的规范化相对路径，可空
 * @param exitCode 终端命令类工具的真实退出码，可空
 */
@Builder(toBuilder = true)
public record ExecutionItem(
    String id,
    String taskId,
    String callId,
    String kind,
    String name,
    String status,
    String preview,
    String outputPreview,
    String errorCode,
    long durationMillis,
    Instant startedAt,
    Instant finishedAt,
    int revision,
    String retryOf,
    String displayLabel,
    String category,
    Boolean batchable,
    String workspacePath,
    Integer exitCode) {}
