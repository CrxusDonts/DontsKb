package com.donts.backend.agent.interfaces.http.skill.dto;

import com.donts.backend.agent.application.skill.dto.AgentSkillFileInput;
import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;
import java.util.List;
import lombok.Getter;
import lombok.Setter;

/** 更新自定义技能的 HTTP 请求体（支持附带文件增量增删）；省略可选字段保留现值或默认规则，显式传入 null 或数组 null 元素拒绝。 */
@Getter
@Setter
public class UpdateAgentSkillRequest {
  /** 乐观锁期望修订号（必填非 null）。 */
  @JsonSetter(nulls = Nulls.FAIL)
  private Long baseRevision;

  /** 新的 SKILL.md 正文（必填非 null）。 */
  @JsonSetter(nulls = Nulls.FAIL)
  private String skillMd;

  /** 可选启用状态；省略保持原启用状态，显式 null 拒绝。 */
  @JsonSetter(nulls = Nulls.FAIL)
  private Boolean enabled;

  /** 可选增量新增或覆盖的附带文件列表；省略表示不新增或修改，显式 null 或含 null 元素拒绝。 */
  @JsonSetter(nulls = Nulls.FAIL, contentNulls = Nulls.FAIL)
  private List<AgentSkillFileInput> fileUpserts;

  /** 可选增量删除的附带文件相对路径列表；省略表示不删除，显式 null 或含 null 元素拒绝。 */
  @JsonSetter(nulls = Nulls.FAIL, contentNulls = Nulls.FAIL)
  private List<String> fileDeletes;
}
