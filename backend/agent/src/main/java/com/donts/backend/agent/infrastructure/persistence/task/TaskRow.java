package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.codeartifact.dto.CodeArtifactSummary;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.sandbox.dto.SandboxTaskView;
import com.donts.backend.agent.application.task.dto.RubricCheck;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.common.json.JsonUtils;
import java.time.Instant;
import java.util.List;
import lombok.Getter;
import lombok.Setter;

@Getter
@Setter
public class TaskRow {
  /**
   * 持久化记录标识。
   */
  private String id;

  /**
   * 所属会话标识，用于会话串行调度与事件归属。
   */
  private String conversationId;

  /**
   * 可信账号标识，用于读取与写入的归属校验。
   */
  private String ownerId;

  /**
   * 调用方操作标识，用于同一会话内的幂等准入。
   */
  private String operationId;

  /**
   * 授权任务执行的设备会话摘要，不保存原始会话凭据。
   */
  private String sessionDigest;

  /**
   * 当前执行目标；引导或编辑后随目标修订更新。
   */
  private String goal;

  /**
   * 当前目标修订，旧执行结果不得写入新目标。
   */
  private long goalRevision;

  /**
   * 持久化状态编码，沿用任务或提案对应的状态机。
   */
  private String status;

  /**
   * 任务准入时冻结的模型标识。
   */
  private String modelId;

  /**
   * 任务准入时冻结的模型版本。
   */
  private String modelVersion;

  /**
   * 当前执行已持久化的部分输出。
   */

  /**
   * 单任务累计思考 UTF-8 字节数；65537 表示已超限并永久停止记录。
   */
  private int thinkingBytes;

  /**
   * 已完成任务的最终回答；未完成时可以为空。
   */
  private String answer;

  /**
   * 阻塞原因编码；没有阻塞原因时为空。
   */
  private String blocker;

  /**
   * 当前执行的递增隔离令牌，用于拒绝旧工作线程写入。
   */
  private long fence;

  /**
   * 所有执行累计的模型请求次数。
   */
  private int modelRequests;

  /**
   * 任务执行与外部核实累计耗时，单位毫秒。
   */
  private long activeMillis;

  /**
   * 本次执行冻结的成功历史轮数。
   */
  private int historyTurns;

  /**
   * 冻结历史时因窗口预算省略的轮数。
   */
  private int historyOmitted;

  /**
   * 任务或提案类型的持久化编码。
   */
  private String kind;

  /**
   * 历史提交类型投影；新任务使用数据库默认值，不参与执行与幂等比较。
   */
  private String requestedKind;

  /**
   * 准入时排序后的来源标识 JSON，用于核对幂等请求是否一致。
   */
  private String contextIds;

  /**
   * 最初准入的目标，用于重试时核对原操作输入。
   */
  private String originalGoal;

  /**
   * 任务当前持久化的研究计划。
   */
  private String plan;

  /**
   * 当前模型或工具活动名称；没有活动时为空。
   */
  private String currentAction;

  /**
   * 显式恢复时递增的授权预算周期。
   */
  private int budgetEpoch;

  /**
   * 任务执行与外部核实累计的工具请求次数。
   */
  private int toolCalls;

  /**
   * 冻结材料摘要的 JSON 投影，不包含正文。
   */
  private String materialsJson;

  /**
   * 最近一次完成度核验的 JSON；尚未核验时为空。
   */
  private String rubric;

  /**
   * 审批提案摘要的 JSON 投影。
   */
  private String proposalsJson;

  /**
   * 记录创建时刻。
   */
  private Instant createdAt;

  /**
   * 记录最近更新时刻。
   */
  private Instant updatedAt;

  /**
   * 仅安全沙箱元数据，不查询完整SDK状态。
   */
  private String sandboxJson;

  /**
   * 只有已发布作品的正式回执和文件摘要。
   */
  private String codeArtifactsJson;

  /** executionPolicyJson 的可信配置或持久化入口。 */
  private String executionPolicyJson;

  /** executionUsageJson 的可信配置或持久化入口。 */
  private String executionUsageJson;

  /** 本轮可见执行解释及权威达成状态。 */
  private String executionOutcome;

  /** 提交时确认的会话选择修订，缺省表示旧客户端。 */
  private Long expectedSelectionRevision;

  /** 当前已派发请求的安全身份 JSON。 */
  private String inFlightModelRequest;

  /** 当前模型响应，不拼接此前的执行说明。 */
  private String currentText;

  public TaskView view() {
    return TaskView.builder()
        .id(id)
        .conversationId(conversationId)
        .goal(goal)
        .goalRevision(goalRevision)
        .status(status)
        .modelId(modelId)
        .answer(answer)
        .currentText(currentText)
        .outcome(
            executionOutcome == null
                ? null
                : JsonUtils.fromJson(
                    executionOutcome,
                    com.donts.backend.agent.application.task.dto.AgentExecutionOutcome.class))
        .inFlightModelRequest(
            inFlightModelRequest == null
                ? null
                : JsonUtils.fromJson(
                    inFlightModelRequest,
                    com.donts.backend.agent.application.task.dto.InFlightModelRequest.class))
        .executionPolicy(
            executionPolicyJson == null
                ? null
                : JsonUtils.fromJson(
                    executionPolicyJson,
                    com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot.class))
        .executionUsage(
            executionUsageJson == null
                ? null
                : JsonUtils.fromJson(
                    executionUsageJson,
                    com.donts.backend.agent.application.task.dto.ExecutionUsageView.class))
        .blocker(blocker)
        .modelRequests(modelRequests)
        .activeMillis(activeMillis)
        .historyTurns(historyTurns)
        .historyOmitted(historyOmitted)
        .kind(kind)
        .requestedKind(requestedKind)
        .plan(plan)
        .currentAction(currentAction)
        .toolCalls(toolCalls)
        .authorization(budgetEpoch)
        .materials(
            List.of(
                JsonUtils.fromJson(
                    materialsJson == null ? "[]" : materialsJson, MaterialView[].class)))
        .rubric(rubric == null ? null : JsonUtils.fromJson(rubric, RubricCheck.class))
        .proposals(
            List.of(
                JsonUtils.fromJson(
                    proposalsJson == null ? "[]" : proposalsJson, ProposalSummary[].class)))
        .sandbox(
            sandboxJson == null ? null : JsonUtils.fromJson(sandboxJson, SandboxTaskView.class))
        .codeArtifacts(
            List.of(
                JsonUtils.fromJson(
                    codeArtifactsJson == null ? "[]" : codeArtifactsJson,
                    CodeArtifactSummary[].class)))
        .createdAt(createdAt)
        .updatedAt(updatedAt)
        .build();
  }
}
