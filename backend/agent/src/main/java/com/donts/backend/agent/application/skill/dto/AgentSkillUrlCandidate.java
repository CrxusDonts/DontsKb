package com.donts.backend.agent.application.skill.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.Builder;

/**
 * 远程链接或 GitHub 仓库解析出的单个待安装技能预览项。
 *
 * @param skillPath 技能目录相对路径（单文件或仓库根目录为 ""）
 * @param name 技能名称（来自 SKILL.md frontmatter）
 * @param description 技能简介
 * @param fileCount 附带文本与脚本文件数量
 * @param totalBytes 技能 SKILL.md 与附带文件 UTF-8 总字节数
 * @param skippedFileCount 目录内已自动忽略的非文本或不支持文件数量
 * @param alreadyInstalled 当前账号是否已安装同名自定义技能
 * @param conflictWithBuiltIn 是否与内置技能重名
 */
@Builder(toBuilder = true)
@JsonInclude(JsonInclude.Include.ALWAYS)
public record AgentSkillUrlCandidate(
    String skillPath,
    String name,
    String description,
    int fileCount,
    long totalBytes,
    int skippedFileCount,
    boolean alreadyInstalled,
    boolean conflictWithBuiltIn) {}
