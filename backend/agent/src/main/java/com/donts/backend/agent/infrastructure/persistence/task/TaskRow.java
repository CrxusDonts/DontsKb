package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.material.dto.UsedSource;
import com.donts.backend.agent.application.sandbox.dto.SandboxTaskView;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceInputAssetView;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceInputNaming;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.application.schedule.dto.ScheduleTrigger;
import com.donts.backend.agent.application.task.dto.DelegatedTaskView;
import com.donts.backend.agent.application.task.dto.DocumentEditProgress;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowSource;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowView;
import com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot;
import com.donts.backend.agent.application.task.dto.ExecutionUsageView;
import com.donts.backend.agent.application.task.dto.InFlightModelRequest;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.domain.task.model.AgentTask;
import com.donts.backend.agent.domain.task.model.DeliveryItem;
import com.donts.backend.agent.domain.task.model.TaskBlockerCatalog;
import com.donts.backend.agent.domain.task.model.TaskStatus;
import com.donts.backend.agent.domain.task.service.ResearchPolicy;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.asset.api.AssetMaintenanceApi;
import com.donts.backend.common.json.JsonUtils;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import lombok.Getter;
import lombok.Setter;
import org.springframework.beans.factory.ObjectProvider;

/**
 * 任务表及关联聚合投影的 MyBatis 行映射对象，负责在持久化边界组装 AgentTask 聚合与 TaskView 公开视图。
 */
@Getter
@Setter
public class TaskRow {
  /** 空 JSON 数组常量。 */
  private static final String EMPTY_JSON_ARRAY = "[]";

  /** 持久化记录标识。 */
  private String id;

  /** 所属会话标识，用于会话串行调度与事件归属。 */
  private String conversationId;

  /** 可信账号标识，用于读取与写入的归属校验。 */
  private String ownerId;

  /** 调用方操作标识，用于同一会话内的幂等准入。 */
  private String operationId;

  /** 授权任务执行的设备会话摘要，不保存原始会话凭据。 */
  private String sessionDigest;

  /** 当前执行目标；引导或编辑后随目标修订更新。 */
  private String goal;

  /** 当前目标修订，旧执行结果不得写入新目标。 */
  private long goalRevision;

  /** 持久化状态编码。 */
  private String status;

  /** 任务准入时冻结的模型标识。 */
  private String modelId;

  /** 本任务准入时固定的模型版本名称。 */
  private String modelName;

  /** 任务准入时冻结的模型版本。 */
  private String modelVersion;

  /** 单任务累计思考 UTF-8 字节数；65537 表示已超限并永久停止记录。 */
  private int thinkingBytes;

  /** 已完成或部分交付任务的回答正文；未产出时为空。 */
  private String answer;

  /** 阻塞原因编码；没有阻塞原因时为空。 */
  private String blocker;

  /** 当前执行的递增隔离令牌，用于拒绝旧工作线程写入。 */
  private long fence;

  /** 当前活跃运行标识（仅运行中或停止中时非空）。 */
  private String currentRunId;

  /** 所有执行累计的模型请求次数。 */
  private int modelRequests;

  /** 任务执行与外部核实累计耗时，单位毫秒。 */
  private long activeMillis;

  /** 本次执行冻结的成功历史轮数。 */
  private int historyTurns;

  /** 冻结历史时因窗口预算省略的轮数。 */
  private int historyOmitted;

  /** 准入时排序后的来源标识 JSON，用于核对幂等请求是否一致。 */
  private String contextIds;

  /** 最初准入的目标，用于重试时核对原操作输入。 */
  private String originalGoal;

  /** 本次投递的计划标识，普通任务为空。 */
  private String scheduleId;

  /** 创建该计划的任务。 */
  private String scheduleCreatorTaskId;

  /** 账本中的计划触发时刻。 */
  private Instant scheduledFor;

  /** 任务当前持久化的研究计划。 */
  private String plan;

  /** 当前模型或工具活动名称；没有活动时为空。 */
  private String currentAction;

  /** 显式恢复时递增的授权预算周期。 */
  private int budgetEpoch;

  /** 任务执行与外部核实累计的工具请求次数。 */
  private int toolCalls;

