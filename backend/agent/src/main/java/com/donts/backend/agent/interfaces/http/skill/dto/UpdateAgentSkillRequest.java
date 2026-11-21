package com.donts.backend.agent.interfaces.http.skill.dto;

import com.donts.backend.agent.application.skill.dto.AgentSkillFileInput;
import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;
import java.util.List;
import lombok.Getter;
import lombok.Setter;

/** 更新自定义技能的 HTTP 请求体；省略可选字段保留现值或默认规则，显式传入 null 或数组 null 元素拒绝。 */
@Getter
@Setter
public class UpdateAgentSkillRequest {
  /** 乐观锁期望修订号（必填非 null）。 */
  @JsonSetter(nulls = Nulls.FAIL)
  private Long baseRevision;

  /** 新的 SKILL.md 正文（必填非 null）。 */
  @JsonSetter(nulls = Nulls.FAIL)
  private String skillMd;

  /** 新的附带文件列表（可选；显式 null 或含 null 元素拒绝）。 */
  @JsonSetter(nulls = Nulls.FAIL, contentNulls = Nulls.FAIL)
  private List<AgentSkillFileInput> files;

  /** 可选启用状态；省略保持原启用状态，显式 null 拒绝。 */
  @JsonSetter(nulls = Nulls.FAIL)
  private Boolean enabled;
}
