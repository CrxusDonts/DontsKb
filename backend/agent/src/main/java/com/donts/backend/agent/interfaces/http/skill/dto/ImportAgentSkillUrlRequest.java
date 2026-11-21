package com.donts.backend.agent.interfaces.http.skill.dto;

import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;
import lombok.Getter;
import lombok.Setter;

/** 通过公开 HTTPS 链接或 GitHub 仓库导入技能的 HTTP 请求体；省略可选 skillPath，显式传入 null 拒绝。 */
@Getter
@Setter
public class ImportAgentSkillUrlRequest {
  /** GitHub 仓库地址（支持 owner/repo、tree、blob）、.zip 链接或 SKILL.md 直链（必填非 null）。 */
  @JsonSetter(nulls = Nulls.FAIL)
  private String url;

  /** 多技能仓库中指定要安装的技能目录路径（可选，单技能源可省略；显式 null 拒绝）。 */
  @JsonSetter(nulls = Nulls.FAIL)
  private String skillPath;
}
