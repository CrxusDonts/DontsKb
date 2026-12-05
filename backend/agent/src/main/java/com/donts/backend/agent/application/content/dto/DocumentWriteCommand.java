package com.donts.backend.agent.application.content.dto;

import com.donts.backend.agent.application.conversation.dto.DocumentDraftRequest;
import lombok.Builder;

/**
 * 无状态新建知识文档请求命令。
 *
 * @param title 文档标题（1–200 码点，不含控制符）
 * @param markdown 内联 Markdown 正文（与 sandboxPath 二选一）
 * @param sandboxPath 可选沙箱工作区 Markdown 文件相对路径
 * @param parentId 可选父页面标识
 * @param draftScope 可选受限文档草稿范围约束
 */
@Builder
public record DocumentWriteCommand(
    String title,
    String markdown,
    String sandboxPath,
    String parentId,
    DocumentDraftRequest draftScope) {}