  /** 冻结材料摘要的 JSON 投影，不包含正文。 */
  private String materialsJson;

  /** 本目标修订实际读取的冻结版本。 */
  private String readSourcesJson;

  /** 审批提案摘要的 JSON 投影。 */
  private String proposalsJson;

  /** 超时前本目标已涉及文章，允许明确显示尚无写入回执。 */
  private boolean timeoutDocumentContext;

  /** 本次超时前读取过文章正文。 */
  private boolean timeoutDocumentRead;

  /** 当前目标修订下逐项交付状态的 JSON 投影。 */
  private String deliveriesJson;

  /** 当前目标修订是否存在结果待核实的交付项。 */
  private boolean hasUnknownDelivery;

  /** 当前目标修订聚合出的安全派生投影。 */
  private String delegatedTasksJson;

  /** 记录创建时刻。 */
  private Instant createdAt;

  /** 记录最近更新时刻。 */
  private Instant updatedAt;

  /** 仅安全沙箱元数据，不查询完整 SDK 状态。 */
  private String sandboxJson;

  /** 最新有效沙箱检查点关联的临时对象标识，供应用层按批次核验存储状态。 */
  private String sandboxTemporaryObjectId;

  /** 任务挂载的本地上传输入资产标识列表 JSON。 */
  private String inputAssetIdsJson;

  /** 沙箱自动采集或主动发布的工作区产物摘要 JSON。 */
  private String workspaceOutputsJson;

  /** 当前预算周期的执行限额策略快照 JSON。 */
  private String executionPolicyJson;

  /** 当前预算周期的执行用量统计 JSON。 */
  private String executionUsageJson;

  /** 提交时确认的会话选择修订，缺省表示未显式指定。 */
  private Long expectedSelectionRevision;

  /** 提交时确认的会话审批模式，缺省表示未显式指定。 */
  private String expectedApprovalMode;

  /** 当前目标冻结的只读限制。 */
  private boolean readOnly;

  /** 当前已派发模型请求的安全身份 JSON。 */
  private String inFlightModelRequest;

  /** 当前尚未闭合流消息的正文。 */
  private String currentText;

  /** 当前目标修订下尚未闭合的流式消息标识。 */
  private String currentMessageId;

  /** 受理时确定的固定文档工作流目标和来源元数据 JSON。 */
  private String workflowInput;

  /** 租约保护的工作流阶段进度 JSON。 */
  private String workflowCheckpoint;

  /** 触发本任务的会话消息标识。 */
  private String triggerMessageId;

  /** 续改既有任务时的父任务标识。 */
  private String parentTaskId;

  /** 续改已完成产物或文档时的来源引用摘要 JSON。 */
  private String sourceRefJson;

  /** 用户明确要求返工时的原任务标识。 */
  private String reworkOfTaskId;

  /** 准入时确认只包含普通用户正文。 */
  private boolean queueTextOnly;

  /** 排队撤回或转交后的持久化标记。 */
  private String queueDisposition;

  /** 被用户修改重跑替代后的新任务标识。 */
  private String supersededByTaskId;

  /** 任务内已激活的技能名称列表 JSON。 */
  private String activatedSkillsJson;

  /**
   * 解析本任务已激活并持久化的技能名称不可变集合。
   *
   * @return 已激活技能名称集合，未记录时返回空集合
   */
  public Set<String> parsedActivatedSkills() {
    if (activatedSkillsJson == null
        || activatedSkillsJson.isBlank()
        || EMPTY_JSON_ARRAY.equals(activatedSkillsJson)) {
      return Set.of();
    }
    String[] parsed = JsonUtils.fromJson(activatedSkillsJson, String[].class);
    if (parsed == null || parsed.length == 0) {
      return Set.of();
    }
    Set<String> names = new HashSet<>();
    for (String item : parsed) {
      if (item != null && !item.isBlank()) {
        names.add(item.strip());
      }
    }
    return Set.copyOf(names);
  }

  public boolean canManageQueuedTask() {
    return TaskStatus.QUEUED.getCode().equals(status)
        && fence == 0
        && workflowInput == null
        && parentTaskId == null
        && sourceRefJson == null
        && reworkOfTaskId == null
        && queueDisposition == null
        && supersededByTaskId == null;
  }

