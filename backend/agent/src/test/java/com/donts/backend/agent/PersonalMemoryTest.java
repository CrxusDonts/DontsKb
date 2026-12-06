package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.memory.service.PersonalMemoryPolicy;
import com.donts.backend.common.error.BusinessException;
import org.junit.jupiter.api.Test;

class PersonalMemoryTest {
  private static final RunLease LEASE = RunLease.builder().ownerId("owner").build();

  @Test
  void rememberedFactsAreDataAfterStaticSystemRulesAndBeforeTheCurrentGoal() {
    var store =
        org.mockito.Mockito.mock(
            com.donts.backend.agent.application.memory.port.PersonalMemoryStore.class);
    org.mockito.Mockito.when(store.recall(LEASE)).thenReturn("偏好中文");
    var context =
        new com.donts.backend.agent.infrastructure.engine.memory.PersonalMemoryContext(
            store, LEASE);
    var rules =
        io.agentscope.core.message.Msg.builder()
            .role(io.agentscope.core.message.MsgRole.SYSTEM)
            .textContent("静态规则")
            .build();
    var goal =
        io.agentscope.core.message.Msg.builder()
            .role(io.agentscope.core.message.MsgRole.USER)
            .textContent("当前目标")
            .build();
    var result = context.messages(java.util.List.of(rules, goal));
    assertThat(result.getFirst()).isSameAs(rules);
    assertThat(result.get(1).getRole()).isEqualTo(io.agentscope.core.message.MsgRole.USER);
    assertThat(result.get(1).getTextContent()).contains("偏好中文");
    assertThat(result.getLast()).isSameAs(goal);
  }

  @Test
  void explicitPersonalFactsCannotContainCredentialsOrSignedUrls() {
    assertThat(PersonalMemoryPolicy.content("  喜欢中文简洁回答  ")).isEqualTo("喜欢中文简洁回答");
    for (String benign :
        java.util.List.of(
            "项目里使用 task-manager、disk-cache 和 mask-rcnn 作为模块名",
            "状态码 e2b_unavailable 和 mermaid_unverified_e2b_unavailable 需要保留")) {
      assertThat(PersonalMemoryPolicy.content(benign)).isEqualTo(benign);
    }
    for (String value :
        java.util.List.of(
            "Bearer secret-value",
            "sk-proj-sensitive",
            "https://example.com/a?X-Amz-Signature=abc",
            "password=private",
            "记住我的登录密码是示例口令",
            "记住我的验证码：123456",
            "Please remember my API key is demo-test-value",
            "-----BEGIN PRIVATE KEY-----",
            "",
            "x".repeat(1025))) {
      assertThatThrownBy(() -> PersonalMemoryPolicy.content(value))
          .isInstanceOf(BusinessException.class);
    }
  }

  @Test
  void nativeMemoryReadsAreEphemeralAndSeeCorrectionAndDeletionOnNextRequest() {
    var store =
        org.mockito.Mockito.mock(
            com.donts.backend.agent.application.memory.port.PersonalMemoryStore.class);
    org.mockito.Mockito.when(store.recall(LEASE)).thenReturn("偏好简洁", "偏好详细", "");
    var requests = new java.util.ArrayList<java.util.List<io.agentscope.core.message.Msg>>();
    var context =
        new com.donts.backend.agent.infrastructure.engine.memory.PersonalMemoryContext(
            store, LEASE);
    var input =
        java.util.List.of(
            io.agentscope.core.message.Msg.builder()
                .role(io.agentscope.core.message.MsgRole.USER)
                .textContent("问题")
                .build());
    for (int n = 0; n < 3; n++) requests.add(context.messages(input));
    assertThat(requests.get(0).getFirst().getTextContent()).contains("偏好简洁");
    assertThat(requests.get(1).getFirst().getTextContent()).contains("偏好详细").doesNotContain("偏好简洁");
    assertThat(requests.get(2)).isSameAs(input);
    assertThat(input).hasSize(1);
  }

  @Test
  void memoryInsertionPreservesToolCallAndResultAdjacency() {
    var store =
        org.mockito.Mockito.mock(
            com.donts.backend.agent.application.memory.port.PersonalMemoryStore.class);
    org.mockito.Mockito.when(store.recall(LEASE)).thenReturn("偏好中文");
    var memory =
        new com.donts.backend.agent.infrastructure.engine.memory.PersonalMemoryContext(
            store, LEASE);
    var goal =
        io.agentscope.core.message.Msg.builder()
            .role(io.agentscope.core.message.MsgRole.USER)
            .textContent("目标")
            .build();
    var call =
        io.agentscope.core.message.Msg.builder()
            .role(io.agentscope.core.message.MsgRole.ASSISTANT)
            .textContent("工具调用")
            .build();
    var result =
        io.agentscope.core.message.Msg.builder()
            .role(io.agentscope.core.message.MsgRole.TOOL)
            .textContent("工具结果")
            .build();
    var messages = memory.messages(java.util.List.of(goal, call, result));
    assertThat(messages.get(messages.size() - 2)).isSameAs(call);
    assertThat(messages.getLast()).isSameAs(result);
    assertThat(messages.getFirst().getRole()).isEqualTo(io.agentscope.core.message.MsgRole.USER);
  }

  @Test
  void officialMemoryGetReadsOnlyTheMatchingOwnerNamespace() {
    var store =
        org.mockito.Mockito.mock(
            com.donts.backend.agent.application.memory.port.PersonalMemoryStore.class);
    RunLease lease = LEASE.toBuilder().ownerId("owner-a").build();
    org.mockito.Mockito.when(store.recall(lease)).thenReturn("仅甲可见");
    try (var workspace =
        new com.donts.backend.agent.infrastructure.engine.memory.PersonalMemoryWorkspace(
            store, lease)) {
      var tool = new io.agentscope.harness.agent.tool.MemoryGetTool(workspace);
      var owner = io.agentscope.core.agent.RuntimeContext.builder().userId("owner-a").build();
      var other = io.agentscope.core.agent.RuntimeContext.builder().userId("owner-b").build();
      assertThat(tool.memoryGet(owner, "MEMORY.md", 1, 100)).contains("仅甲可见");
      assertThat(tool.memoryGet(other, "MEMORY.md", 1, 100)).startsWith("Error:");
      assertThat(tool.memoryGet(null, "MEMORY.md", 1, 100)).startsWith("Error:");
      assertThat(tool.memoryGet(owner, "memory/other.md", 1, 100)).startsWith("Error:");
      org.mockito.Mockito.verify(store, org.mockito.Mockito.times(1)).recall(lease);
    }
  }
}
