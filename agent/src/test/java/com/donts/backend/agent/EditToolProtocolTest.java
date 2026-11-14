package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.infrastructure.engine.contentedit.EditTools;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.edit.ContentEditOperation;
import io.agentscope.core.model.ToolSchema;
import org.junit.jupiter.api.Test;
import reactor.core.scheduler.Schedulers;

class EditToolProtocolTest {
  @Test
  void exposedOperationExampleUsesThePublicDiscriminatorAndActuallyDeserializes() {
    var tools =
        new EditTools(
            mock(KnowledgeApi.class), mock(ApprovalService.class), Schedulers.immediate());
    var lease = ExecutionLease.builder().kind(TaskKind.EDIT).build();
    ToolSchema prepare =
        tools.toolkit(lease).getToolSchemas().stream()
            .filter(t -> t.getName().equals(EditTools.PREPARE))
            .findFirst()
            .orElseThrow();
    String description = prepare.getDescription();
    assertThat(description).contains("操作判别字段为type", "operationsJson 示例：");
    String example =
        description
            .substring(description.indexOf("operationsJson 示例：") + "operationsJson 示例：".length())
            .strip();
    var operations = JsonUtils.fromJson(example, ContentEditOperation[].class);
    assertThat(operations).hasSize(1);
    assertThat(operations[0]).isInstanceOf(ContentEditOperation.Text.class);
    assertThat(((ContentEditOperation.Text) operations[0]).expectedOccurrences()).isEqualTo(1);
    assertThatThrownBy(
            () ->
                JsonUtils.fromJson(
                    example.replace("\"type\":", "\"op\":"), ContentEditOperation[].class))
        .isInstanceOf(RuntimeException.class);
  }
}