  public boolean canApplyQueuedText() {
    return canManageQueuedTask() && queueTextOnly && !readOnly;
  }

  /**
   * 重建领域层任务聚合根，用于执行纯业务状态迁移与并发 CAS 校验。
   *
   * @param hasInFlightExternalAction 是否存在 executing/unknown 状态的外部写入提案
   * @param hasPendingProposals 当前目标修订是否存在待用户决断的提案
   * @return 任务聚合根实例
   */
  public AgentTask toAggregate(boolean hasInFlightExternalAction, boolean hasPendingProposals) {
    return AgentTask.builder()
        .id(id)
        .conversationId(conversationId)
        .ownerId(ownerId)
        .goalRevision(goalRevision)
        .fence(fence)
        .status(TaskStatus.fromCode(status))
        .goal(goal)
        .currentRunId(currentRunId)
        .sessionDigest(sessionDigest)
        .budgetEpoch(budgetEpoch)
        .workflowBacked(workflowInput != null && !workflowInput.isBlank())
        .hasInFlightExternalAction(hasInFlightExternalAction)
        .hasUnknownDelivery(hasUnknownDelivery)
        .hasPendingProposals(hasPendingProposals)
        .answer(answer)
        .blocker(blocker)
        .parentTaskId(parentTaskId)
        .triggerMessageId(triggerMessageId)
        .reworkOfTaskId(reworkOfTaskId)
        .supersededByTaskId(supersededByTaskId)
        .build();
  }

  /**
   * 解码固定文档工作流源对象。
   *
   * @return 文档工作流源，非工作流任务返回 null
   */
  public DocumentWorkflowSource workflowSource() {
    return workflowInput == null
        ? null
        : JsonUtils.fromJson(workflowInput, DocumentWorkflowSource.class);
  }

  /**
   * 解码公开的文档工作流进度视图。
   *
   * @return 文档工作流视图，非工作流任务返回 null
   */
  public DocumentWorkflowView workflowView() {
    DocumentWorkflowSource source = workflowSource();
    if (source == null || workflowCheckpoint == null) {
      return source == null ? null : source.target();
    }
    DocumentWorkflowCheckpoint checkpoint =
        JsonUtils.fromJson(workflowCheckpoint, DocumentWorkflowCheckpoint.class);
    return source.target().toBuilder().step(checkpoint.step()).build();
  }

  /**
   * 解码任务来源对象引用摘要（驱动界面“正在修改某版本”徽章）。
   *
   * @return 来源工作引用摘要，不存在时返回 null
   */
  public WorkRefSummary sourceRef() {
    return sourceRefJson == null || sourceRefJson.isBlank()
        ? null
        : JsonUtils.fromJson(sourceRefJson, WorkRefSummary.class);
  }

