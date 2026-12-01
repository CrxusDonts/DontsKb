package com.donts.backend.agent.infrastructure.persistence;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.infrastructure.mcp.McpGateway;
import com.donts.backend.agent.infrastructure.mcp.McpProperties;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper;
import com.donts.backend.agent.infrastructure.persistence.mcp.McpMapper;
import com.donts.backend.agent.infrastructure.persistence.mcp.MybatisMcpConnectionStore;
import com.donts.backend.agent.infrastructure.persistence.memory.MybatisPersonalMemoryStore;
import com.donts.backend.agent.infrastructure.persistence.memory.PersonalMemoryMapper;
import com.donts.backend.agent.infrastructure.persistence.skill.AgentSkillMapper;
import com.donts.backend.agent.infrastructure.persistence.skill.MybatisAgentSkillStore;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.identity.api.OwnerLockApi;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class AgentOwnerLockTest {
  @Test
  void personalMemoryStoreDelegatesOwnerLockToOwnerLockApiWithMemoryScope() {
    PersonalMemoryMapper mapper = mock(PersonalMemoryMapper.class);
    ConversationMapper conversations = mock(ConversationMapper.class);
    OwnerLockApi ownerLocks = mock(OwnerLockApi.class);
    MybatisPersonalMemoryStore store =
        new MybatisPersonalMemoryStore(mapper, conversations, ownerLocks);
    when(ownerLocks.lockOwner("agent.memory", "missing")).thenReturn(false);

    assertThatThrownBy(
            () ->
                store.correct(
                    "missing",
                    UUID.randomUUID().toString(),
                    UUID.randomUUID().toString(),
                    1,
                    "记住这条偏好"))
        .isInstanceOfSatisfying(
            BusinessException.class, e -> assertThat(e.getCode()).isEqualTo(ErrorCode.NOT_FOUND));
    verify(ownerLocks).lockOwner("agent.memory", "missing");
  }

  @Test
  void mcpConnectionStoreDelegatesOwnerLockToOwnerLockApiWithMcpScope() {
    McpMapper mapper = mock(McpMapper.class);
    McpGateway gateway = mock(McpGateway.class);
    McpProperties properties = new McpProperties();
    ExecutionIdentity identity = mock(ExecutionIdentity.class);
    OwnerLockApi ownerLocks = mock(OwnerLockApi.class);
    MybatisMcpConnectionStore store =
        new MybatisMcpConnectionStore(
            mapper,
            gateway,
            properties,
            identity,
            ownerLocks,
            mock(com.donts.backend.agent.application.mcp.port.McpBusinessAccessStore.class),
            mock(com.donts.backend.agent.infrastructure.mcp.oauth.McpOAuthAuthorization.class));
    SessionReference session = new SessionReference("missing", "session-digest");
    when(identity.isActive(any())).thenReturn(true);
    when(ownerLocks.lockOwner("agent.mcp", "missing")).thenReturn(false);

    assertThatThrownBy(
            () ->
                store.create(
                    session,
                    UUID.randomUUID().toString(),
                    "GitHub",
                    "github",
                    null,
                    "bearer",
                    "secret"))
        .isInstanceOfSatisfying(
            BusinessException.class, e -> assertThat(e.getCode()).isEqualTo(ErrorCode.NOT_FOUND));
    verify(ownerLocks).lockOwner("agent.mcp", "missing");
  }

  @Test
  void skillStoreDelegatesOwnerLockToOwnerLockApiWithSkillScope() {
    AgentSkillMapper mapper = mock(AgentSkillMapper.class);
    OwnerLockApi ownerLocks = mock(OwnerLockApi.class);
    MybatisAgentSkillStore store = new MybatisAgentSkillStore(mapper, ownerLocks);
    when(ownerLocks.lockOwner("agent.skill", "missing")).thenReturn(false);

    assertThat(store.lockOwner("missing")).isFalse();
    verify(ownerLocks).lockOwner("agent.skill", "missing");
  }
}
