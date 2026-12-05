package com.donts.backend.agent.infrastructure.engine.skill;

import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.skill.AgentSkills;
import com.donts.backend.agent.application.skill.dto.FrozenSkill;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.engine.context.BoundedToolOutput;
import com.donts.backend.agent.infrastructure.sandbox.DemandSandbox;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

/**
 * 极简 Agent Skills 加载工具（{@code load_skill}）：
 * 按冻结名称按需读取 {@code SKILL.md} 或相对附带文件并返回文件清单；
 * 在沙箱任务下若技能包含附带文件，同步挂载至远端工作区并幂等持久化至 {@code agent_tasks.activated_skills}。
 */
public final class SkillToolHandler extends ToolBase {
  /** 技能主说明文档相对路径。 */
  private static final String MAIN_FILE = "SKILL.md";

  /** 技能名称入参字段名。 */
  private static final String FIELD_NAME = "name";

  /** 可选附带文件相对路径入参字段名。 */
  private static final String FIELD_PATH = "path";

  /** 沙箱技能目录前缀。 */
  private static final String SANDBOX_SKILL_PREFIX = "/home/user/workspace/skills/";

  /** 技能读取应用服务。 */
  private final AgentSkills skills;

  /** 当前运行可信租约。 */
  private final RunLease lease;

  /** 按技能名索引的任务冻结技能目录。 */
  private final Map<String, FrozenSkill> frozenByName;

  /** 当前任务是否启用沙箱模式。 */
  private final boolean sandboxEnabled;

  /** 按需沙箱门面（非沙箱任务为空，绝不隐式唤醒）。 */
  private final DemandSandbox sandbox;

  /** 任务存储端口（用于幂等持久化 activated_skills，测试可为空）。 */
  private final TaskStore taskStore;

  /** 阻塞读库与挂载所用的有界调度器。 */
  private final Scheduler blocking;

  public SkillToolHandler(
      AgentSkills skills,
      RunLease lease,
      List<FrozenSkill> frozenSkills,
      boolean sandboxEnabled,
      DemandSandbox sandbox,
      TaskStore taskStore,
      Scheduler blocking) {
    super(definition());
    this.skills = skills;
    this.lease = lease;
    this.frozenByName = indexFrozen(frozenSkills);
    this.sandboxEnabled = sandboxEnabled;
    this.sandbox = sandbox;
    this.taskStore = taskStore;
    this.blocking = blocking;
  }

  private static ToolBase.Builder definition() {
    Map<String, Object> properties = new LinkedHashMap<>();
    properties.put(
        FIELD_NAME, ToolSchemas.described(ToolSchemas.string(), "从 <available_skills> 中选择的技能名称"));
    properties.put(
        FIELD_PATH, ToolSchemas.described(ToolSchemas.string(), "可选：技能包内的相对文件路径，省略时默认读取 SKILL.md"));
    return ToolBase.builder()
        .name(AgentToolNames.LOAD_SKILL)
        .description(
            "按名称加载 <available_skills> 中已授权技能的 SKILL.md 指引或附带参考文件；沙箱任务中会自动将该技能脚本目录挂载到 /home/user/workspace/skills/<name>。")
        .inputSchema(ToolSchemas.object(properties, List.of(FIELD_NAME)))
        .readOnly(true)
        .concurrencySafe(true);
  }

  private static Map<String, FrozenSkill> indexFrozen(List<FrozenSkill> frozenSkills) {
    Map<String, FrozenSkill> index = new LinkedHashMap<>();
    if (frozenSkills != null) {
      for (FrozenSkill item : frozenSkills) {
        if (item != null && item.name() != null && !item.name().isBlank()) {
          index.put(item.name().strip(), item);
        }
      }
    }
    return Map.copyOf(index);
  }

  @Override
  public Mono<ToolResultBlock> callAsync(ToolCallParam parameter) {
    return Mono.fromCallable(() -> executeLoad(parameter)).subscribeOn(blocking);
  }

