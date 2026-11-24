package com.donts.backend.agent.application.conversation;

import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.execution.dto.ExecutionItem;
import com.donts.backend.agent.application.execution.dto.ExecutionItemPage;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.domain.task.model.DeliveryItem;
import com.donts.backend.agent.domain.task.model.OutputRef;
import com.donts.backend.agent.domain.task.model.ProposalRef;
import com.donts.backend.agent.domain.task.model.TaskBlockerCode;
import com.donts.backend.agent.domain.task.model.TaskRef;
import com.donts.backend.agent.domain.task.model.TaskStatus;
import com.donts.backend.agent.domain.task.model.WorkRef;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

/**
 * 零副作用会话进度与状态问答响应器：直接从权威快照与只读执行历史拼装事实答复，
 * 不启动沙箱、不新建任务、不扣减任何执行预算，也不打断后台运行中的任务。
 */
@Service
@RequiredArgsConstructor
public class ConversationStatusResponder {
  /** 单条状态答复附带的可打开工作对象引用数量上限。 */
  private static final int MAX_REPLY_REFS = 10;

  /** 标题摘要最大展示字符数。 */
  private static final int MAX_GOAL_PREVIEW = 80;

  /** 中文右括号拼接常量。 */
  private static final String CLOSE_PAREN = "）";

  /** 判定活跃任务的状态集合。 */
  private static final Set<String> ACTIVE_STATUSES =
      Set.of(
          TaskStatus.RUNNING.getCode(),
          TaskStatus.STOPPING.getCode(),
          TaskStatus.WAITING_CONFIRMATION.getCode(),
          TaskStatus.QUEUED.getCode());

  /** 会话快照只读端口。 */
  private final ConversationStore conversations;

  /** 工具执行记录只读端口。 */
  private final ExecutionHistoryStore executionHistory;

  /**
   * 依据当前会话权威快照构造只读状态答复内容与可打开引用清单。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 会话标识
   * @param targetTaskId 可选显式指定的目标任务标识
   * @return 权威只读状态答复
   */
  public StatusReply buildReply(String ownerId, String conversationId, String targetTaskId) {
    // 1. 在可重复读快照中定位目标任务（优先显式指定 -> 活跃任务 -> 最近受阻 -> 最近任务）。
    ConversationSnapshot snapshot = conversations.snapshot(ownerId, conversationId);
    TaskView target = resolveTargetTask(snapshot.tasks(), targetTaskId);
    if (target == null) {
      return new StatusReply("当前会话还没有正在执行或历史任务，直接告诉我需要处理的事项即可开始。", null, null, List.of());
    }

    // 2. 只读检索最近一次成功的执行项（不重放工具、不扣预算、不启动沙箱）。
    ExecutionItem latestCompleted = findLatestCompletedItem(ownerId, target.id());

    // 3. 归集已完成交付、仍待完成项、待决策提案与可点击打开的权威工作引用。
    List<WorkRef> openableRefs = collectOpenableRefs(target);
    String content = formatStatusReply(target, latestCompleted);
    return new StatusReply(content, target.id(), target.goalRevision(), openableRefs);
  }

  /**
   * 针对已经在运行或排队的任务生成无冲突的现况答复（用于重复发送“继续”等场景）。
   *
   * @param ownerId 可信账号标识
   * @param task 当前活跃任务快照
   * @return 权威现况答复
   */
  public StatusReply buildAlreadyRunningReply(String ownerId, TaskView task) {
    ExecutionItem latestCompleted = findLatestCompletedItem(ownerId, task.id());
    List<WorkRef> openableRefs = collectOpenableRefs(task);
    StringBuilder out = new StringBuilder();
    out.append("原任务目前仍在").append(statusLabel(task.status())).append("，无需重复恢复。\n");
    out.append(formatStatusReply(task, latestCompleted));
    return new StatusReply(out.toString().strip(), task.id(), task.goalRevision(), openableRefs);
  }

