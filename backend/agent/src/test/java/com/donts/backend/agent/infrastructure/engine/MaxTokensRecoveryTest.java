package com.donts.backend.agent.infrastructure.engine;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.execution.dto.ExecutionItem;
import com.donts.backend.agent.application.execution.dto.ExecutionItemDetail;
import com.donts.backend.agent.application.execution.dto.ExecutionItemKind;
import com.donts.backend.agent.application.execution.dto.ExecutionItemPage;
import com.donts.backend.agent.application.execution.dto.ExecutionItemStatus;
import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException;
import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException.Reason;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.StreamSink;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskStreamStore;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.infrastructure.engine.MaxTokensRecovery.RecoveryPlan;
import com.donts.backend.agent.infrastructure.engine.context.OutputInputMessages;
import com.donts.backend.agent.infrastructure.engine.trace.ExecutionMessages;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.state.InMemoryAgentStateStore;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class MaxTokensRecoveryTest {
  @Test
  void unclosedTimelineFenceWithSandboxDiscardsAndPivotsToOutputsHtml() {
    String partial =
        "以下是全部历史节点梳理：\n\n```dontskb-timeline\n{\"items\":[{\"time\":\"2026-01\",\"title\":\"阶段一\"},{\"time\":\"2026-02\",\"title\":\"阶段";

    RecoveryPlan plan = MaxTokensRecovery.analyze(partial, true);

    assertThat(plan.discardPartial()).isTrue();
    assertThat(plan.unclosedFence()).isTrue();
    assertThat(plan.fenceLanguage()).isEqualTo("dontskb-timeline");
    assertThat(MaxTokensRecovery.isStructuredFence(plan.fenceLanguage())).isTrue();
    assertThat(plan.recoveryInstruction())
        .contains("`dontskb-timeline` 代码块")
        .contains("残缺回复已丢弃")
        .contains("严禁")
        .contains("outputs/*.html")
        .contains("publish_output");
    assertThat(plan.truncationSummary())
        .hasSizeLessThanOrEqualTo(500)
        .contains("[输出上限截断]")
        .contains("dontskb-timeline")
        .contains("outputs/*.html")
        .contains("publish_output");
  }

  @Test
  void unclosedWidgetFenceAdaptsWordingForSandboxEnabledAndDisabled() {
    String partial =
        "交互微件如下：\n```dontskb-widget\n<style>body{margin:0;}</style>\n<div id=\"app\"><span>加载";

    RecoveryPlan withSandbox = MaxTokensRecovery.analyze(partial, true);
    RecoveryPlan withoutSandbox = MaxTokensRecovery.analyze(partial, false);

    assertThat(withSandbox.discardPartial()).isTrue();
    assertThat(withSandbox.unclosedFence()).isTrue();
    assertThat(withSandbox.fenceLanguage()).isEqualTo("dontskb-widget");
    assertThat(withSandbox.recoveryInstruction()).contains("outputs/*.html", "publish_output");

    assertThat(withoutSandbox.discardPartial()).isTrue();
    assertThat(withoutSandbox.unclosedFence()).isTrue();
    assertThat(withoutSandbox.fenceLanguage()).isEqualTo("dontskb-widget");
    assertThat(withoutSandbox.recoveryInstruction())
        .contains("`dontskb-widget` 代码块")
        .contains("严禁")
        .contains("精简条目数量")
        .contains("开启沙箱工作区")
        .doesNotContain("publish_output");
    assertThat(withoutSandbox.truncationSummary())
        .contains("dontskb-widget")
        .contains("精简条目数量")
        .doesNotContain("publish_output");
  }

  @Test
  void closedFenceFollowedBySubstantialTruncatedProseKeepsStreamAndContinuesFromTail() {
    String proseTail =
        "因此我们在第二阶段引入了统一的租约围栏与增量检查点机制，确保在网络抖动或模型输出超限时既不丢失已核实事实，也不会向前端泄露半截损坏的结构化块。接下来我们总结第三阶段的关键落地步骤与验证清单，重点包括";
    String partial =
        "先看核心指标：\n```dontskb-metrics\n{\"columns\":2,\"items\":[{\"label\":\"文档\",\"value\":\"42\"}]}\n```\n\n"
            + "第一阶段完成了基础检索、引用核验与流式持久化改造，并在多个模块之间建立了清晰的单向依赖边界，避免了循环引用与状态漂移问题。"
            + proseTail;

    RecoveryPlan plan = MaxTokensRecovery.analyze(partial, true);

    assertThat(plan.discardPartial()).isFalse();
    assertThat(plan.unclosedFence()).isFalse();
    assertThat(plan.fenceLanguage()).isEmpty();
    assertThat(plan.recoveryInstruction())
        .contains("前半部分已保留")
        .contains("无缝续写")
        .contains("严禁重复")
        .contains(proseTail.substring(proseTail.length() - 60));
  }

  @Test
  void plainProseTruncationKeepsPartialAndJoinsContinuationCleanly() {
    String prose =
        "这是一段较长的结构化分析正文，旨在详细阐述个人知识库在检索增强生成链路中的关键设计取舍。"
            + "首先，文档权威数据采用版本化树结构以保证块级定位与局部修订的可追溯性，所有外部导入和导出均以标准交换格式做边界转换。"
            + "其次，在执行代理接入时，严格隔离租约围栏、审批提案与流式增量刷盘，使得并发请求与异常中断都不会污染历史事实。"
            + "最后，针对长文本生成与复杂交互视图的表达层，我们需要在轻量内联块与独立沙箱交互页之间划清边界，避免在单次回复中";

    RecoveryPlan plan = MaxTokensRecovery.analyze(prose, false);

    assertThat(plan.discardPartial()).isFalse();
    assertThat(plan.unclosedFence()).isFalse();
    assertThat(plan.recoveryInstruction())
        .contains("前半部分已保留")
        .contains("避免在单次回复中")
        .doesNotContain("publish_output");
    assertThat(MaxTokensRecovery.joinContinuation(prose, "堆积超大体积的原始 JSON 数据。"))
        .isEqualTo(prose + "堆积超大体积的原始 JSON 数据。");
    assertThat(MaxTokensRecovery.joinContinuation("", "仅后段")).isEqualTo("仅后段");
    assertThat(MaxTokensRecovery.joinContinuation("仅前段", null)).isEqualTo("仅前段");
  }

  @Test
  void shortOrInlineBacktickOutputHandledAccurately() {
    RecoveryPlan emptyPlan = MaxTokensRecovery.analyze("   ", true);
    assertThat(emptyPlan.discardPartial()).isTrue();
    assertThat(emptyPlan.unclosedFence()).isFalse();
    assertThat(emptyPlan.partialLength()).isZero();

    String inlineCodeProse =
        "这里提到一个行内代码片段 ```inline-code``` 后继续展开详细说明。"
            + "行内三反引号在同一行内闭合，不应被误判为未闭合的代码块围栏，以便模型在输出较长纯文本说明时依然可以保留已展示的前半段正文，并沿着末尾句子继续精炼收尾。"
            + "为了确保测试长度超过两百个字符的最小保留阈值，我们补充说明该判断严格遵循 CommonMark 规则：反引号围栏信息串中若再次出现反引号则视为行内代码而非代码块起始行。";
    RecoveryPlan inlinePlan = MaxTokensRecovery.analyze(inlineCodeProse, false);
    assertThat(inlinePlan.discardPartial()).isFalse();
    assertThat(inlinePlan.unclosedFence()).isFalse();
  }

  @Test
  void recoverOrRecordHandlesRetryDiscardContinuationAndTerminalTrace() {
    RunLease lease =
        RunLease.builder()
            .ownerId("owner")
            .conversationId("conv")
            .taskId("task-1")
            .runId("run-1")
            .goalRevision(2L)
            .fencing(1L)
            .build();
    RunInput input = runInput(lease, true);
    StreamSink sink = mock(StreamSink.class);
    TaskStreamStore streams = mock(TaskStreamStore.class);
    TaskBudgetStore budgets = mock(TaskBudgetStore.class);
    ExecutionHistoryStore history = mock(ExecutionHistoryStore.class);
    when(budgets.remaining(lease)).thenReturn(new ExecutionBudgetRemaining(60_000L, 4));

    // 1. 首次未闭合围栏截断：允许重试并丢弃残缺流，不写终态截断轨迹。
    RecoveryPlan first =
        MaxTokensRecovery.recoverOrRecord(
            new IncompleteModelOutputException(Reason.MAX_TOKENS, false),
            input,
            "```dontskb-timeline\n{\"items\":[",
            false,
            sink,
            streams,
            budgets,
            history,
            () -> true);
    assertThat(first).isNotNull();
    assertThat(first.discardPartial()).isTrue();
    verify(sink).boundary();
    verify(streams).discardAnswer(lease);
    verifyNoInteractions(history);

    // 2. 工具输出截断（toolOutput = true）不走正文恢复。
    RecoveryPlan toolCut =
        MaxTokensRecovery.recoverOrRecord(
            new IncompleteModelOutputException(Reason.MAX_TOKENS, true),
            input,
            "partial",
            false,
            sink,
            streams,
            budgets,
            history,
            () -> true);
    assertThat(toolCut).isNull();

    // 3. 已重试过再次截断：丢弃残缺围栏并落库 INTERRUPTED 截断轨迹供断点续跑感知。
    RecoveryPlan second =
        MaxTokensRecovery.recoverOrRecord(
            new IncompleteModelOutputException(Reason.MAX_TOKENS, false),
            input,
            "```json\n{\"rows\":[",
            true,
            sink,
            streams,
            budgets,
            history,
            () -> true);
    assertThat(second).isNull();
    ArgumentCaptor<ExecutionItemDetail> detailCaptor =
        ArgumentCaptor.forClass(ExecutionItemDetail.class);
    verify(history).toolExecution(eq(lease), detailCaptor.capture());
    ExecutionItem recorded = detailCaptor.getValue().item();
    assertThat(recorded.kind()).isEqualTo(ExecutionItemKind.MESSAGE.getCode());
    assertThat(recorded.status()).isEqualTo(ExecutionItemStatus.INTERRUPTED.getCode());
    assertThat(recorded.callId()).startsWith(ExecutionMessages.maxTokensCallPrefix(2L));
    assertThat(recorded.preview()).contains("[输出上限截断]", "json", "outputs/*.html");

    // 4. 预算耗尽时不再重试，直接记录截断轨迹并返回 null。
    TaskStreamStore exhaustedStreams = mock(TaskStreamStore.class);
    ExecutionHistoryStore exhaustedHistory = mock(ExecutionHistoryStore.class);
    TaskBudgetStore exhaustedBudgets = mock(TaskBudgetStore.class);
    when(exhaustedBudgets.remaining(lease)).thenReturn(new ExecutionBudgetRemaining(60_000L, 0));
    RecoveryPlan noBudget =
        MaxTokensRecovery.recoverOrRecord(
            new IncompleteModelOutputException(Reason.MAX_TOKENS, false),
            input,
            "a".repeat(260),
            false,
            mock(StreamSink.class),
            exhaustedStreams,
            exhaustedBudgets,
            exhaustedHistory,
            () -> true);
    assertThat(noBudget).isNull();
    verify(exhaustedStreams, never()).discardAnswer(any());
    verify(exhaustedStreams, never()).retryAnswer(any());
    verify(exhaustedHistory).toolExecution(eq(lease), any());
  }

  @Test
  void initialInputAssemblerInjectsMatchingGoalRevisionTruncationSummaryOnResume() {
    RunLease lease =
        RunLease.builder()
            .ownerId("owner")
            .conversationId("conv")
            .taskId("task-resume")
            .runId("run-2")
            .goalRevision(3L)
            .fencing(2L)
            .build();
    TaskMaterialStore materialStore = mock(TaskMaterialStore.class);
    when(materialStore.materialViews(lease)).thenReturn(List.of());
    OutputInputMessages outputInputs = mock(OutputInputMessages.class);
    when(outputInputs.load(any(), any())).thenReturn(List.of());
    ExecutionHistoryStore history = mock(ExecutionHistoryStore.class);
    String truncationNote = "[输出上限截断] 上次生成在 `dontskb-timeline` 代码块内达到单次输出上限被中断。";
    ExecutionItem matching =
        ExecutionItem.builder()
            .id("item-1")
            .taskId(lease.taskId())
            .callId(ExecutionMessages.maxTokensCallPrefix(3L) + "abc")
            .kind(ExecutionItemKind.MESSAGE.getCode())
            .name("assistant")
            .status(ExecutionItemStatus.INTERRUPTED.getCode())
            .preview(truncationNote)
            .outputPreview("")
            .startedAt(Instant.now())
            .finishedAt(Instant.now())
            .revision(1)
            .build();
    when(history.executionItems("owner", "task-resume", null))
        .thenReturn(new ExecutionItemPage(List.of(matching), null));

    AgentInitialInputAssembler assembler =
        new AgentInitialInputAssembler(
            new InMemoryAgentStateStore(), outputInputs, materialStore, history);
    List<Msg> assembled = assembler.assemble(runInput(lease, true), null);

    assertThat(assembled).hasSize(2);
    assertThat(assembled.getFirst().getRole()).isEqualTo(MsgRole.USER);
    assertThat(assembled.getFirst().getTextContent()).isEqualTo(truncationNote);
    assertThat(assembled.getLast().getTextContent()).isEqualTo("整理全部时间线");

    // 目标修订号变化后不再注入旧修订的截断提示。
    RunLease nextGoal = lease.toBuilder().goalRevision(4L).build();
    when(materialStore.materialViews(nextGoal)).thenReturn(List.of());
    List<Msg> nextAssembled = assembler.assemble(runInput(nextGoal, true), null);
    assertThat(nextAssembled).hasSize(1);
    assertThat(nextAssembled.getFirst().getTextContent()).isEqualTo("整理全部时间线");
  }

  private static RunInput runInput(RunLease lease, boolean sandboxEnabled) {
    CapabilitySnapshot snapshot =
        CapabilitySnapshot.builder()
            .schemaVersion(CapabilitySnapshot.CURRENT_SCHEMA_VERSION)
            .taskId(lease.taskId())
            .admissionGoalRevision(lease.goalRevision())
            .toolNames(Set.of())
            .askToolNames(Set.of())
            .artifactKinds(Set.of())
            .mcpScopes(List.of())
            .skills(List.of())
            .sandboxEnabled(sandboxEnabled)
            .executionInputs(
                com.donts.backend.agent.application.sandbox.dto.ExecutionInputs.empty())
            .build();
    return RunInput.builder()
        .lease(lease)
        .goal("整理全部时间线")
        .history(HistoryWindow.freeze(List.of()))
        .previousOutput("")
        .capabilities(snapshot)
        .deliveryRequirements(List.of())
        .build();
  }
}
