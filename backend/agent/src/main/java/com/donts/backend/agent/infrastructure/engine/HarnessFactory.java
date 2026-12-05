package com.donts.backend.agent.infrastructure.engine;

import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.engine.context.ContextCompactionMiddleware;
import com.donts.backend.agent.infrastructure.engine.observability.LangfuseAgentMiddleware;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPromptComposer;
import com.donts.backend.agent.infrastructure.engine.sandbox.AdmissionSandboxFilesystem;
import com.donts.backend.agent.infrastructure.engine.sandbox.SandboxToolBindings;
import com.donts.backend.agent.infrastructure.sandbox.ManagedSandbox;
import io.agentscope.core.model.ExecutionConfig;
import io.agentscope.core.model.Model;
import io.agentscope.core.permission.PermissionBehavior;
import io.agentscope.core.permission.PermissionContextState;
import io.agentscope.core.permission.PermissionContextState.Builder;
import io.agentscope.core.permission.PermissionMode;
import io.agentscope.core.permission.PermissionRule;
import io.agentscope.core.state.AgentStateStore;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import io.agentscope.harness.agent.HarnessAgent;
import io.agentscope.harness.agent.bus.WorkspaceAsyncToolRegistry;
import io.agentscope.harness.agent.bus.WorkspaceMessageBus;
import io.agentscope.harness.agent.filesystem.remote.RemoteFilesystem;
import io.agentscope.harness.agent.filesystem.remote.store.InMemoryStore;
import java.time.Duration;
import java.util.HashSet;
import java.util.Objects;
import java.util.Set;
import java.util.function.Consumer;

/**
 * 唯一的 HarnessAgent 装配工厂；正式运行路径强制以准入时冻结的 CapabilitySnapshot 为准，
 * 杜绝无快照的历史扩权重载，并在构建前后双重校验无隐式工具逃逸。
 */
public final class HarnessFactory {
  /** 框架隐式异步等待工具名，本适配层显式移除该能力。 */
  private static final String WAIT_ASYNC = "wait_async_results";

  /** 框架沙箱文件系统默认注入但已收口到 execute 的冗余检索工具名集合。 */
  private static final Set<String> REMOVED_SANDBOX_TOOLS =
      Set.of("list_files", "glob_files", "grep_files");

  /** 出现未授权隐式工具或快照失配时的拒绝原因。 */
  private static final String UNEXPECTED = "Unexpected implicit tools";

  private HarnessFactory() {}

  /**
   * 构造无任何业务工具的最小基线 Harness（仅用于隔离验证与健康检查）。
   *
   * @param model 受控模型实例
   * @param state 租约隔离的状态存储
   * @return 零工具基线 HarnessAgent
   */
  public static HarnessAgent create(Model model, AgentStateStore state) {
    HarnessAgent agent = base(model, state, new Toolkit(), false, null).build();
    agent.getToolkit().removeTool(WAIT_ASYNC);
    if (!agent.getToolkit().getToolNames().isEmpty()) {
      agent.close();
      throw new IllegalStateException(UNEXPECTED);
    }
    return agent;
  }

  /**
   * 构造带任务执行中间件的零工具最小基线 Harness。
   *
   * @param model 受控模型实例
   * @param state 租约隔离的状态存储
   * @param execution 预算与记忆中间件
   * @return 零工具基线 HarnessAgent
   */
  public static HarnessAgent create(
      Model model, AgentStateStore state, TaskExecutionMiddleware execution) {
    HarnessAgent agent =
        base(model, state, new Toolkit(), false, execution).middleware(execution).build();
    agent.getToolkit().removeTool(WAIT_ASYNC);
    if (!agent.getToolkit().getToolNames().isEmpty()) {
      agent.close();
      throw new IllegalStateException(UNEXPECTED);
    }
    return agent;
  }

  /**
   * 正式非沙箱任务装配入口：严格按准入冻结的 CapabilitySnapshot 装配工具、技能与系统提示词。
   *
   * @param model 受控模型实例
   * @param state 租约隔离的状态存储
   * @param toolkit 已按快照过滤的业务工具箱
   * @param execution 预算、ACL 与轨迹中间件
   * @param snapshot 准入时冻结的能力快照
   * @return 已通过工具完整性校验的 HarnessAgent
   */
  public static HarnessAgent agent(
      Model model,
      AgentStateStore state,
      Toolkit toolkit,
      TaskExecutionMiddleware execution,
      CapabilitySnapshot snapshot) {
    return agent(model, state, toolkit, execution, null, null, snapshot);
  }

