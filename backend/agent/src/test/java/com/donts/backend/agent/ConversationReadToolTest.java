package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.content.DocumentAuthoringService;
import com.donts.backend.agent.application.conversation.ConversationDocumentReads;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.conversation.port.ConversationWorkingSetStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.infrastructure.engine.contentedit.DocumentAuthoringTools;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.domain.content.editor.model.text.DocNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.ParagraphNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.tool.ToolCallParam;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import reactor.core.scheduler.Schedulers;

class ConversationReadToolTest {
  @Test
  void realReadRecordsOwnerScopedActualIdentityAndRevision() {
    var store = mock(ConversationWorkingSetStore.class);
    var fence = mock(TaskFence.class);
    when(fence.fenced(any(), any())).thenAnswer(i -> ((Supplier<?>) i.getArgument(1)).get());
    var api = mock(KnowledgeApi.class);
    var content =
        new DocumentContent(
            4,
            new DocNode(
                List.of(
                    new ParagraphNode(
                        "00000000-0000-4000-8000-000000000001",
                        List.of(new TextNode("正文内容", null))))));
    var snapshot =
        KnowledgeApi.DocumentSnapshot.builder()
            .id("doc")
            .title("真实标题")
            .revision(7)
            .updatedAt(Instant.EPOCH)
            .tags(List.of())
            .content(content)
            .build();
    when(api.readSnapshot("owner", "doc")).thenReturn(snapshot);
    when(api.renderMarkdown(content)).thenReturn(new KnowledgeApi.MarkdownText("正文内容", List.of()));
    var facts = new ConversationDocumentReads(store, mock(ConversationStore.class), fence);
    var tools =
        new DocumentAuthoringTools(
            mock(DocumentAuthoringService.class), api, fence, facts, Schedulers.immediate());
    var lease =
        RunLease.builder()
            .ownerId("owner")
            .conversationId("conv")
            .taskId("task")
            .goalRevision(2)
            .build();
    var input = Map.<String, Object>of("documentId", "doc", "mode", "outline");
    var call = ToolUseBlock.builder().id("read").name(AgentToolNames.READ_DOC).input(input).build();
    var result =
        tools
            .toolkit(lease, () -> true, ApprovalMode.DEFAULT, null, null)
            .getTool(AgentToolNames.READ_DOC)
            .callAsync(ToolCallParam.builder().toolUseBlock(call).input(input).build())
            .block();
    assertThat(result.getOutput().toString()).contains("doc", "7", "正文内容");
    verify(store).recordRead(lease, "doc", "真实标题", 7);
  }
}