  /**
   * 针对存在未核实外部写入的受阻任务生成保护提示答复，防止盲目恢复导致重复写入。
   *
   * @param task 含有 executing/unknown 外部提案的目标任务
   * @return 带提案引用的保护答复
   */
  public StatusReply buildUnresolvedExternalReply(TaskView task) {
    List<WorkRef> refs = new ArrayList<>();
    refs.add(new TaskRef(task.id(), Math.max(1L, task.goalRevision())));
    StringBuilder out = new StringBuilder();
    out.append("当前任务存在结果尚未核实的外部操作，为避免重复写入暂不能直接继续执行：\n");
    for (ProposalSummary proposal : task.proposals()) {
      if (ProposalStatus.EXECUTING.getCode().equals(proposal.status())
          || ProposalStatus.UNKNOWN.getCode().equals(proposal.status())) {
        refs.add(new ProposalRef(proposal.id(), proposal.kind(), proposal.targetId()));
        out.append("- ")
            .append(proposal.summary())
            .append("（状态：")
            .append(proposal.status())
            .append(CLOSE_PAREN)
            .append('\n');
      }
    }
    out.append("请先在提案卡片中核实原操作结果，再决定是否继续。");
    return new StatusReply(
        out.toString().strip(), task.id(), task.goalRevision(), List.copyOf(refs));
  }

  private TaskView resolveTargetTask(List<TaskView> tasks, String targetTaskId) {
    if (targetTaskId != null && !targetTaskId.isBlank()) {
      return tasks.stream()
          .filter(task -> targetTaskId.equals(task.id()))
          .findFirst()
          .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    }
    if (tasks == null || tasks.isEmpty()) {
      return null;
    }
    for (int i = tasks.size() - 1; i >= 0; i--) {
      if (ACTIVE_STATUSES.contains(tasks.get(i).status())) {
        return tasks.get(i);
      }
    }
    for (int i = tasks.size() - 1; i >= 0; i--) {
      if (TaskStatus.BLOCKED.getCode().equals(tasks.get(i).status())) {
        return tasks.get(i);
      }
    }
    return tasks.getLast();
  }

  private ExecutionItem findLatestCompletedItem(String ownerId, String taskId) {
    ExecutionItemPage page = executionHistory.executionItems(ownerId, taskId, null);
    if (page == null || page.items() == null) {
      return null;
    }
    for (ExecutionItem item : page.items()) {
      if ("completed".equals(item.status())) {
        return item;
      }
    }
    return null;
  }

  private String formatStatusReply(TaskView task, ExecutionItem latestCompleted) {
    StringBuilder out = new StringBuilder();
    out.append("当前任务：")
        .append(previewGoal(task.goal()))
        .append("（状态：")
        .append(statusLabel(task.status()))
        .append("，目标修订 r")
        .append(task.goalRevision())
        .append("）");
    if (task.currentAction() != null && !task.currentAction().isBlank()) {
      out.append("\n当前阶段：").append(task.currentAction());
    }
    if (latestCompleted != null) {
      out.append("\n最近完成步骤：").append(latestCompleted.name());
      if (latestCompleted.outputPreview() != null && !latestCompleted.outputPreview().isBlank()) {
        out.append(" — ").append(previewGoal(latestCompleted.outputPreview()));
      }
    }
    appendDeliveriesSection(out, task.deliveries());
    appendBlockerAndProposals(out, task);
    return out.toString();
  }

  private void appendDeliveriesSection(StringBuilder out, List<DeliveryItem> deliveries) {
    if (deliveries == null || deliveries.isEmpty()) {
      return;
    }
    List<DeliveryItem> delivered = new ArrayList<>();
    List<DeliveryItem> remaining = new ArrayList<>();
    for (DeliveryItem item : deliveries) {
      if (item.isDelivered()) {
        delivered.add(item);
      } else {
        remaining.add(item);
      }
    }
    if (!delivered.isEmpty()) {
      out.append("\n已完成交付：");
      for (DeliveryItem item : delivered) {
        out.append("\n- ").append(item.label());
      }
    }
    if (!remaining.isEmpty()) {
      out.append("\n仍待完成：");
      for (DeliveryItem item : remaining) {
        out.append("\n- ")
            .append(item.label())
            .append("（")
            .append(item.status())
            .append(CLOSE_PAREN);
        if (item.reason() != null && !item.reason().isBlank()) {
          out.append("：").append(item.reason());
        }
        if (item.nextAction() != null && !item.nextAction().isBlank()) {
          out.append("，建议：").append(item.nextAction());
        }
      }
    }
  }