  /**
   * 正式非沙箱任务装配入口（支持最外层 Langfuse 追踪中间件与任务内 L2 上下文自动压缩）。
   *
   * @param model 受控模型实例
   * @param state 租约隔离的状态存储
   * @param toolkit 已按快照过滤的业务工具箱
   * @param execution 预算、ACL 与轨迹中间件
   * @param compaction 任务内上下文自动压缩中间件，可为空
   * @param tracing Langfuse OTel 追踪中间件，可为空
   * @param snapshot 准入时冻结的能力快照
   * @return 已通过工具完整性校验的 HarnessAgent
   */
  public static HarnessAgent agent(
      Model model,
      AgentStateStore state,
      Toolkit toolkit,
      TaskExecutionMiddleware execution,
      ContextCompactionMiddleware compaction,
      LangfuseAgentMiddleware tracing,
      CapabilitySnapshot snapshot) {
    Objects.requireNonNull(snapshot, "CapabilitySnapshot is required");
    // 1. 校验能力快照目录合法性并组合对应系统提示词（含冻结的 <available_skills> 段）。
    String prompt = AgentPromptComposer.compose(snapshot);
    Set<String> expected = snapshot.toolNames();
    if (snapshot.sandboxEnabled() || !expected.equals(toolkit.getToolNames())) {
      throw new IllegalStateException(UNEXPECTED);
    }
    // 2. 逐项构建权限上下文（正式写入走 ASK，其余受控工具走 ALLOW），构建后移除隐式工具并二次核验。
    HarnessAgent.Builder agentBuilder = base(model, state, toolkit, false, execution);
    if (tracing != null) {
      agentBuilder.middleware(tracing);
    }
    if (compaction != null) {
      agentBuilder.middleware(compaction);
    }
    PermissionContextState permissionContext = permissions(snapshot);
    HarnessAgent agent =
        agentBuilder
            .permissionContext(permissionContext)
            .middleware(execution)
            .sysPrompt(prompt)
            .build();
    agent.getToolkit().removeTool(WAIT_ASYNC);
    if (!agent.getToolkit().getToolNames().equals(expected)) {
      agent.close();
      throw new IllegalStateException(UNEXPECTED);
    }
    return agent;
  }

  /**
   * 正式沙箱任务装配入口：严格按准入冻结的 CapabilitySnapshot 挂载远端文件系统与受控工作区工具。
   *
   * @param model 受控模型实例
   * @param state 租约隔离的状态存储
   * @param toolkit 已按快照过滤的业务与工作区增强工具箱（不含 4 个文件系统工具）
   * @param execution 预算、ACL 与轨迹中间件
   * @param sandbox 按需创建的受围栏沙箱门面
   * @param beforeSandboxIo 沙箱执行前静默材料同步回调
   * @param snapshot 准入时冻结的能力快照
   * @return 已通过工具完整性校验与致命错误绑定的 HarnessAgent
   */
  public static HarnessAgent sandboxAgent(
      Model model,
      AgentStateStore state,
      Toolkit toolkit,
      TaskExecutionMiddleware execution,
      ManagedSandbox sandbox,
      Consumer<ToolCallParam> beforeSandboxIo,
      CapabilitySnapshot snapshot) {
    SandboxToolBindings.BindingConfig bindingConfig =
        SandboxToolBindings.BindingConfig.builder()
            .beforeSandboxIo(beforeSandboxIo)
            .fatal(sandbox::recordFatal)
            .checkFatal(sandbox::throwIfFailed)
            .frozenSkills(snapshot == null ? null : snapshot.skills())
            .build();
    return sandboxAgent(
        model, state, toolkit, execution, null, null, sandbox, bindingConfig, snapshot);
  }

  /**
   * 正式沙箱任务装配入口（支持最外层 Langfuse 追踪、L2 上下文自动压缩与完整工具绑定配置）。
   *
   * @param model 受控模型实例
   * @param state 租约隔离的状态存储
   * @param toolkit 已按快照过滤的业务与工作区增强工具箱（不含 4 个文件系统工具）
   * @param execution 预算、ACL 与轨迹中间件
   * @param compaction 任务内上下文自动压缩中间件，可为空
   * @param tracing Langfuse OTel 追踪中间件，可为空
   * @param sandbox 按需创建的受围栏沙箱门面
   * @param bindingConfig 沙箱工具绑定配置（图片缩放、路径兜底懒挂、静默材料同步与 OTel 耗时记录）
   * @param snapshot 准入时冻结的能力快照
   * @return 已通过工具完整性校验与致命错误绑定的 HarnessAgent
   */
  public static HarnessAgent sandboxAgent(
      Model model,
      AgentStateStore state,
      Toolkit toolkit,
      TaskExecutionMiddleware execution,
      ContextCompactionMiddleware compaction,
      LangfuseAgentMiddleware tracing,
      ManagedSandbox sandbox,
      SandboxToolBindings.BindingConfig bindingConfig,
      CapabilitySnapshot snapshot) {
    Objects.requireNonNull(snapshot, "CapabilitySnapshot is required");
    // 1. 校验能力快照并确认预装业务工具集与 4 个远端文件系统工具严格互补，无多余或缺失。
    String prompt = AgentPromptComposer.compose(snapshot);
    Set<String> expected = snapshot.toolNames();
    Set<String> beforeBuild = new HashSet<>(expected);
    beforeBuild.removeAll(AgentToolNames.SANDBOX_FILESYSTEM_NAMES);
    if (!snapshot.sandboxEnabled() || !beforeBuild.equals(toolkit.getToolNames())) {
      throw new IllegalStateException(UNEXPECTED);
    }
    // 2. 构建沙箱权限规则与远端文件系统适配，禁用一切宿主和隐式工具并移除 list/glob/grep 冗余工具。
    AdmissionSandboxFilesystem filesystem = new AdmissionSandboxFilesystem(sandbox);
    PermissionContextState context = permissions(snapshot);
    HarnessAgent.Builder builder = base(model, state, toolkit, true, execution);
    if (tracing != null) {
      builder.middleware(tracing);
    }
    if (compaction != null) {
      builder.middleware(compaction);
    }
    HarnessAgent agent =
        builder
            .abstractFilesystem(filesystem)
            .permissionContext(context)
            .middleware(execution)
            .sysPrompt(prompt)
            .build();
    filesystem.constructed();
    agent.getToolkit().removeTool(WAIT_ASYNC);
    for (String removed : REMOVED_SANDBOX_TOOLS) {
      agent.getToolkit().removeTool(removed);
    }
    if (!agent.getToolkit().getToolNames().equals(expected)) {
      agent.close();
      throw new IllegalStateException(UNEXPECTED);
    }
    // 3. 将沙箱图片缩放、有界截断、技能路径兜底与致命故障锁存绑定至 4 个核心文件系统工具调用链。
    SandboxToolBindings.BindingConfig effectiveConfig =
        bindingConfig != null
            ? bindingConfig
            : SandboxToolBindings.BindingConfig.builder()
                .fatal(sandbox::recordFatal)
                .checkFatal(sandbox::throwIfFailed)
                .frozenSkills(snapshot.skills())
                .build();
    SandboxToolBindings.bind(agent.getToolkit(), effectiveConfig);
    return agent;
  }

