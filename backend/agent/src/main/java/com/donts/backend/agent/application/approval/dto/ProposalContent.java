package com.donts.backend.agent.application.approval.dto;

import com.fasterxml.jackson.annotation.JsonSubTypes;
import com.fasterxml.jackson.annotation.JsonTypeInfo;

/**
 * 强类型审批与交互提案内容族；取代旧版无类型 Object content 与 instanceof 强转，在存储边界一次性完成解码与校验。
 */
@JsonTypeInfo(use = JsonTypeInfo.Id.NAME, property = "proposalType")
@JsonSubTypes({
  @JsonSubTypes.Type(value = DocumentCreateContent.class, name = "document_create"),
  @JsonSubTypes.Type(value = DocumentEditContent.class, name = "document_edit"),
  @JsonSubTypes.Type(value = CaptureNoteContent.class, name = "capture_note"),
  @JsonSubTypes.Type(value = McpActionProposalContent.class, name = "mcp_action"),
  @JsonSubTypes.Type(value = UserInputProposalContent.class, name = "user_input"),
  @JsonSubTypes.Type(value = McpAccessProposalContent.class, name = "mcp_access"),
  @JsonSubTypes.Type(value = SystemActionProposalContent.class, name = "system_action")
})
public sealed interface ProposalContent
    permits DocumentCreateContent,
        DocumentEditContent,
        CaptureNoteContent,
        McpActionProposalContent,
        UserInputProposalContent,
        McpAccessProposalContent,
        SystemActionProposalContent {
  /**
   * 返回与当前内容变体严格绑定的提案业务类型枚举。
   *
   * @return 提案业务类型
   */
  ProposalKind kind();
}