  private void appendBlockerAndProposals(StringBuilder out, TaskView task) {
    if (task.blocker() != null && !task.blocker().isBlank()) {
      String desc =
          TaskBlockerCode.findByCode(task.blocker())
              .map(TaskBlockerCode::getDesc)
              .orElse(task.blocker());
      out.append("\n阻塞原因：").append(desc);
    }
    List<ProposalSummary> pending =
        task.proposals().stream()
            .filter(
                p ->
                    p.goalRevision() == task.goalRevision()
                        && (ProposalStatus.PENDING.getCode().equals(p.status())
                            || ProposalStatus.UNKNOWN.getCode().equals(p.status())
                            || ProposalStatus.EXECUTING.getCode().equals(p.status())))
            .toList();
    if (!pending.isEmpty()) {
      out.append("\n待处理事项：");
      for (ProposalSummary proposal : pending) {
        out.append("\n- ")
            .append(proposal.summary())
            .append("（")
            .append(proposal.status())
            .append(CLOSE_PAREN);
      }
    }
  }

  private List<WorkRef> collectOpenableRefs(TaskView task) {
    Map<String, WorkRef> unique = new LinkedHashMap<>();
    addRef(unique, new TaskRef(task.id(), Math.max(1L, task.goalRevision())));
    for (DeliveryItem item : task.deliveries()) {
      if (item.ref() != null) {
        addRef(unique, item.ref());
      }
    }
    for (WorkspaceOutputView output : task.workspaceOutputs()) {
      addRef(
          unique,
          new OutputRef(
              task.id(),
              output.id(),
              Math.max(1, output.version()),
              output.sha256(),
              output.relativePath()));
    }
    for (ProposalSummary proposal : task.proposals()) {
      if (proposal.goalRevision() == task.goalRevision()) {
        addRef(unique, new ProposalRef(proposal.id(), proposal.kind(), proposal.targetId()));
      }
    }
    return unique.values().stream().limit(MAX_REPLY_REFS).toList();
  }

  private static void addRef(Map<String, WorkRef> unique, WorkRef ref) {
    unique.putIfAbsent(ref.refType() + ":" + ref.objectKey(), ref);
  }

  private static String statusLabel(String status) {
    if (status == null) {
      return "未知";
    }
    return switch (status) {
      case "queued" -> "排队中";
      case "running" -> "执行中";
      case "stopping" -> "停止中";
      case "waiting_confirmation" -> "等待确认";
      case "completed" -> "已完成";
      case "blocked" -> "已受阻";
      case "cancelled" -> "已取消";
      default -> status;
    };
  }

  private static String previewGoal(String raw) {
    if (raw == null || raw.isBlank()) {
      return "";
    }
    String clean = raw.replaceAll("\\s+", " ").strip();
    return clean.length() > MAX_GOAL_PREVIEW ? clean.substring(0, MAX_GOAL_PREVIEW) + "…" : clean;
  }

  /**
   * 权威只读状态答复的内部协作载荷。
   *
   * @param content 面向用户的中文事实答复正文
   * @param targetTaskId 关联说明的目标任务标识，空会话时为 null
   * @param targetGoalRevision 关联说明的目标修订号，空会话时为 null
   * @param references 供界面直接打开的相关工作对象引用列表
   */
  public record StatusReply(
      String content, String targetTaskId, Long targetGoalRevision, List<WorkRef> references) {
    public StatusReply {
      references = references == null ? List.of() : List.copyOf(references);
    }
  }
}