  /**
   * 将当前持久化行映射为公开任务快照（未做跨模块资产可恢复性核验）。
   *
   * @return 任务公开快照
   */
  public TaskView view() {
    InFlightModelRequest inFlight =
        inFlightModelRequest == null
            ? null
            : JsonUtils.fromJson(inFlightModelRequest, InFlightModelRequest.class);
    ExecutionPolicySnapshot policy =
        executionPolicyJson == null
            ? null
            : JsonUtils.fromJson(executionPolicyJson, ExecutionPolicySnapshot.class);
    ExecutionUsageView usage =
        executionUsageJson == null
            ? null
            : JsonUtils.fromJson(executionUsageJson, ExecutionUsageView.class);
    List<MaterialView> materials =
        List.of(
            JsonUtils.fromJson(
                materialsJson == null ? EMPTY_JSON_ARRAY : materialsJson, MaterialView[].class));
    Set<String> cited =
        readSourcesJson == null ? Set.of() : ResearchPolicy.citedMaterialIds(answer);
    List<UsedSource> usedSources =
        readSourcesJson == null || cited.isEmpty()
            ? List.of()
            : Arrays.stream(JsonUtils.fromJson(readSourcesJson, UsedSource[].class))
                .filter(source -> cited.contains(source.material().id()))
                .toList();
    List<ProposalSummary> proposals =
        List.of(
            JsonUtils.fromJson(
                proposalsJson == null ? EMPTY_JSON_ARRAY : proposalsJson, ProposalSummary[].class));
    List<DeliveryItem> deliveries =
        List.of(
            JsonUtils.fromJson(
                deliveriesJson == null ? EMPTY_JSON_ARRAY : deliveriesJson, DeliveryItem[].class));
    SandboxTaskView sandbox =
        sandboxJson == null ? null : JsonUtils.fromJson(sandboxJson, SandboxTaskView.class);
    List<WorkspaceOutputView> outputs =
        List.of(
            JsonUtils.fromJson(
                workspaceOutputsJson == null ? EMPTY_JSON_ARRAY : workspaceOutputsJson,
                WorkspaceOutputView[].class));
    List<DelegatedTaskView> delegatedTasks =
        List.of(
            JsonUtils.fromJson(
                delegatedTasksJson == null ? EMPTY_JSON_ARRAY : delegatedTasksJson,
                DelegatedTaskView[].class));
    return TaskView.builder()
        .readOnly(readOnly)
        .id(id)
        .conversationId(conversationId)
        .goal(goal)
        .goalRevision(goalRevision)
        .status(status)
        .modelId(modelId)
        .modelName(modelName)
        .answer(answer)
        .currentText(currentText)
        .workflow(workflowView())
        .inFlightModelRequest(inFlight)
        .executionPolicy(policy)
        .executionUsage(usage)
        .blocker(blocker)
        .blockerMessage(TaskBlockerCatalog.messageFor(blocker))
        .modelRequests(modelRequests)
        .activeMillis(activeMillis)
        .historyTurns(historyTurns)
        .historyOmitted(historyOmitted)
        .plan(plan)
        .currentAction(currentAction)
        .toolCalls(toolCalls)
        .authorization(budgetEpoch)
        .materials(materials)
        .usedSources(usedSources)
        .proposals(proposals)
        .editProgress(
            DocumentEditProgress.from(
                proposals, goalRevision, deliveries, timeoutDocumentContext, timeoutDocumentRead))
        .deliveries(deliveries)
        .delegatedTasks(delegatedTasks)
        .sandbox(sandbox)
        .inputAssets(List.of())
        .workspaceOutputs(outputs)
        .currentMessageId(currentMessageId)
        .scheduleTrigger(
            scheduleId == null
                ? null
                : new ScheduleTrigger(
                    scheduleId, scheduleCreatorTaskId, scheduledFor, originalGoal))
        .triggerMessageId(triggerMessageId)
        .parentTaskId(parentTaskId)
        .sourceRef(sourceRef())
        .reworkOfTaskId(reworkOfTaskId)
        .queueDisposition(queueDisposition)
        .supersededByTaskId(supersededByTaskId)
        .canManageQueuedTask(canManageQueuedTask())
        .canApplyQueuedText(canApplyQueuedText())
        .createdAt(createdAt)
        .updatedAt(updatedAt)
        .build();
  }

  private List<String> parsedInputAssetIds() {
    if (inputAssetIdsJson == null
        || inputAssetIdsJson.isBlank()
        || EMPTY_JSON_ARRAY.equals(inputAssetIdsJson)) {
      return List.of();
    }
    return List.of(JsonUtils.fromJson(inputAssetIdsJson, String[].class));
  }

  private List<WorkspaceInputAssetView> resolveInputAssets(Map<String, AssetView> ownedAssets) {
    List<String> ids = parsedInputAssetIds();
    if (ids.isEmpty() || ownedAssets == null || ownedAssets.isEmpty()) {
      return List.of();
    }
    Set<String> usedNames = new HashSet<>();
    List<WorkspaceInputAssetView> resolved = new ArrayList<>(ids.size());
    for (String assetId : ids) {
      AssetView asset = ownedAssets.get(assetId);
      if (asset == null) {
        continue;
      }
      String path = WorkspaceInputNaming.assetSandboxPath(asset.id(), asset.fileName(), usedNames);
      WorkspaceInputAssetView item =
          WorkspaceInputAssetView.builder()
              .assetId(asset.id())
              .fileName(asset.fileName())
              .contentType(asset.contentType())
              .size(asset.size())
              .sha256(asset.sha256())
              .sandboxPath(path)
              .build();
      resolved.add(item);
    }
    return List.copyOf(resolved);
  }

