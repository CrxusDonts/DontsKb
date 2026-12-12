package com.donts.backend.agent.infrastructure.engine;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.ProposalKind;
import com.donts.backend.agent.application.approval.dto.ProposalResolution;
import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.approval.dto.UserInputAnswer;
import com.donts.backend.agent.application.approval.dto.UserInputContent;
import com.donts.backend.agent.application.approval.dto.UserInputOption;
import com.donts.backend.agent.application.approval.dto.UserInputQuestion;
import com.donts.backend.agent.application.approval.dto.UserInputResponse;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalResumption;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.ToolCallState;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.permission.PermissionContextState;
import io.agentscope.core.state.AgentState;
import io.agentscope.core.state.InMemoryAgentStateStore;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;

class UnifiedSuspendApprovalTest {
  private static final RunLease LEASE =
      RunLease.builder()
          .ownerId("owner-1")
          .conversationId("conv-1")
          .taskId("task-1")
          .runId("run-1")
          .goalRevision(1)
          .fencing(1)
          .build();

  @Test
  void harnessPermissionsConfiguresAllowForAllToolsAndResumesSuspendedCallInOneHop() {
    Set<String> tools =
        Set.of(
            AgentToolNames.READ_DOC,
            AgentToolNames.WRITE_DOC,
            AgentToolNames.EDIT_DOC,
            AgentToolNames.CAPTURE,
            AgentToolNames.MCP_CALL,
            AgentToolNames.ASK_USER);
    CapabilitySnapshot snapshot =
        CapabilitySnapshot.builder()
            .schemaVersion(CapabilitySnapshot.CURRENT_SCHEMA_VERSION)
            .taskId(LEASE.taskId())
            .admissionGoalRevision(1)
            .toolNames(tools)
            .askToolNames(AgentToolNames.approvalsFor(tools))
            .artifactKinds(Set.of())
            .mcpScopes(List.of())
            .skills(List.of())
            .sandboxEnabled(false)
            .executionInputs(ExecutionInputs.empty())
            .build();

    PermissionContextState permissions = HarnessFactory.permissions(snapshot);
    assertThat(permissions.getAskRules()).isEmpty();
    assertThat(permissions.getDenyRules()).isEmpty();
    for (String name : tools) {
      assertThat(permissions.getAllowRules()).containsKey(name);
      assertThat(permissions.getAllowRules().get(name)).isNotEmpty();
    }

    // Resume suspended write_doc, edit_doc, capture, mcp_call,
    // ask_user in one hop
    ApprovalStore approvals = mock(ApprovalStore.class);
    UserInputQuestion question =
        UserInputQuestion.builder()
            .id("q1")
            .prompt("是否继续？")
            .selectionMode("single")
            .required(true)
            .options(List.of(new UserInputOption("yes", "继续", null, true)))
            .build();
    UserInputContent prompt = new UserInputContent("确认方向", null, List.of(question));
    UserInputResponse userResp =
        UserInputResponse.builder()
            .skipped(false)
            .answers(List.of(new UserInputAnswer("q1", List.of("yes"), null)))
            .build();
    when(approvals.body("owner-1", "prop-ask")).thenReturn(JsonUtils.toJson(prompt));

    List<ProposalResolution> resolved =
        List.of(
            resolution("call-write", ProposalKind.DOCUMENT_CREATE, "doc-1", 1L, null),
            resolution("call-edit", ProposalKind.DOCUMENT_EDIT, "doc-2", 2L, null),
            resolution("call-cap", ProposalKind.SYSTEM_ACTION, "cap-1", 1L, null),
            resolution("call-mcp", ProposalKind.MCP_ACTION, "act-1", 1L, null),
            resolution(
                "call-ask", ProposalKind.USER_INPUT, "prop-ask", 1L, JsonUtils.toJson(userResp)));
    when(approvals.resolutions(LEASE)).thenReturn(resolved);

    List<ToolUseBlock> pendingCalls =
        List.of(
            suspendedCall("call-write", AgentToolNames.WRITE_DOC),
            suspendedCall("call-edit", AgentToolNames.EDIT_DOC),
            suspendedCall("call-cap", AgentToolNames.CAPTURE),
            suspendedCall("call-mcp", AgentToolNames.MCP_CALL),
            suspendedCall("call-ask", AgentToolNames.ASK_USER));
    Msg assistant =
        Msg.builder()
            .role(MsgRole.ASSISTANT)
            .name("DontsKb")
            .content(List.copyOf(pendingCalls))
            .metadata(Map.of(Msg.METADATA_EXTERNAL_EXECUTION_REQUEST_REPLY_ID, "ext-1"))
            .build();
    InMemoryAgentStateStore stateStore = new InMemoryAgentStateStore();
    AgentState savedState = AgentState.builder().context(List.of(assistant)).build();
    stateStore.save("owner-1", "run-1", "agent_state", savedState);

    ApprovalResumption resumption = new ApprovalResumption(approvals);
    List<Msg> resumed = resumption.input(LEASE, stateStore, List.of());

    assertThat(resumed).hasSize(1);
    Msg toolMsg = resumed.getFirst();
    assertThat(toolMsg.getRole()).isEqualTo(MsgRole.TOOL);
    List<ToolResultBlock> blocks = toolMsg.getContentBlocks(ToolResultBlock.class);
    assertThat(blocks)
        .extracting(ToolResultBlock::getId)
        .containsExactly("call-write", "call-edit", "call-cap", "call-mcp", "call-ask");
  }

  private static ToolUseBlock suspendedCall(String id, String name) {
    return ToolUseBlock.builder()
        .id(id)
        .name(name)
        .state(ToolCallState.ALLOWED)
        .input(Map.of())
        .build();
  }

  private static ProposalResolution resolution(
      String callId, ProposalKind kind, String targetId, long revision, String response) {
    OperationReceipt receipt =
        OperationReceipt.builder()
            .action(kind.getCode())
            .targetId(targetId)
            .operationId("op-" + callId)
            .revision(revision)
            .resultHash("hash-" + callId)
            .changedBlockIds(List.of())
            .build();
    return ProposalResolution.builder()
        .proposalId("p-" + callId)
        .callId(callId)
        .goalRevision(1L)
        .status(ProposalStatus.APPLIED.getCode())
        .receipt(receipt)
        .response(response)
        .build();
  }
}
