package com.donts.backend.agent.application.approval.dto;

import com.donts.backend.agent.domain.mcp.model.McpToolResult;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;
import lombok.Builder;

/**
 * 已执行业务变更的权威回执。
 *
 * @param action          已授权或已执行动作的稳定编码
 * @param targetId        操作目标标识，取值由具体操作类型决定
 * @param operationId     权威业务操作标识；收集与外部动作采用提案标识，编辑与新建页面沿用正文操作标识
 * @param revision        操作完成后的权威资源修订号
 * @param resultHash      权威操作结果的 SHA-256 摘要
 * @param changedBlockIds 已变更正文块的稳定标识列表
 * @param externalResult 通用 MCP 操作的标准返回投影，可为空
 * @param segment 本段编辑及剩余工作；单次编辑为空
 */
@Builder
public record OperationReceipt(
    String action,
    String targetId,
    String operationId,
    long revision,
    String resultHash,
    List<String> changedBlockIds,
    @JsonInclude(JsonInclude.Include.NON_NULL) McpToolResult externalResult,
    @JsonInclude(JsonInclude.Include.NON_NULL) EditSegment segment) {
  public OperationReceipt {
    changedBlockIds = List.copyOf(changedBlockIds);
  }
}