  /**
   * 结合跨模块核验后的临时对象与输入资产元数据投影任务视图。
   *
   * @param storedTemporaryIds 经 AssetMaintenanceApi 确认仍处于 stored 状态的临时对象集合
   * @param ownedAssets 经 AssetApi 批量查询的账号私有输入资产映射
   * @return 带准确 sandbox.resumable 与 inputAssets 的任务视图
   */
  public TaskView view(Set<String> storedTemporaryIds, Map<String, AssetView> ownedAssets) {
    TaskView base = view();
    List<WorkspaceInputAssetView> resolvedInputs = resolveInputAssets(ownedAssets);
    boolean resumable =
        base.sandbox() != null
            && sandboxTemporaryObjectId != null
            && storedTemporaryIds != null
            && storedTemporaryIds.contains(sandboxTemporaryObjectId);
    if (!resumable && resolvedInputs.isEmpty()) {
      return base;
    }
    TaskView.TaskViewBuilder builder = base.toBuilder();
    if (resumable) {
      SandboxTaskView updatedSandbox = base.sandbox().toBuilder().resumable(true).build();
      builder.sandbox(updatedSandbox);
    }
    if (!resolvedInputs.isEmpty()) {
      builder.inputAssets(resolvedInputs);
    }
    return builder.build();
  }

  /**
   * 批量通过可选 AssetMaintenanceApi 与 AssetApi 核验并映射同一账号下的任务集合。
   *
   * @param owner 可信账号标识
   * @param rows 待映射的任务行列表
   * @param temporaryAssets 可选的临时对象维护边界
   * @param ownedAssets 可选的私有资产只读查询边界
   * @return 与输入顺序一致的任务视图列表
   */
  public static List<TaskView> resolveViews(
      String owner,
      List<TaskRow> rows,
      ObjectProvider<AssetMaintenanceApi> temporaryAssets,
      ObjectProvider<AssetApi> ownedAssets) {
    if (rows == null || rows.isEmpty()) {
      return List.of();
    }
    List<String> candidateIds =
        rows.stream()
            .map(TaskRow::getSandboxTemporaryObjectId)
            .filter(id -> id != null && !id.isBlank())
            .distinct()
            .toList();
    Set<String> stored = Set.of();
    if (!candidateIds.isEmpty() && temporaryAssets != null) {
      AssetMaintenanceApi api = temporaryAssets.getIfAvailable();
      if (api != null) {
        stored = api.filterStoredTemporaryIds(owner, candidateIds);
      }
    }
    List<String> allInputAssetIds =
        rows.stream()
            .flatMap(row -> row.parsedInputAssetIds().stream())
            .filter(id -> id != null && !id.isBlank())
            .distinct()
            .toList();
    Map<String, AssetView> byId = Map.of();
    if (!allInputAssetIds.isEmpty() && ownedAssets != null) {
      AssetApi assetApi = ownedAssets.getIfAvailable();
      if (assetApi != null) {
        Map<String, AssetView> loaded = new LinkedHashMap<>();
        for (AssetView asset : assetApi.listOwned(owner, allInputAssetIds)) {
          loaded.put(asset.id(), asset);
        }
        byId = loaded;
      }
    }
    Set<String> resolved = stored;
    Map<String, AssetView> resolvedAssets = byId;
    return rows.stream().map(row -> row.view(resolved, resolvedAssets)).toList();
  }

  /**
   * 通过可选 AssetMaintenanceApi 与 AssetApi 核验并映射单个任务视图。
   *
   * @param row 待映射的任务行
   * @param temporaryAssets 可选的临时对象维护边界
   * @param ownedAssets 可选的私有资产只读查询边界
   * @return 映射后的任务视图；输入为 null 时返回 null
   */
  public static TaskView resolveView(
      TaskRow row,
      ObjectProvider<AssetMaintenanceApi> temporaryAssets,
      ObjectProvider<AssetApi> ownedAssets) {
    if (row == null) {
      return null;
    }
    return resolveViews(row.getOwnerId(), List.of(row), temporaryAssets, ownedAssets).getFirst();
  }
}
