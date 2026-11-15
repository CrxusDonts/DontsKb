package com.donts.backend.agent.infrastructure.engine;

import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.infrastructure.engine.capture.CaptureTools;
import com.donts.backend.agent.infrastructure.engine.contentedit.EditTools;
import com.donts.backend.agent.infrastructure.engine.mcp.McpActionTools;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPromptComposer;
import com.donts.backend.agent.infrastructure.engine.research.PlanFilesystem;
import com.donts.backend.agent.infrastructure.engine.research.ResearchPlanMode;
import com.donts.backend.agent.infrastructure.engine.research.TrustedSkills;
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
import io.agentscope.core.skill.repository.AgentSkillRepository;
import io.agentscope.core.state.AgentStateStore;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import io.agentscope.harness.agent.HarnessAgent;
import io.agentscope.harness.agent.artifact.ArtifactDeliveryTarget;
import io.agentscope.harness.agent.bus.WorkspaceAsyncToolRegistry;
import io.agentscope.harness.agent.bus.WorkspaceMessageBus;
import io.agentscope.harness.agent.filesystem.remote.RemoteFilesystem;
import io.agentscope.harness.agent.filesystem.remote.store.InMemoryStore;
import io.agentscope.harness.agent.middleware.HarnessSkillMiddleware;
import io.agentscope.harness.agent.skill.runtime.ShellPathPolicy;
import java.time.Duration;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.function.Consumer;
import java.util.stream.Collectors;
import java.util.stream.Stream;

public final class HarnessFactory {
  /**
   * 框架隐式异步等待工具名，本适配层显式移除该能力。
   */
  private static final String WAIT_ASYNC = "wait_async_results";

  /**
   * 出现未授权隐式工具时的拒绝原因。
   */
  private static final String UNEXPECTED = "Unexpected implicit tools";

  private HarnessFactory() {}

  public static HarnessAgent create(Model model, AgentStateStore state) {
    // 2. 在禁用宿主能力的基础配置上装配任务工具，再校验最终目录没有隐式扩权。
    HarnessAgent agent = base(model, state, new Toolkit()).build();
    agent.getToolkit().removeTool(WAIT_ASYNC);
    if (!agent.getToolkit().getToolNames().isEmpty()) {
      agent.close();
      throw new IllegalStateException(UNEXPECTED);
    }
    return agent;
  }

  public static HarnessAgent create(
      Model model, AgentStateStore state, TaskExecutionMiddleware execution) {
    HarnessAgent agent = base(model, state, new Toolkit(), execution).middleware(execution).build();
    agent.getToolkit().removeTool(WAIT_ASYNC);
    if (!agent.getToolkit().getToolNames().isEmpty()) {
      agent.close();
      throw new IllegalStateException(UNEXPECTED);
    }
    return agent;
  }

  public static HarnessAgent agent(
      Model model, AgentStateStore state, Toolkit toolkit, TaskExecutionMiddleware execution) {
    Set<String> expected = Set.copyOf(toolkit.getToolNames());
    if (!(expected.equals(AgentToolCatalog.CORE_NAMES)
        || expected.equals(AgentToolCatalog.NAMES))) {
      throw new IllegalStateException(UNEXPECTED);
    }
    return agent(model, state, toolkit, execution, expected, AgentToolCatalog.WRITES);
  }

  public static HarnessAgent agent(
      Model model,
      AgentStateStore state,
      Toolkit toolkit,
      TaskExecutionMiddleware execution,
      Set<String> expected,
      Set<String> asks) {
    return agent(
        model, state, toolkit, execution, expected, asks, AgentPrompt.PERSONAL_AGENT_V2.text());
  }

  /** 正式任务只使用受理时冻结的能力，不从当前服务配置补充规则。 */
  public static HarnessAgent agent(
      Model model,
      AgentStateStore state,
      Toolkit toolkit,
      TaskExecutionMiddleware execution,
      CapabilitySnapshot snapshot) {
    String prompt = AgentPromptComposer.compose(snapshot);
    return agent(
        model, state, toolkit, execution, snapshot.toolNames(), snapshot.askToolNames(), prompt);
  }

