package com.donts.backend.agent.application.skill;

import com.donts.backend.agent.application.skill.dto.AgentSkillFile;
import com.donts.backend.agent.application.skill.dto.AgentSkillFileInput;
import com.donts.backend.agent.application.skill.dto.AgentSkillFileSummary;
import com.donts.backend.agent.application.skill.dto.ParsedSkillDocument;
import com.donts.backend.agent.application.skill.dto.StoredAgentSkill;
import com.donts.backend.agent.application.skill.dto.UpdateAgentSkillCommand;
import com.donts.backend.agent.application.skill.port.AgentSkillStore;
import com.donts.backend.agent.application.skill.port.SkillBundleStore;
import com.donts.backend.agent.application.skill.port.SkillMarkdownParser;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.google.common.base.Utf8;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.TreeMap;
import lombok.RequiredArgsConstructor;

/**
 * 自定义技能增量更新规划器（非 Spring Bean，由 {@link AgentSkills} 持有）：
 * 负责校验增量增删清单、执行纯 SKILL.md 零 R2 快路径或读取缓存包合并打包新伴生 bundle。
 */
@RequiredArgsConstructor
final class SkillUpdatePlanner {
  /** 只读内置技能目录。 */
  private final BuiltInSkillCatalog builtIns;

  /** 用户技能持久化存储。 */
  private final AgentSkillStore store;

  /** 技能伴生压缩包存储端口。 */
  private final SkillBundleStore bundles;

  /** 技能 SKILL.md frontmatter 解析端口。 */
  private final SkillMarkdownParser markdownParser;

