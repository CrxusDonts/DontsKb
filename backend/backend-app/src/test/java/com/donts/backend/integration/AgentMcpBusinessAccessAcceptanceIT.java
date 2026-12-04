package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.mcp.McpAccessRequests;
import com.donts.backend.agent.application.mcp.McpBusinessAccess;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.model.ModelProviders;
import com.donts.backend.agent.application.task.dto.EnqueueTaskCommand;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.TaskBlockerCode;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.identity.api.IdentityApi;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.NONE,
    properties = {"backend.agent.worker-enabled=false", "backend.asset.enabled=false"})
class AgentMcpBusinessAccessAcceptanceIT {
  @Autowired ModelProviders providers;
  @Autowired ModelProfiles profiles;
  @Autowired TaskStore tasks;
  @Autowired ConversationStore conversations;
  @Autowired McpConnectionStore connections;
  @Autowired McpBusinessAccess business;
  @Autowired McpAccessRequests access;
  @Autowired ApprovalService approvals;
  @Autowired ApprovalStore approvalStore;
  @Autowired IdentityApi identity;

  @DynamicPropertySource
  static void environment(DynamicPropertyRegistry registry) {
    AgentPersistenceAcceptanceIT.environment(registry);
  }

  @Test
  void trustedDecisionResumesOriginalTaskAndReusesAccountGrantUntilRevoked() throws Exception {
    String owner = createOwner();
    SessionReference session = AgentPersistenceAcceptanceIT.activeSession(owner);
    SessionReference anotherDevice = AgentPersistenceAcceptanceIT.activeSession(owner);
    SessionReference outsider = AgentPersistenceAcceptanceIT.activeSession(createOwner());
    String connection =
        connections
            .create(session, operation(), "连接", "contract", null, "bearer", "synthetic-mcp-only")
            .id();
    connections.probe(session, connection);
    RunLease lease = enqueueAndClaim(session);
    assertThat(connections.scopes(lease)).isEmpty();
    assertThatThrownBy(
            () -> business.requireAllowed(owner, lease.taskId(), connection, "lookup", Map.of()))
        .isInstanceOf(BusinessException.class);
    ProposalSummary pending = access.prepare(lease, "access-a", "custom", "读取已有资料", "connection");
    assertThat(access.prepare(lease, "access-a", "custom", "读取已有资料", "connection").id())
        .isEqualTo(pending.id());
    tasks.finish(lease, null, TaskBlockerCode.APPROVAL_REQUIRED.getCode());

    String decision = operation();
    assertThatThrownBy(
            () ->
                access.authorize(
                    anotherDevice,
                    pending.id(),
                    decision,
                    pending.digest(),
                    connection,
                    "connection"))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(
            () ->
                access.authorize(
                    outsider, pending.id(), decision, pending.digest(), connection, "connection"))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(
            () ->
                access.authorize(
                    session, pending.id(), decision, "stale", connection, "connection"))
        .isInstanceOf(BusinessException.class);
    ProposalSummary granted =
        access.authorize(
            session, pending.id(), decision, pending.digest(), connection, "connection");
    assertThat(granted.status()).isEqualTo("applied");
    assertThat(
            access.authorize(
                session, pending.id(), decision, pending.digest(), connection, "connection"))
        .isEqualTo(granted);
    assertThatThrownBy(
            () ->
                access.authorize(
                    session, pending.id(), decision, pending.digest(), connection, "other"))
        .isInstanceOf(BusinessException.class);

    RunLease resumed = tasks.claim().orElseThrow();
    assertThat(resumed.taskId()).isEqualTo(lease.taskId());
    assertThat(resumed.goalRevision()).isEqualTo(lease.goalRevision());
    assertThat(resumed.fencing()).isGreaterThan(lease.fencing());
    assertThat(connections.scopes(resumed)).extracting("toolName").contains("lookup");
    business.requireAllowed(owner, resumed.taskId(), connection, "lookup", Map.of("q", "first"));
    assertThat(approvalStore.resolutions(resumed))
        .singleElement()
        .satisfies(
            result -> assertThat(result.response()).contains(connection, "resource", "connection"));

    RunLease next = enqueueAndClaim(anotherDevice);
    business.requireAllowed(owner, next.taskId(), connection, "lookup", Map.of("q", "next"));
    assertThat(business.grants(session, connection))
        .singleElement()
        .satisfies(
            row -> {
              assertThat(row.id()).isEqualTo(granted.receipt().targetId());
              assertThat(row.resource()).isEqualTo("connection");
            });
    assertThatThrownBy(() -> business.revoke(outsider, granted.receipt().targetId()))
        .isInstanceOf(BusinessException.class);
    business.revoke(anotherDevice, granted.receipt().targetId());
    assertThat(approvalStore.resolutions(resumed))
        .singleElement()
        .satisfies(result -> assertThat(result.response()).isNull());
    for (RunLease execution : java.util.List.of(resumed, next)) {
      assertThat(connections.scopes(execution)).isEmpty();
      assertThatThrownBy(
              () ->
                  business.requireAllowed(
                      owner, execution.taskId(), connection, "lookup", Map.of()))
          .isInstanceOf(BusinessException.class);
      tasks.finish(execution, null, null);
    }
  }

  @Test
  void refusingAnAccessRequestResumesOriginalTaskWithoutCreatingGrant() throws Exception {
    String owner = createOwner();
    SessionReference session = AgentPersistenceAcceptanceIT.activeSession(owner);
    RunLease lease = enqueueAndClaim(session);
    ProposalSummary pending =
        access.prepare(lease, "access-reject", "github", "读取文档", "acme/notes");
    tasks.finish(lease, null, TaskBlockerCode.APPROVAL_REQUIRED.getCode());
    assertThat(approvals.reject(session, pending.id(), operation(), pending.digest()).status())
        .isEqualTo("rejected");
    RunLease resumed = tasks.claim().orElseThrow();
    assertThat(resumed.taskId()).isEqualTo(lease.taskId());
    assertThat(connections.scopes(resumed)).isEmpty();
    tasks.finish(resumed, null, null);
  }

  private RunLease enqueueAndClaim(SessionReference session) {
    String conversation = conversations.createConversation(session, operation(), null, null).id();
    EnqueueTaskCommand command =
        EnqueueTaskCommand.builder()
            .session(session)
            .conversationId(conversation)
            .operationId(operation())
            .goal("MCP 连接访问验收")
            .build();
    tasks.enqueue(command);
    return tasks.claim().orElseThrow();
  }

  private String createOwner() {
    String name = "mcp-access-" + operation().substring(0, 12);
    String owner = identity.initialize(name, "isolated-contract-password-2026").id();
    PersonalModelFixture.select(providers, profiles, owner);
    return owner;
  }

  private static String operation() {
    return UUID.randomUUID().toString();
  }
}
