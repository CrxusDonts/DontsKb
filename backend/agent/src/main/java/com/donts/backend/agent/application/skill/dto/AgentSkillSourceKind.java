package com.donts.backend.agent.application.skill.dto;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonValue;
import java.util.Arrays;
import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/** Agent Skill 的来源类型稳定协议编码。 */
@Getter
@RequiredArgsConstructor
public enum AgentSkillSourceKind {
  /** 系统随包发布的只读内置技能。 */
  BUILTIN("builtin", "内置技能"),
  /** 用户在编辑器中手工创建。 */
  MANUAL("manual", "手动创建"),
  /** 用户上传单个 SKILL.md 文件导入。 */
  UPLOAD_MD("upload_md", "Markdown 导入"),
  /** 用户上传 .zip 技能包导入。 */
  UPLOAD_ZIP("upload_zip", "ZIP 导入"),
  /** 用户通过公开 HTTPS 链接导入。 */
  URL("url", "链接导入");

  /** 对外稳定协议编码。 */
  @JsonValue private final String code;

  /** 中文业务含义。 */
  private final String desc;

  @JsonCreator
  public static AgentSkillSourceKind fromCode(String value) {
    return findByCode(value)
        .orElseThrow(() -> new IllegalArgumentException("Unknown skill sourceKind: " + value));
  }

  public static Optional<AgentSkillSourceKind> findByCode(String value) {
    if (value == null) {
      return Optional.empty();
    }
    return Arrays.stream(values()).filter(item -> item.code.equals(value)).findFirst();
  }
}
