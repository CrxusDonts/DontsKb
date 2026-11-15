package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskRuntimeContext;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.infrastructure.engine.AgentScopeEngine;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import io.agentscope.core.message.Msg;
import io.agentscope.core.state.InMemoryAgentStateStore;
import java.lang.reflect.Field;
import java.util.List;
import org.junit.jupiter.api.Test;

class PromptContextTest {
  @Test
  void emptyMaterialsDoNotAddAUserMessage() throws Exception {
    AgentScopeEngine engine = mock(AgentScopeEngine.class, CALLS_REAL_METHODS);
    TaskRuntimeContext tasks = mock(TaskRuntimeContext.class);
    set(engine, "tasks", tasks);
    set(engine, "agentStateStore", new InMemoryAgentStateStore());
    ExecutionLease lease =
        ExecutionLease.builder()
            .ownerId("owner")
            .runId("run")
            .taskId("task")
            .goalRevision(1)
            .kind(TaskKind.RESEARCH)
            .goal("目标")
            .history(HistoryWindow.freeze(List.of()))
            .previousOutput("")
            .build();
    when(tasks.materialViews(lease)).thenReturn(List.of());
    var method =
        AgentScopeEngine.class.getDeclaredMethod(
            "initialInput",
            ExecutionLease.class,
            com.donts.backend.agent.infrastructure.sandbox.DemandSandbox.class);
    method.setAccessible(true);
    @SuppressWarnings("unchecked")
    List<Msg> messages = (List<Msg>) method.invoke(engine, lease, null);
    assertThat(messages).hasSize(1);
    assertThat(messages.getFirst().getTextContent()).isEqualTo("目标");
  }

  @Test
  void sandboxInstructionsDoNotRepeatTheAssistantRole() {
    assertThat(AgentPrompt.SANDBOX.text()).doesNotStartWith("你是");
  }

  @Test
  void approvalInstructionsDistinguishPendingFromAppliedReceipt() {
    assertThat(AgentPrompt.PERSONAL_AGENT_V2.text())
        .contains("status=applied", "已执行并持久化", "不再等待确认");
    assertThat(AgentPrompt.SANDBOX.text()).doesNotContain("正文或MCP正式写入依旧只准备提案");
  }

  @Test
  void personalAgentExplainsUserResultsWithoutTurningTheReplyIntoAnAuditLog() {
    assertThat(AgentPrompt.PERSONAL_AGENT_V2.text())
        .contains("## 用户沟通", "用户目标和实际结果", "candidateRef", "工具详情", "用户明确要求排查")
        .contains("已保存《MySQL 架构简图》，包含中文分层图和简短说明。")
        .contains("用户要求的代码、图表源码和技术解释");
  }

  private static void set(Object target, String name, Object value) throws Exception {
    Field field = AgentScopeEngine.class.getDeclaredField(name);
    field.setAccessible(true);
    field.set(target, value);
  }
}
