package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.codeartifact.dto.CodeArtifactSummary;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.sandbox.dto.SandboxTaskView;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceInputAssetView;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceInputNaming;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowSource;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowView;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.asset.api.AssetMaintenanceApi;
import com.donts.backend.common.json.JsonUtils;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import lombok.Getter;
import lombok.Setter;
import org.springframework.beans.factory.ObjectProvider;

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
   * 最新有效沙箱检查点关联的临时对象标识，供应用层按批次核验存储状态。
   */
  private String sandboxTemporaryObjectId;

  /**
   * 只有已发布作品的正式回执和文件摘要。
   */
  private String codeArtifactsJson;

  /**
   * 任务挂载的本地上传输入资产标识列表 JSON。
   */
  private String inputAssetIdsJson;

  /**
   * 沙箱自动采集或主动发布的工作区产物摘要 JSON。
   */
  private String workspaceOutputsJson;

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

  /** 受理时确定的工作流目标和来源元数据。 */
  private String workflowInput;

  /** 租约保护的工作流进度。 */
  private String workflowCheckpoint;

  public DocumentWorkflowSource workflowSource() {
    return workflowInput == null
        ? null
        : JsonUtils.fromJson(workflowInput, DocumentWorkflowSource.class);
  }

  public DocumentWorkflowView workflowView() {
    DocumentWorkflowSource source = workflowSource();
    if (source == null || workflowCheckpoint == null) {
      return source == null ? null : source.target();
    }
    DocumentWorkflowCheckpoint checkpoint =
        JsonUtils.fromJson(workflowCheckpoint, DocumentWorkflowCheckpoint.class);
    return source.target().toBuilder().step(checkpoint.step()).build();
  }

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
        .workflow(workflowView())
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
        .inputAssets(List.of())
        .workspaceOutputs(
            List.of(
                JsonUtils.fromJson(
                    workspaceOutputsJson == null ? "[]" : workspaceOutputsJson,
                    WorkspaceOutputView[].class)))
        .createdAt(createdAt)
        .updatedAt(updatedAt)
        .build();
  }

  private List<String> parsedInputAssetIds() {
    if (inputAssetIdsJson == null
        || inputAssetIdsJson.isBlank()
        || "[]".equals(inputAssetIdsJson)) {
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
   * 结合跨模块核验后的有效临时对象集合投影任务视图。
   *
   * @param storedTemporaryIds 经 {@link AssetMaintenanceApi} 确认仍处于 {@code stored} 状态的临时对象集合
   * @return 带准确 {@code sandbox.resumable} 标志的任务视图
   */
  public TaskView view(Set<String> storedTemporaryIds) {
    return view(storedTemporaryIds, Map.of());
  }

  /**
   * 结合跨模块核验后的临时对象与输入资产元数据投影任务视图。
   *
   * @param storedTemporaryIds 经 {@link AssetMaintenanceApi} 确认仍处于 {@code stored} 状态的临时对象集合
   * @param ownedAssets 经 {@link AssetApi} 批量查询的账号私有输入资产映射
   * @return 带准确 {@code sandbox.resumable} 与 {@code inputAssets} 的任务视图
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
   * 批量通过可选 {@link AssetMaintenanceApi} 核验并映射同一账号下的任务集合。
   *
   * @param owner 可信账号标识
   * @param rows 待映射的任务行列表
   * @param temporaryAssets 可选的临时对象维护边界；缺省时统一判定为不可恢复
   * @return 与输入顺序一致的任务视图列表
   */
  public static List<TaskView> resolveViews(
      String owner, List<TaskRow> rows, ObjectProvider<AssetMaintenanceApi> temporaryAssets) {
    return resolveViews(owner, rows, temporaryAssets, null);
  }

  /**
   * 批量通过可选 {@link AssetMaintenanceApi} 与 {@link AssetApi} 核验并映射同一账号下的任务集合。
   *
   * @param owner 可信账号标识
   * @param rows 待映射的任务行列表
   * @param temporaryAssets 可选的临时对象维护边界；缺省时统一判定为不可恢复
   * @param ownedAssets 可选的私有资产只读查询边界；缺省时输入资产列表为空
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
   * 通过可选 {@link AssetMaintenanceApi} 核验并映射单个任务视图。
   *
   * @param row 待映射的任务行
   * @param temporaryAssets 可选的临时对象维护边界；缺省时统一判定为不可恢复
   * @return 映射后的任务视图；输入为 {@code null} 时返回 {@code null}
   */
  public static TaskView resolveView(
      TaskRow row, ObjectProvider<AssetMaintenanceApi> temporaryAssets) {
    return resolveView(row, temporaryAssets, null);
  }

  /**
   * 通过可选 {@link AssetMaintenanceApi} 与 {@link AssetApi} 核验并映射单个任务视图。
   *
   * @param row 待映射的任务行
   * @param temporaryAssets 可选的临时对象维护边界；缺省时统一判定为不可恢复
   * @param ownedAssets 可选的私有资产只读查询边界；缺省时输入资产列表为空
   * @return 映射后的任务视图；输入为 {@code null} 时返回 {@code null}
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
