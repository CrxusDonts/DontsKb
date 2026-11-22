package com.donts.backend.agent.infrastructure.engine.skill;

import com.donts.backend.agent.application.skill.AgentSkills;
import com.donts.backend.agent.application.skill.dto.FrozenSkill;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.skill.AgentSkill;
import io.agentscope.core.skill.repository.AgentSkillRepositoryInfo;
import io.agentscope.core.skill.repository.RuntimeContextSkillRepository;
import io.agentscope.core.skill.util.MarkdownSkillParser;
import io.agentscope.harness.agent.skill.LazyResourceCapable;
import io.agentscope.harness.agent.skill.SkillResources;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Consumer;
import lombok.RequiredArgsConstructor;

/**
 * 单次任务绑定的标准 Agent Skills 仓库，普通任务与沙箱任务共用；校验可信 ownerId 并懒读取 SKILL.md 与附带文件。
 */
@RequiredArgsConstructor
public final class UserSkillRepository
    implements RuntimeContextSkillRepository, LazyResourceCapable {
  /** 标准技能仓库来源标识。 */
  public static final String SOURCE = "dontskb-agent-skills-v1";

  /** SkillLoadTool 使用的 {@code <name>_<source>} 标识符后缀。 */
  private static final String SOURCE_SUFFIX = "_" + SOURCE;

  /** 技能主文件的标准路径名。 */
  private static final String MAIN = "SKILL.md";

  /** 技能应用服务（用于按需读取内置与用户技能正文）。 */
  private final AgentSkills skills;

  /** 本次任务的可信账号标识。 */
  private final String ownerId;

  /** 任务准入时冻结的技能目录。 */
  private final List<FrozenSkill> frozen;

  /** 本次任务是否启用了沙箱环境。 */
  private final boolean sandboxEnabled;

  /** 可选技能访问通知回调（沙箱任务用于在工具访问时触发按需挂载）。 */
  private final Consumer<String> onSkillAccessed;

  public UserSkillRepository(
      AgentSkills skills, String ownerId, List<FrozenSkill> frozen, boolean sandboxEnabled) {
    this(skills, ownerId, frozen, sandboxEnabled, null);
  }

  /** 从 {@code load_skill_through_path} 的 {@code skillId}（{@code <name>_dontskb-agent-skills-v1}）解析技能名。 */
  public static Optional<String> skillNameFromId(String skillId) {
    if (skillId == null || !skillId.endsWith(SOURCE_SUFFIX)) {
      return Optional.empty();
    }
    String name = skillId.substring(0, skillId.length() - SOURCE_SUFFIX.length());
    return name.isBlank() ? Optional.empty() : Optional.of(name);
  }

  @Override
  public List<AgentSkill> getAllSkills(RuntimeContext context) {
    if (context == null || !ownerId.equals(context.getUserId())) {
      return List.of();
    }
    List<AgentSkill> result = new ArrayList<>(frozen.size());
    for (FrozenSkill item : frozen) {
      Optional<String> rawSkillMd = skills.readRuntimeFile(ownerId, item, MAIN);
      if (rawSkillMd.isEmpty()) {
        continue;
      }
      String description = item.description();
      String skillContent = appendSandboxDirectoryHint(item, extractBody(rawSkillMd.get()));
      AgentSkill skill =
          new AgentSkill(item.name(), description, skillContent, Map.of(), getSource());
      result.add(skill);
    }
    return List.copyOf(result);
  }

  @Override
  public SkillResources resourcesFor(String name, RuntimeContext context) {
    if (context == null || !ownerId.equals(context.getUserId()) || name == null) {
      return SkillResources.empty();
    }
    Optional<FrozenSkill> matched =
        frozen.stream().filter(item -> item.name().equals(name)).findFirst();
    if (matched.isEmpty()) {
      return SkillResources.empty();
    }
    FrozenSkill target = matched.get();
    return new SkillResources() {
      @Override
      public Optional<String> read(String path) {
        if (path == null || path.isBlank()) {
          return Optional.empty();
        }
        Optional<String> content = skills.readRuntimeFile(ownerId, target, path);
        if (content.isEmpty()) {
          return Optional.empty();
        }
        notifyAccessed(target.name());
        if (MAIN.equals(path)) {
          return Optional.of(appendSandboxDirectoryHint(target, content.get()));
        }
        return content;
      }

      @Override
      public Optional<byte[]> readBinary(String path) {
        return read(path).map(text -> text.getBytes(StandardCharsets.UTF_8));
      }

      @Override
      public List<String> list() {
        List<String> files = skills.listRuntimeFiles(ownerId, target);
        if (!files.isEmpty()) {
          notifyAccessed(target.name());
        }
        return files;
      }
    };
  }

  private static String extractBody(String rawSkillMd) {
    try {
      MarkdownSkillParser.ParsedMarkdown parsed = MarkdownSkillParser.parse(rawSkillMd);
      if (parsed != null && parsed.getContent() != null) {
        return parsed.getContent();
      }
    } catch (RuntimeException ignored) {
      /* 非标准 frontmatter 时保留原始全文。 */
    }
    return rawSkillMd;
  }

  private String appendSandboxDirectoryHint(FrozenSkill target, String content) {
    if (!sandboxEnabled || !target.hasFiles()) {
      return content;
    }
    return content
        + "\n\n> 沙箱只读附带文件目录：/home/user/workspace/skills/"
        + target.name()
        + "/（目录名为技能名 "
        + target.name()
        + "，不含 _dontskb-agent-skills-v1 后缀）\n";
  }

  private void notifyAccessed(String skillName) {
    if (onSkillAccessed != null) {
      onSkillAccessed.accept(skillName);
    }
  }

  @Override
  public List<AgentSkill> getAllSkills() {
    return List.of();
  }

  @Override
  public AgentSkill getSkill(String name) {
    return null;
  }

  @Override
  public List<String> getAllSkillNames() {
    return List.of();
  }

  @Override
  public boolean save(List<AgentSkill> values, boolean force) {
    throw new UnsupportedOperationException();
  }

  @Override
  public boolean delete(String name) {
    throw new UnsupportedOperationException();
  }

  @Override
  public boolean skillExists(String name) {
    return false;
  }

  @Override
  public AgentSkillRepositoryInfo getRepositoryInfo() {
    return new AgentSkillRepositoryInfo("dontskb-skills", "agent-skills-v1", false);
  }

  @Override
  public String getSource() {
    return SOURCE;
  }

  @Override
  public boolean isWriteable() {
    return false;
  }

  @Override
  public void setWriteable(boolean enabled) {
    if (enabled) {
      throw new UnsupportedOperationException();
    }
  }
}
