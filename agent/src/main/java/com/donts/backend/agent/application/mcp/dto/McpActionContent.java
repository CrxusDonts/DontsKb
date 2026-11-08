package com.donts.backend.agent.application.mcp.dto;

import java.util.Map;
import lombok.Builder;

/**
 * 不含凭据与服务端操作键的完整冻结外部操作契约。
 *
 * @param connectionId   所属 MCP 连接标识
 * @param connectionName 冻结时的 MCP 连接名称
 * @param profile        服务端配置的连接档案编码
 * @param tool           待批准的外部工具名称
 * @param risk           服务端识别的操作风险编码
 * @param receiptTool    用于独立核实结果的只读回执工具名称
 * @param catalogHash    已探测工具目录的固定摘要
 * @param contractHash   外部操作与回执契约的固定摘要
 * @param resourceId     外部资源的明确标识
 * @param baseRevision   目标资源的基准修订号，用于并发检查
 * @param arguments      待审批的完整外部调用参数，不包含凭据或服务端操作键
 * @param inputHash      规范化调用参数的 SHA-256 摘要
 */
@Builder
public record McpActionContent(
    String connectionId,
    String connectionName,
    String profile,
    String tool,
    String risk,
    String receiptTool,
    String catalogHash,
    String contractHash,
    String resourceId,
    long baseRevision,
    Map<String, Object> arguments,
    String inputHash) {}
