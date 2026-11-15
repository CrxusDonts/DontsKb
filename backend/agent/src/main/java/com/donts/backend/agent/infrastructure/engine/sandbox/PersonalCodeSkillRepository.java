package com.donts.backend.agent.infrastructure.engine.sandbox;

import com.donts.backend.agent.application.codeskill.CodeSkills;
import com.donts.backend.agent.application.codeskill.dto.CodeSkillView;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.skill.AgentSkill;
import io.agentscope.core.skill.repository.*;
import io.agentscope.harness.agent.skill.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import lombok.RequiredArgsConstructor;

/**
 * 单次任务绑定的本人固定技能；懒读取不信任缓存中的授权。
 */
@RequiredArgsConstructor
public final class PersonalCodeSkillRepository
    implements RuntimeContextSkillRepository, LazyResourceCapable {
  /**
   * 正文的稳定路径。
   */
  private static final String MAIN = "SKILL.md";

  /**
   * 每次加载重验撤销。
   */
  private final CodeSkills skills;

  /**
   * 可信运行身份。
   */
  private final String owner;

  /**
   * 启动时冻结的版本，后续发布不替换。
   */
  private final List<CodeSkillView> bound;

  public List<AgentSkill> getAllSkills(RuntimeContext context) {
    if (context == null || !owner.equals(context.getUserId())) {
      return List.of();
    }
    return bound.stream()
        .map(s -> skills.requireActive(owner, s.id(), s.revision()))
        .map(s -> new AgentSkill(s.name(), s.description(), content(s), Map.of(), getSource()))
        .toList();
  }

  private String content(CodeSkillView skill) {
    return "# "
        + skill.name()
        + "\n"
        + skill.description()
        + "\n固定代码作品 "
        + skill.artifact().artifactId()
        + " v"
        + skill.artifact().version()
        + "。\n只读源码位于 /home/user/workspace/skills/"
        + skill.name()
        + "/，入口 "
        + skill.entrypoint()
        + "。输出写到普通工作区，不能修改skills/或inputs/；没有联网、安装依赖或额外业务写入权限。\n输入约定：\n"
        + skill.parameters();
  }

  public SkillResources resourcesFor(String name, RuntimeContext context) {
    if (context == null || !owner.equals(context.getUserId())) {
      return SkillResources.empty();
    }
    Optional<CodeSkillView> match = bound.stream().filter(s -> s.name().equals(name)).findFirst();
    if (match.isEmpty()) {
      return SkillResources.empty();
    }
    CodeSkillView frozen = match.get();
    return new SkillResources() {
      public Optional<String> read(String path) {
        CodeSkillView current = skills.requireActive(owner, frozen.id(), frozen.revision());
        return MAIN.equals(path) ? Optional.of(content(current)) : Optional.empty();
      }

      public Optional<byte[]> readBinary(String path) {
        return read(path).map(s -> s.getBytes(StandardCharsets.UTF_8));
      }

      public List<String> list() {
        skills.requireActive(owner, frozen.id(), frozen.revision());
        return List.of(MAIN);
      }
    };
  }

  public List<AgentSkill> getAllSkills() {
    return List.of();
  }

  public AgentSkill getSkill(String name) {
    return null;
  }

  public List<String> getAllSkillNames() {
    return List.of();
  }

  public boolean save(List<AgentSkill> values, boolean force) {
    throw new UnsupportedOperationException();
  }

  public boolean delete(String name) {
    throw new UnsupportedOperationException();
  }

  public boolean skillExists(String name) {
    return false;
  }

  public AgentSkillRepositoryInfo getRepositoryInfo() {
    return new AgentSkillRepositoryInfo("dontskb-personal", "fixed-code-v1", false);
  }

  public String getSource() {
    return "dontskb-personal-code-v1";
  }

  public boolean isWriteable() {
    return false;
  }

  public void setWriteable(boolean enabled) {
    if (enabled) {
      throw new UnsupportedOperationException();
    }
  }
}
