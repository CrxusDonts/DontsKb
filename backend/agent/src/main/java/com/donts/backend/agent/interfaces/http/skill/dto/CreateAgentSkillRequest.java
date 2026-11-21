package com.donts.backend.agent.interfaces.http.skill.dto;

import com.donts.backend.agent.application.skill.dto.AgentSkillFileInput;
import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;
import java.util.List;
import lombok.Getter;
import lombok.Setter;

/** 创建自定义技能的 HTTP 请求体；省略可选字段保留默认行为，显式传入 null 或数组 null 元素拒绝。 */
@Getter
@Setter
public class CreateAgentSkillRequest {
  /** 完整 SKILL.md 正文（必填非 null）。 */
  @JsonSetter(nulls = Nulls.FAIL)
  private String skillMd;

  /** 可选附带文件列表；省略等价于空列表，显式 null 或含 null 元素拒绝。 */
  @JsonSetter(nulls = Nulls.FAIL, contentNulls = Nulls.FAIL)
  private List<AgentSkillFileInput> files;

  /** 可选初始启用状态；省略默认启用，显式 null 拒绝。 */
  @JsonSetter(nulls = Nulls.FAIL)
  private Boolean enabled;
}
