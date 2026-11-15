package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.content.DocumentCandidates;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.infrastructure.engine.contentedit.CandidateTools;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.domain.content.editor.model.text.DocNode;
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
  void realReadRecordsOwnerScopedActualIdentityAndRevision() throws Exception {
    var store =
        mock(
            com.donts.backend.agent.application.conversation.port.ConversationWorkingSetStore
                .class);
    var fence = mock(TaskFence.class);
    when(fence.fenced(any(), any())).thenAnswer(i -> ((Supplier<?>) i.getArgument(1)).get());
    var api = mock(KnowledgeApi.class);
    var snapshot =
        KnowledgeApi.DocumentSnapshot.builder()
            .id("doc")
            .title("真实标题")
            .revision(7)
            .updatedAt(Instant.EPOCH)
            .tags(List.of())
            .content(
                new DocumentContent(
                    4,
                    new DocNode(
                        List.of(
                            new com.donts.backend.knowledge.domain.content.editor.model.text
                                .ParagraphNode(
                                "00000000-0000-4000-8000-000000000001", List.of())))))
            .build();
    when(api.readSnapshot("owner", "doc")).thenReturn(snapshot);
    var tools =
        new CandidateTools(mock(DocumentCandidates.class), api, fence, Schedulers.immediate());
    Class<?> factType =
        Class.forName("com.donts.backend.agent.application.conversation.ConversationDocumentReads");
    Object facts =
        factType
            .getConstructor(
                com.donts.backend.agent.application.conversation.port.ConversationWorkingSetStore
                    .class,
                TaskFence.class)
            .newInstance(store, fence);
    CandidateTools.class.getMethod("setDocumentReads", factType).invoke(tools, facts);
    var lease =
        ExecutionLease.builder()
            .ownerId("owner")
            .conversationId("conv")
            .taskId("task")
            .goalRevision(2)
            .build();
    var input = Map.<String, Object>of("documentId", "doc");
    var call = ToolUseBlock.builder().id("read").name("read_document_blocks").input(input).build();
    var result =
        tools
            .readToolkit(lease, () -> true)
            .getTool("read_document_blocks")
            .callAsync(ToolCallParam.builder().toolUseBlock(call).input(input).build())
            .block();
    assertThat(result.getOutput().toString()).contains("doc", "7");
    verify(store).recordRead(lease, "doc", "真实标题", 7);
  }
}
