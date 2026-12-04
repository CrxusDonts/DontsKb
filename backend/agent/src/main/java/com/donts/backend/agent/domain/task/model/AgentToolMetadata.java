package com.donts.backend.agent.domain.task.model;

/**
 * 单个 Agent 工具的服务端权威展示与分组元数据。
 *
 * @param name 稳定工具协议名称
 * @param displayLabel 供前端执行时间线与进度条直接展示的简明中文标签
 * @param category 工具语义分类枚举
 * @param batchable 是否允许在执行时间线中与相邻同类只读完成项自动折叠批处理
 */
public record AgentToolMetadata(
    String name, String displayLabel, ToolCategory category, boolean batchable) {}