  /**
   * 校验增量更新输入并在数据库事务外完成零 R2 快路径校验或伴生压缩包重组上传。
   *
   * @param ownerId 可信当前账号标识
   * @param skillId 目标技能 ID
   * @param existing 当前持久化的技能快照
   * @param command 增量更新命令
   * @return 供短事务 CAS 提交使用的更新计划
   */
  UpdatePlan plan(
      String ownerId, String skillId, StoredAgentSkill existing, UpdateAgentSkillCommand command) {
    ParsedSkillDocument parsedMd =
        SkillContentValidator.validateSkillMd(command.skillMd(), markdownParser);
    Set<String> deletePaths = normalizeDeletePaths(command.fileDeletes());
    Map<String, AgentSkillFile> upserts = normalizeUpserts(command.fileUpserts(), deletePaths);

    if (builtIns.isReservedName(parsedMd.name())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    if (existing.revision() != command.baseRevision()) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    ensureUniqueRename(ownerId, skillId, existing.name(), parsedMd.name());
    ensureDeletePathsExist(existing.fileManifest(), deletePaths);

    long skillMdBytes = Utf8.encodedLength(parsedMd.skillMd());
    if (upserts.isEmpty() && deletePaths.isEmpty()) {
      validateTotalBytes(skillMdBytes, existing.fileManifest());
      return new UpdatePlan(parsedMd, false, existing.fileManifest(), null);
    }
    return planDeltaBundle(ownerId, existing, parsedMd, skillMdBytes, deletePaths, upserts);
  }

  /** 检查改名后是否与同账号其他技能冲突。 */
  void ensureUniqueRename(String ownerId, String skillId, String currentName, String targetName) {
    if (!currentName.equals(targetName)) {
      Optional<StoredAgentSkill> duplicate = store.findByName(ownerId, targetName);
      if (duplicate.isPresent() && !duplicate.get().id().equals(skillId)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
    }
  }

  private UpdatePlan planDeltaBundle(
      String ownerId,
      StoredAgentSkill existing,
      ParsedSkillDocument parsedMd,
      long skillMdBytes,
      Set<String> deletePaths,
      Map<String, AgentSkillFile> upserts) {
    Map<String, AgentSkillFile> merged = new TreeMap<>();
    if (!existing.fileManifest().isEmpty()) {
      if (!existing.hasBundle()) {
        throw new BusinessException(ErrorCode.INTERNAL_ERROR);
      }
      byte[] oldZip = bundles.read(ownerId, existing.bundleAssetId(), existing.bundleSha256());
      for (AgentSkillFile existingFile : SkillBundleArchive.unpackAttachedFiles(oldZip)) {
        merged.put(existingFile.path(), existingFile);
      }
    }
    for (String deletePath : deletePaths) {
      merged.remove(deletePath);
    }
    merged.putAll(upserts);

    if (merged.size() > SkillContentValidator.MAX_ATTACHED_FILES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    List<AgentSkillFile> nextFiles = List.copyOf(merged.values());
    List<AgentSkillFileSummary> nextManifest =
        nextFiles.stream().map(AgentSkillFile::summary).toList();
    validateTotalBytes(skillMdBytes, nextManifest);

    SkillBundleStore.StoredBundle newBundle = null;
    if (!nextFiles.isEmpty()) {
      byte[] zipBytes = SkillBundleArchive.pack(nextFiles);
      newBundle = bundles.upload(ownerId, zipBytes);
    }
    return new UpdatePlan(parsedMd, true, nextManifest, newBundle);
  }

  private static Set<String> normalizeDeletePaths(List<String> rawDeletes) {
    if (rawDeletes == null || rawDeletes.isEmpty()) {
      return Set.of();
    }
    Set<String> normalized = new LinkedHashSet<>(rawDeletes.size());
    for (String rawPath : rawDeletes) {
      if (rawPath == null) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      String clean = SkillContentValidator.validateRelativePath(rawPath);
      if (!normalized.add(clean)) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }
    return Set.copyOf(normalized);
  }

  private static Map<String, AgentSkillFile> normalizeUpserts(
      List<AgentSkillFileInput> rawUpserts, Set<String> deletePaths) {
    if (rawUpserts == null || rawUpserts.isEmpty()) {
      return Map.of();
    }
    if (rawUpserts.size() > SkillContentValidator.MAX_ATTACHED_FILES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    Map<String, AgentSkillFile> normalized = new LinkedHashMap<>(rawUpserts.size());
    for (AgentSkillFileInput input : rawUpserts) {
      AgentSkillFile file = SkillContentValidator.validateSingleAttachedFile(input);
      if (deletePaths.contains(file.path()) || normalized.put(file.path(), file) != null) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }
    return Map.copyOf(normalized);
  }

  private static void ensureDeletePathsExist(
      List<AgentSkillFileSummary> currentManifest, Set<String> deletePaths) {
    if (deletePaths.isEmpty()) {
      return;
    }
    Set<String> existingPaths = new HashSet<>(currentManifest.size());
    for (AgentSkillFileSummary entry : currentManifest) {
      existingPaths.add(entry.path());
    }
    for (String deletePath : deletePaths) {
      if (!existingPaths.contains(deletePath)) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }
  }

  private static void validateTotalBytes(long skillMdBytes, List<AgentSkillFileSummary> manifest) {
    long totalBytes = skillMdBytes;
    for (AgentSkillFileSummary entry : manifest) {
      totalBytes += entry.size();
      if (totalBytes > SkillContentValidator.MAX_TOTAL_BYTES) {
        throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
      }
    }
    if (totalBytes > SkillContentValidator.MAX_TOTAL_BYTES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
  }

  /**
   * 增量更新规划结果。
   *
   * @param parsedSkillMd 校验通过的 SKILL.md 元数据与正文
   * @param bundleChanged 本次更新是否变更了附带文件清单与伴生 bundle
   * @param manifest 目标附带文件元数据清单
   * @param newBundle 新上传的伴生 bundle 引用（快路径或 0 附带文件时为 null）
   */
  record UpdatePlan(
      ParsedSkillDocument parsedSkillMd,
      boolean bundleChanged,
      List<AgentSkillFileSummary> manifest,
      SkillBundleStore.StoredBundle newBundle) {}
}
