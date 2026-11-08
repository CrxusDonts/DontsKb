package com.donts.backend.agent.infrastructure.engine.research;

import io.agentscope.core.skill.AgentSkill;
import io.agentscope.core.skill.repository.AgentSkillRepository;
import io.agentscope.core.skill.repository.AgentSkillRepositoryInfo;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;

public final class TrustedSkills implements AgentSkillRepository {
  /**
   * 随应用分发且不可由模型修改的知识研究技能。
   */
  private final AgentSkill research;

  public TrustedSkills() {
    // 仅从随应用分发的固定资源加载技能，缺失时失败，不读取宿主目录或动态技能。
    try (InputStream input =
        TrustedSkills.class.getResourceAsStream("/agent-skills/knowledge-research.md")) {
      if (input == null) {
        throw new IllegalStateException("Missing bundled skill");
      }
      research =
          new AgentSkill(
              "knowledge-research",
              "基于冻结的本人知识文章开展比较、核验与研究整理",
              new String(input.readAllBytes(), StandardCharsets.UTF_8),
              Map.of(),
              "dontskb-trusted-v1");
    } catch (IOException error) {
      throw new IllegalStateException(error);
    }
  }

  public AgentSkill getSkill(String name) {
    return research.getName().equals(name) ? research : null;
  }

  public List<String> getAllSkillNames() {
    return List.of(research.getName());
  }

  public List<AgentSkill> getAllSkills() {
    return List.of(research);
  }

  public boolean save(List<AgentSkill> skills, boolean force) {
    throw new UnsupportedOperationException();
  }

  public boolean delete(String name) {
    throw new UnsupportedOperationException();
  }

  public boolean skillExists(String name) {
    return research.getName().equals(name);
  }

  public AgentSkillRepositoryInfo getRepositoryInfo() {
    return new AgentSkillRepositoryInfo("bundled", "agent-skills-v1", false);
  }

  public String getSource() {
    return "dontskb-trusted-v1";
  }

  public boolean isWriteable() {
    return false;
  }

  public void setWriteable(boolean value) {
    if (value) {
      throw new UnsupportedOperationException();
    }
  }
}
