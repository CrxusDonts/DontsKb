package com.donts.backend.agent.application.skill.dto;

/**
 * 从压缩包中发现并校验通过的单个技能包。
 *
 * @param skillPath 技能目录在归档根下的相对 POSIX 路径（根目录为 ""，例如 "skills/diagram-design"）
 * @param document 校验并计算摘要后的规范化技能包
 * @param skippedFileCount 该技能目录内自动忽略的非文本、隐藏或不支持扩展名文件数
 * @param totalBytes 技能 SKILL.md 与附带文件的 UTF-8 原始字节总数
 */
public record DiscoveredArchiveSkill(
    String skillPath, ParsedSkillDocument document, int skippedFileCount, long totalBytes) {}