  /** 将已核验的快照翻译成 SDK 权限，保留产品审批与沙箱规则标识。 */
  private static PermissionContextState permissions(CapabilitySnapshot snapshot) {
    Builder permissions = PermissionContextState.builder().mode(PermissionMode.DONT_ASK);
    for (String name : snapshot.toolNames()) {
      boolean requiresApproval = snapshot.askToolNames().contains(name);
      String ruleId;
      if (snapshot.sandboxEnabled()) {
        ruleId = "server-task-sandbox-v1";
      } else {
        ruleId = requiresApproval ? "immutable-product-proposal-v1" : "server-owner-tools-v2";
      }
      PermissionBehavior behavior =
          requiresApproval ? PermissionBehavior.ASK : PermissionBehavior.ALLOW;
      PermissionRule rule = new PermissionRule(name, null, behavior, ruleId);
      if (requiresApproval) {
        permissions.addAskRule(name, rule);
      } else {
        permissions.addAllowRule(name, rule);
      }
    }
    return permissions.build();
  }

  private static HarnessAgent.Builder base(
      Model model,
      AgentStateStore state,
      Toolkit toolkit,
      boolean sandbox,
      TaskExecutionMiddleware execution) {
    ExecutionBudgetRemaining remaining = execution == null ? null : execution.budget();
    ModelExecutionOptions options = execution == null ? null : execution.modelOptions();
    HarnessAgent.Builder builder =
        HarnessAgent.builder()
            .name("DontsKb")
            .agentId("dontskb-personal-v1")
            .model(model)
            .stateStore(state)
            .toolkit(toolkit)
            .middleware(new ResponseLanguage())
            .maxIters(remaining == null ? (sandbox ? 30 : 12) : remaining.maxIterations())
            .maxRetries(1);
    ExecutionConfig modelExecution =
        ExecutionConfig.builder()
            .maxAttempts(1)
            .timeout(
                remaining == null
                    ? Duration.ofSeconds(90)
                    : options.requestDeadline(remaining.activeMillis()))
            .build();
    builder.modelExecutionConfig(modelExecution);
    PermissionContextState permissionContext =
        PermissionContextState.builder().mode(PermissionMode.DONT_ASK).build();
    if (!sandbox) {
      builder.disableFilesystemTools().disableShellTool();
    } else {
      builder.enablePendingToolRecovery(false);
      RemoteFilesystem coordination = new RemoteFilesystem(new InMemoryStore());
      builder.messageBus(new WorkspaceMessageBus(coordination, "/bus"));
      builder.asyncToolRegistry(new WorkspaceAsyncToolRegistry(coordination, "/async"));
    }
    return builder
        .permissionContext(permissionContext)
        .sysPrompt(AgentPrompt.PERSONAL_AGENT_V2.text())
        .disableWebTools()
        .disableSubagents()
        .disableDynamicSubagents()
        .disableDynamicSkills()
        .disableDefaultWorkspaceSkills()
        .skillsEnabled(false)
        .disableToolsConfig()
        .disableWorkspaceContext()
        .disableAtPathExpansion()
        .disableMemoryTools()
        .disableMemoryHooks()
        .disableTranscript()
        .disableCompaction()
        .disableToolResultEviction()
        .enableAgentTracingLog(false);
  }
}
