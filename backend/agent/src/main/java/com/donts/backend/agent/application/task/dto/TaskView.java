package com.donts.backend.agent.application.task.dto;

import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.codeartifact.dto.CodeArtifactSummary;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.sandbox.dto.SandboxTaskView;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceInputAssetView;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import java.time.Instant;
import java.util.List;
import lombok.Builder;

/**
 * 任务详情与事件共享的公开状态快照。
 *
 * @param id             任务稳定标识
 * @param conversationId 所属会话标识
 * @param goal           当前执行目标
 * @param goalRevision   目标修订号，防止旧目标结果覆盖新目标
 * @param status         当前处理状态的稳定字符串编码
 * @param modelId        固定到本次任务的模型标识
 * @param answer         已通过完成检查的回答，未完成时为 null
 * @param blocker        阻塞原因编码或说明，未阻塞时为 null
 * @param modelRequests  任务所有运行累计预留的模型请求次数
 * @param activeMillis   任务各运行与外部核实累计活跃时间，单位毫秒
 * @param historyTurns   冻结历史中实际保留的完整问答轮数
 * @param historyOmitted 因轮数或字符预算省略的历史问答轮数
 * @param kind           业务类型的稳定字符串编码
 * @param requestedKind  历史提交类型编码；新任务由数据库默认 agent，不再参与执行与幂等比较
 * @param plan           任务计划文本，尚未形成时为 null
 * @param currentAction  当前执行阶段的说明，可为空
 * @param toolCalls      任务各轮工具额度扣减与外部核实请求的累计次数
 * @param authorization  任务预算授权轮次，用于区分续跑预算
 * @param materials      当前任务冻结并记录读取进度的材料列表
 * @param proposals      任务关联的审批提案列表
 * @param sandbox        显式代码任务的安全快照，普通任务为null
 * @param codeArtifacts  正式发布的代码作品引用，不包含临时上传
 * @param inputAssets    任务挂载的本地上传输入资产元数据
 * @param workspaceOutputs 沙箱自动采集或主动发布的工作区产物清单
 * @param createdAt      创建时刻，对外采用 ISO 8601 UTC 字符串
 * @param updatedAt      最近更新时刻，对外采用 ISO 8601 UTC 字符串
 * @param currentText 当前模型响应正文，不含早前执行说明
 * @param executionPolicy executionPolicy 的值
 * @param executionUsage executionUsage 的值
 * @param outcome 本轮权威执行结果和未达成解释
 * @param messageHistory 固定快照中的已闭合消息首页
 * @param currentMessageId 当前消息标识
 * @param workflow 明确选择的工作流目标和进度
 * @param inFlightModelRequest 当前实际派发且未结束的安全模型身份
 */
@Builder(toBuilder = true)
public record TaskView(
    String id,
    String conversationId,
    String goal,
    long goalRevision,
    String status,
    String modelId,
    String answer,
    String currentText,
    String blocker,
    int modelRequests,
    long activeMillis,
    int historyTurns,
    int historyOmitted,
    String kind,
    String requestedKind,
    String plan,
    String currentAction,
    int toolCalls,
    int authorization,
    List<MaterialView> materials,
    List<ProposalSummary> proposals,
    SandboxTaskView sandbox,
    List<CodeArtifactSummary> codeArtifacts,
    List<WorkspaceInputAssetView> inputAssets,
    List<WorkspaceOutputView> workspaceOutputs,
    ExecutionPolicySnapshot executionPolicy,
    ExecutionUsageView executionUsage,
    AgentExecutionOutcome outcome,
    InFlightModelRequest inFlightModelRequest,
    StreamMessagePage messageHistory,
    String currentMessageId,
    DocumentWorkflowView workflow,
    Instant createdAt,
    Instant updatedAt) {
  public TaskView {
    codeArtifacts = codeArtifacts == null ? List.of() : List.copyOf(codeArtifacts);
    inputAssets = inputAssets == null ? List.of() : List.copyOf(inputAssets);
    workspaceOutputs = workspaceOutputs == null ? List.of() : List.copyOf(workspaceOutputs);
  }
}
