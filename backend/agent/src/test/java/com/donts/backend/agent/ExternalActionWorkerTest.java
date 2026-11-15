package com.donts.backend.agent;

import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.mcp.dto.ExternalActionLease;
import com.donts.backend.agent.application.mcp.dto.McpActionContent;
import com.donts.backend.agent.application.mcp.port.ExternalActionStore;
import com.donts.backend.agent.infrastructure.execution.externalaction.ExternalActionWorker;
import com.donts.backend.agent.infrastructure.mcp.McpGateway;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

class ExternalActionWorkerTest {
  final ExternalActionStore operations = mock(ExternalActionStore.class);
  final ApprovalStore proposals = mock(ApprovalStore.class);
  final ExternalActionLease lease =
      ExternalActionLease.builder()
          .proposalId("proposal")
          .ownerId("owner")
          .taskId("task")
          .connectionId("connection")
          .sessionDigest("session")
          .fencing(1)
          .mode("write")
          .build();

  @Test
  void inactiveSessionBeforeGatewayRejectsWithoutInventingAnUnknownWrite() {
    when(operations.authorize(lease, true))
        .thenThrow(new BusinessException(ErrorCode.UNAUTHENTICATED));
    var gateway = mock(McpGateway.class);
    execute(gateway);
    verify(operations).rejectBeforeDispatch(eq(lease), anyString());
    verify(operations, never()).unknown(any());
    verifyNoInteractions(gateway);
  }

  @Test
  void lastAuthorizationDenialInsideGatewayStillPrecedesDispatch() {
    var gateway =
        mock(
            McpGateway.class,
            invocation -> {
              if (invocation.getMethod().getName().equals("perform")) {
                ((Runnable) invocation.getArguments()[4]).run();
              }
              return null;
            });
    when(operations.authorize(lease, true))
        .thenReturn(null)
        .thenThrow(new BusinessException(ErrorCode.OPERATION_CONFLICT));
    execute(gateway);
    verify(operations).rejectBeforeDispatch(eq(lease), anyString());
    verify(operations, never()).unknown(any());
  }

  @Test
  void gatewayInitializationFailureCannotHaveWrittenAnOperation() {
    var gateway =
        mock(
            McpGateway.class,
            invocation -> {
              if (invocation.getMethod().getName().equals("perform"))
                throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
              return null;
            });
    execute(gateway);
    verify(operations).rejectBeforeDispatch(eq(lease), anyString());
    verify(operations, never()).unknown(any());
  }

  @Test
  void failureAfterActualDispatchRetainsUnknownAndOriginalOperation() {
    var gateway =
        mock(
            McpGateway.class,
            invocation -> {
              if (invocation.getMethod().getName().equals("perform")) {
                if (invocation.getArguments().length == 6)
                  ((Runnable) invocation.getArguments()[5]).run();
                throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
              }
              return null;
            });
    execute(gateway);
    verify(operations).unknown(lease);
    verify(operations, never()).rejectBeforeDispatch(any(), anyString());
  }

  private void execute(McpGateway gateway) {
    var action =
        McpActionContent.builder()
            .connectionId("connection")
            .connectionName("test")
            .profile("test")
            .tool("write")
            .risk("content")
            .receiptTool("receipt")
            .catalogHash("catalog")
            .contractHash("contract")
            .resourceId("resource")
            .baseRevision(1)
            .arguments(Map.of())
            .inputHash("hash")
            .build();
    when(proposals.body("owner", "proposal")).thenReturn(JsonUtils.toJson(action));
    var worker = new ExternalActionWorker(operations, proposals, gateway);
    ReflectionTestUtils.setField(worker, "running", true);
    ReflectionTestUtils.invokeMethod(worker, "execute", lease);
  }
}