  private static HarnessAgent agent(
      Model model,
      AgentStateStore state,
      Toolkit toolkit,
      TaskExecutionMiddleware execution,
      Set<String> expected,
      Set<String> asks,
      String prompt) {
    Set<String> requiredAsks = new HashSet<>(expected);
    requiredAsks.retainAll(AgentToolCatalog.WRITES);
    if (!AgentToolCatalog.ALL_NAMES.containsAll(expected)
        || !expected.equals(toolkit.getToolNames())
        || !requiredAsks.equals(asks)) {
      throw new IllegalStateException(UNEXPECTED);
    }
    Builder permissions = PermissionContextState.builder().mode(PermissionMode.DONT_ASK);
    for (String tool : expected) {
      if (asks.contains(tool)) {
        permissions.addAskRule(
            tool,
            new PermissionRule(
                tool, null, PermissionBehavior.ASK, "immutable-product-proposal-v1"));
      } else {
        permissions.addAllowRule(
            tool,
            new PermissionRule(tool, null, PermissionBehavior.ALLOW, "server-owner-tools-v2"));
      }
    }
    HarnessAgent.Builder agentBuilder = base(model, state, toolkit, execution);
    PermissionContextState permissionContext = permissions.build();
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

  public static HarnessAgent sandboxAgent(
      Model model,
      AgentStateStore state,
      Toolkit toolkit,
      TaskExecutionMiddleware execution,
      ManagedSandbox sandbox,
      ArtifactDeliveryTarget delivery) {
    return sandboxAgent(model, state, toolkit, execution, sandbox, delivery, ignored -> {});
  }

  public static HarnessAgent sandboxAgent(
      Model model,
      AgentStateStore state,
      Toolkit toolkit,
      TaskExecutionMiddleware execution,
      ManagedSandbox sandbox,
      ArtifactDeliveryTarget delivery,
      Consumer<ToolCallParam> beforeMutation) {
    return sandboxAgent(
        model, state, toolkit, execution, sandbox, delivery, beforeMutation, List.of());
  }

  public static HarnessAgent sandboxAgent(
      Model model,
      AgentStateStore state,
      Toolkit toolkit,
      TaskExecutionMiddleware execution,
      ManagedSandbox sandbox,
      ArtifactDeliveryTarget delivery,
      Consumer<ToolCallParam> beforeMutation,
      List<AgentSkillRepository> repositories) {
    HarnessSkillMiddleware skills =
        repositories.isEmpty() ? null : new HarnessSkillMiddleware(repositories, toolkit);
    HashSet<String> expected = new HashSet<>(toolkit.getToolNames());
    expected.addAll(AgentToolCatalog.SANDBOX_FILESYSTEM_NAMES);
    if (!expected.containsAll(AgentToolCatalog.CORE_NAMES)
        || !Stream.concat(AgentToolCatalog.NAMES.stream(), AgentToolCatalog.SANDBOX_NAMES.stream())
            .collect(Collectors.toSet())
            .containsAll(expected)) {
      throw new IllegalStateException(UNEXPECTED);
    }
    Set<String> asks = new HashSet<>(expected);
    asks.retainAll(AgentToolCatalog.WRITES);
    return sandboxAgent(
        model,
        state,
        toolkit,
        execution,
        sandbox,
        delivery,
        beforeMutation,
        repositories,
        expected,
        asks);
  }

  public static HarnessAgent sandboxAgent(
      Model model,
      AgentStateStore state,
      Toolkit toolkit,
      TaskExecutionMiddleware execution,
      ManagedSandbox sandbox,
      ArtifactDeliveryTarget delivery,
      Consumer<ToolCallParam> beforeMutation,
      List<AgentSkillRepository> repositories,
      Set<String> expected,
      Set<String> asks) {
    String prompt = AgentPrompt.PERSONAL_AGENT_V2.text() + "\n\n" + AgentPrompt.SANDBOX.text();
    return sandboxAgent(
        model,
        state,
        toolkit,
        execution,
        sandbox,
        delivery,
        beforeMutation,
        repositories,
        expected,
        asks,
        prompt);
  }

  public static HarnessAgent sandboxAgent(
      Model model,
      AgentStateStore state,
      Toolkit toolkit,
      TaskExecutionMiddleware execution,
      ManagedSandbox sandbox,
      ArtifactDeliveryTarget delivery,
      Consumer<ToolCallParam> beforeMutation,
      List<AgentSkillRepository> repositories,
      CapabilitySnapshot snapshot) {
    String prompt = AgentPromptComposer.compose(snapshot);
    return sandboxAgent(
        model,
        state,
        toolkit,
        execution,
        sandbox,
        delivery,
        beforeMutation,
        repositories,
        snapshot.toolNames(),
        snapshot.askToolNames(),
        prompt);
  }

  private static HarnessAgent sandboxAgent(
      Model model,
      AgentStateStore state,
      Toolkit toolkit,
      TaskExecutionMiddleware execution,
      ManagedSandbox sandbox,
      ArtifactDeliveryTarget delivery,
      Consumer<ToolCallParam> beforeMutation,
      List<AgentSkillRepository> repositories,
      Set<String> expected,
      Set<String> asks,
      String prompt) {
    HarnessSkillMiddleware skills =
        repositories.isEmpty() ? null : new HarnessSkillMiddleware(repositories, toolkit);
    Set<String> allowed =
        Stream.concat(AgentToolCatalog.ALL_NAMES.stream(), AgentToolCatalog.SANDBOX_NAMES.stream())
            .collect(Collectors.toSet());
    Set<String> actualAsks = new HashSet<>(expected);
    actualAsks.retainAll(AgentToolCatalog.WRITES);
    Set<String> beforeBuild = new HashSet<>(expected);
    beforeBuild.removeAll(AgentToolCatalog.SANDBOX_FILESYSTEM_NAMES);
    if (!allowed.containsAll(expected)
        || !actualAsks.equals(asks)
        || !beforeBuild.equals(toolkit.getToolNames())) {
      throw new IllegalStateException(UNEXPECTED);
    }
    Builder permissions = PermissionContextState.builder().mode(PermissionMode.DONT_ASK);
    for (String name : expected) {
      PermissionRule rule =
          new PermissionRule(
              name,
              null,
              asks.contains(name) ? PermissionBehavior.ASK : PermissionBehavior.ALLOW,
              "server-task-sandbox-v1");
      if (asks.contains(name)) {
        permissions.addAskRule(name, rule);
      } else {
        permissions.addAllowRule(name, rule);
      }
    }
    AdmissionSandboxFilesystem filesystem = new AdmissionSandboxFilesystem(sandbox);
    PermissionContextState context = permissions.build();
    HarnessAgent.Builder builder = base(model, state, toolkit, true, execution);
    if (skills != null) {
      builder.skillsEnabled(true).middleware(skills);
    }
    HarnessAgent agent =
        builder
            .abstractFilesystem(filesystem)
            .artifactDeliveryTarget(delivery)
            .permissionContext(context)
            .middleware(execution)
            .sysPrompt(prompt)
            .build();
    filesystem.constructed();
    agent.getToolkit().removeTool(WAIT_ASYNC);
    if (!agent.getToolkit().getToolNames().equals(expected)) {
      agent.close();
      throw new IllegalStateException(UNEXPECTED);
    }
    SandboxToolBindings.bind(agent.getToolkit(), beforeMutation, sandbox::recordFatal);
    return agent;
  }

  public static HarnessAgent research(
      Model model,
      AgentStateStore state,
      Toolkit toolkit,
      PlanFilesystem plans,
      TaskExecutionMiddleware execution) {
    // 1. 权限仅覆盖本任务工具：读取可直接执行，副作用工具停在产品审批边界。
    Builder permissions = PermissionContextState.builder().mode(PermissionMode.DONT_ASK);
    for (String tool : AgentToolCatalog.RESEARCH_NAMES) {
      permissions.addAllowRule(
          tool,
          new PermissionRule(tool, null, PermissionBehavior.ALLOW, "server-read-only-scope-v1"));
    }
    HarnessSkillMiddleware skills =
        HarnessSkillMiddleware.frozen(
            List.of(new TrustedSkills()), toolkit, null, null, null, ShellPathPolicy.noShell());
    // 2. 在禁用宿主能力的基础配置上装配任务工具，再校验最终目录没有隐式扩权。
    ResearchPlanMode planMode = ResearchPlanMode.attach(toolkit, plans);
    HarnessAgent.Builder agentBuilder = base(model, state, toolkit, execution);
    PermissionContextState permissionContext = permissions.build();
    HarnessAgent agent =
        agentBuilder
            .permissionContext(permissionContext)
            .abstractFilesystem(plans)
            .middleware(planMode)
            .skillsEnabled(true)
            .middleware(skills)
            .middleware(execution)
            .sysPrompt(AgentPrompt.RESEARCH.text())
            .build();
    agent.getToolkit().removeTool(WAIT_ASYNC);
    if (!AgentToolCatalog.RESEARCH_NAMES.containsAll(agent.getToolkit().getToolNames())) {
      agent.close();
      throw new IllegalStateException(UNEXPECTED);
    }
    return agent;
  }

  public static HarnessAgent edit(
      Model model, AgentStateStore state, Toolkit toolkit, TaskExecutionMiddleware execution) {
    // 1. 权限仅覆盖本任务工具：读取可直接执行，副作用工具停在产品审批边界。
    Builder permissions = PermissionContextState.builder().mode(PermissionMode.DONT_ASK);
    permissions.addAllowRule(
        EditTools.READ,
        new PermissionRule(EditTools.READ, null, PermissionBehavior.ALLOW, "server-owner-read-v1"));
    permissions.addAskRule(
        EditTools.PREPARE,
        new PermissionRule(
            EditTools.PREPARE, null, PermissionBehavior.ASK, "immutable-product-proposal-v1"));
    // 2. 在禁用宿主能力的基础配置上装配任务工具，再校验最终目录没有隐式扩权。
    HarnessAgent.Builder agentBuilder = base(model, state, toolkit, execution);
    PermissionContextState permissionContext = permissions.build();
    HarnessAgent agent =
        agentBuilder
            .permissionContext(permissionContext)
            .middleware(execution)
            .sysPrompt(AgentPrompt.DOCUMENT_EDIT.text())
            .build();
    agent.getToolkit().removeTool(WAIT_ASYNC);
    if (!Set.of(EditTools.READ, EditTools.PREPARE).containsAll(agent.getToolkit().getToolNames())) {
      agent.close();
      throw new IllegalStateException(UNEXPECTED);
    }
    return agent;
  }

  public static HarnessAgent collect(
      Model model, AgentStateStore state, Toolkit toolkit, TaskExecutionMiddleware execution) {
    // 1. 权限仅覆盖本任务工具：读取可直接执行，副作用工具停在产品审批边界。
    Builder permissions = PermissionContextState.builder().mode(PermissionMode.DONT_ASK);
    permissions.addAllowRule(
        CaptureTools.READ,
        new PermissionRule(
            CaptureTools.READ, null, PermissionBehavior.ALLOW, "server-owner-capture-v1"));
    permissions.addAskRule(
        CaptureTools.CREATE,
        new PermissionRule(
            CaptureTools.CREATE,
            null,
            PermissionBehavior.ASK,
            "server-capture-grant-or-proposal-v1"));
    // 2. 在禁用宿主能力的基础配置上装配任务工具，再校验最终目录没有隐式扩权。
    HarnessAgent.Builder agentBuilder = base(model, state, toolkit, execution);
    PermissionContextState permissionContext = permissions.build();
    HarnessAgent agent =
        agentBuilder
            .permissionContext(permissionContext)
            .middleware(execution)
            .sysPrompt(AgentPrompt.CAPTURE.text())
            .build();
    agent.getToolkit().removeTool(WAIT_ASYNC);
    if (!Set.of(CaptureTools.READ, CaptureTools.CREATE)
        .containsAll(agent.getToolkit().getToolNames())) {
      agent.close();
      throw new IllegalStateException(UNEXPECTED);
    }
    return agent;
  }

  public static HarnessAgent action(
      Model model, AgentStateStore state, Toolkit toolkit, TaskExecutionMiddleware execution) {
    // 1. 权限仅覆盖本任务工具：读取可直接执行，副作用工具停在产品审批边界。
    Builder permissions = PermissionContextState.builder().mode(PermissionMode.DONT_ASK);
    permissions.addAllowRule(
        McpActionTools.LIST,
        new PermissionRule(
            McpActionTools.LIST, null, PermissionBehavior.ALLOW, "server-action-directory-v1"));
    permissions.addAskRule(
        McpActionTools.PREPARE,
        new PermissionRule(
            McpActionTools.PREPARE,
            null,
            PermissionBehavior.ASK,
            "external-immutable-approval-v1"));
    // 2. 在禁用宿主能力的基础配置上装配任务工具，再校验最终目录没有隐式扩权。
    HarnessAgent.Builder agentBuilder = base(model, state, toolkit, execution);
    PermissionContextState permissionContext = permissions.build();
    HarnessAgent agent =
        agentBuilder
            .permissionContext(permissionContext)
            .middleware(execution)
            .sysPrompt(AgentPrompt.MCP_ACTION.text())
            .build();
    agent.getToolkit().removeTool(WAIT_ASYNC);
    if (!Set.of(McpActionTools.LIST, McpActionTools.PREPARE)
        .containsAll(agent.getToolkit().getToolNames())) {
      agent.close();
      throw new IllegalStateException(UNEXPECTED);
    }
    return agent;
  }

  private static HarnessAgent.Builder base(Model model, AgentStateStore state, Toolkit toolkit) {
    return base(model, state, toolkit, false, null);
  }

  private static HarnessAgent.Builder base(
      Model model, AgentStateStore state, Toolkit toolkit, TaskExecutionMiddleware execution) {
    return base(model, state, toolkit, false, execution);
  }

  private static HarnessAgent.Builder base(
      Model model,
      AgentStateStore state,
      Toolkit toolkit,
      boolean sandbox,
      TaskExecutionMiddleware execution) {
    com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining remaining =
        execution == null ? null : execution.budget();
    com.donts.backend.agent.application.model.dto.ModelExecutionOptions options =
        execution == null ? null : execution.modelOptions();
    HarnessAgent.Builder builder =
        HarnessAgent.builder()
            .name("DontsKb")
            .agentId("dontskb-personal-v1")
            .model(model)
            .stateStore(state)
            .toolkit(toolkit)
            .middleware(new ResponseLanguage())
            .middleware(new SettlementFeedback())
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
        .sysPrompt(AgentPrompt.ANSWER.text())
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