  private ToolResultBlock executeLoad(ToolCallParam parameter) {
    String callId = parameter.getToolUseBlock().getId();
    Map<String, Object> input = parameter.getInput();
    if (input == null || !(input.get(FIELD_NAME) instanceof String rawName) || rawName.isBlank()) {
      return ToolResultBlock.error("missing_skill_name: 请提供有效的技能名称 name。")
          .withIdAndName(callId, AgentToolNames.LOAD_SKILL);
    }
    String skillName = rawName.strip();
    FrozenSkill target = frozenByName.get(skillName);
    if (target == null) {
      return ToolResultBlock.error("skill_not_found: 未在当前任务授权技能中找到 " + skillName)
          .withIdAndName(callId, AgentToolNames.LOAD_SKILL);
    }
    String requestedPath = resolveSafeRelativePath(input.get(FIELD_PATH));
    if (requestedPath == null) {
      return ToolResultBlock.error("invalid_skill_path: path 必须为技能包内安全相对路径，不允许包含越级目录。")
          .withIdAndName(callId, AgentToolNames.LOAD_SKILL);
    }
    Optional<String> contentOpt = skills.readRuntimeFile(lease.ownerId(), target, requestedPath);
    if (contentOpt.isEmpty()) {
      return ToolResultBlock.error("skill_file_not_found: 技能中不存在文件 " + requestedPath)
          .withIdAndName(callId, AgentToolNames.LOAD_SKILL);
    }

    BoundedToolOutput.TextSlice slice = BoundedToolOutput.readText(contentOpt.get(), 0);
    List<String> attachedFiles = listAttachedFiles(target);

    Map<String, Object> payload = new LinkedHashMap<>();
    payload.put(FIELD_NAME, target.name());
    payload.put(FIELD_PATH, requestedPath);
    payload.put("content", slice.text());
    payload.put("files", attachedFiles);
    if (slice.truncated()) {
      payload.put("truncated", true);
      payload.put("totalChars", slice.totalChars());
      payload.put("nextOffset", slice.nextOffset());
    }
    if (sandboxEnabled && target.hasFiles()) {
      String sandboxDir = SANDBOX_SKILL_PREFIX + target.name();
      if (sandbox != null) {
        sandboxDir = sandbox.ensureSkillMounted(target.name()).orElse(sandboxDir);
      }
      if (taskStore != null) {
        taskStore.recordActivatedSkill(lease, target.name());
      }
      payload.put("sandboxDir", sandboxDir);
    }
    return ToolResultBlock.text(JsonUtils.toJson(payload))
        .withState(ToolResultState.SUCCESS)
        .withIdAndName(callId, AgentToolNames.LOAD_SKILL);
  }

  private List<String> listAttachedFiles(FrozenSkill target) {
    List<String> all = skills.listRuntimeFiles(lease.ownerId(), target);
    if (all == null || all.isEmpty()) {
      return List.of();
    }
    List<String> files = new ArrayList<>();
    for (String entry : all) {
      if (entry != null && !entry.isBlank() && !MAIN_FILE.equals(entry)) {
        files.add(entry);
      }
    }
    return List.copyOf(files);
  }

  private static String resolveSafeRelativePath(Object rawPath) {
    if (rawPath == null) {
      return MAIN_FILE;
    }
    if (!(rawPath instanceof String text)) {
      return null;
    }
    String trimmed = text.strip();
    if (trimmed.isEmpty()) {
      return MAIN_FILE;
    }
    if (trimmed.startsWith("/") || trimmed.startsWith("\\") || trimmed.contains("\\")) {
      return null;
    }
    String[] segments = trimmed.split("/");
    for (String segment : segments) {
      if (segment.isEmpty() || ".".equals(segment) || "..".equals(segment)) {
        return null;
      }
    }
    return trimmed;
  }
}
