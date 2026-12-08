package com.donts.backend.agent.application.approval.dto;

import com.donts.backend.knowledge.api.edit.MarkdownWarning;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonInclude.Include;
import java.util.List;
import java.util.Map;
import lombok.Builder;

/**
 * 供用户审阅的提案详情与变更预览。
 *
 * @param proposal        提案身份、状态与批准摘要
 * @param beforeTitle     操作前标题或目标说明
 * @param beforeMarkdown  操作前的 Markdown 展示内容
 * @param afterTitle      操作后标题或变更说明
 * @param afterMarkdown   待批准的 Markdown 内容或完整外部参数
 * @param beforeContent   编辑前的权威原生正文，非正文编辑提案为 null
 * @param afterContent    编辑后的候选原生正文，非正文编辑提案为 null
 * @param changedBlockIds 已变更正文块的稳定标识列表
 * @param warnings        预览产生的内容损失或限制说明
 * @param artifacts       与提案绑定的完整作品及预览报告
 * @param userInput       向用户确认的问题及已提交回复（仅user_input）
 * @param mcpAccess       等待用户确认的连接访问请求（仅 mcp_access）
 * @param mcpAction       结构化的外部连接操作详情（仅 mcp_action）
 * @param systemAction    结构化的通用系统操作详情（仅 system_action）
 */
@JsonInclude(Include.ALWAYS)
@Builder(toBuilder = true)
public record ProposalDetail(
    ProposalSummary proposal,
    String beforeTitle,
    String beforeMarkdown,
    String afterTitle,
    String afterMarkdown,
    DocumentContent beforeContent,
    DocumentContent afterContent,
    List<String> changedBlockIds,
    List<MarkdownWarning> warnings,
    List<Map<String, Object>> artifacts,
    UserInputDetail userInput,
    McpAccessDetail mcpAccess,
    McpActionDetail mcpAction,
    SystemActionDetail systemAction) {}
