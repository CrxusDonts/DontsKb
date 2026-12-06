package com.donts.backend.agent.application.skill;

import com.donts.backend.agent.application.skill.dto.AgentSkillDetail;
import com.donts.backend.agent.application.skill.dto.AgentSkillFile;
import com.donts.backend.agent.application.skill.dto.AgentSkillFileSummary;
import com.donts.backend.agent.application.skill.dto.AgentSkillSummary;
import com.donts.backend.agent.application.skill.dto.FrozenSkill;
import com.donts.backend.agent.application.skill.dto.SkillMountTarget;
import com.donts.backend.agent.application.skill.dto.StoredAgentSkill;
import com.donts.backend.agent.application.skill.port.AgentSkillStore;
import com.donts.backend.agent.application.skill.port.SkillBundleStore;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.google.common.base.Utf8;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;

/**
 * 任务运行期技能冻结、按需文件读取、体积核算与沙箱挂载目标解析协作者（非 Spring Bean，由 {@link AgentSkills} 持有）。
 */
@RequiredArgsConstructor
final class SkillRuntimeAccess {
  /**
   * 沙箱直连拉取技能包的短时预签名有效窗口。
   */
  private static final Duration SANDBOX_PRESIGN_VALIDITY = Duration.ofSeconds(60);

  /**
   * 技能主文件名。
   */
  private static final String SKILL_MD = "SKILL.md";

  /**
   * 只读内置技能目录。
   */
  private final BuiltInSkillCatalog builtIns;

  /**
   * 用户技能与偏好持久化存储。
   */
  private final AgentSkillStore store;

  /**
   * 技能压缩包私有对象存储端口。
   */
  private final SkillBundleStore bundles;

  /**
   * 为任务准入冻结可用技能集合：合并当前账号所有已启用技能与本次显式指定技能。
   *
   * @param ownerId 可信当前账号标识
   * @param requestedSkillIds 任务显式指定的技能 ID 列表
   * @return 冻结后的不可变技能快照列表
   */
  List<FrozenSkill> freezeForTask(String ownerId, List<String> requestedSkillIds) {
    List<String> normalizedRequested = AgentSkills.normalizeTaskSkillIds(requestedSkillIds);
    Set<String> pinnedIds = new LinkedHashSet<>(normalizedRequested);
    Map<String, Boolean> preferences = store.findPreferences(ownerId);
    Map<String, FrozenSkill> merged = new LinkedHashMap<>();

    // 1. 收集所有已启用或显式挂载的内置技能。
    for (AgentSkillDetail builtIn : builtIns.all()) {
      boolean enabled = preferences.getOrDefault(builtIn.id(), true);
      boolean pinned = pinnedIds.contains(builtIn.id());
      if (enabled || pinned) {
        FrozenSkill frozen =
            FrozenSkill.builder()
                .id(builtIn.id())
                .name(builtIn.name())
                .description(builtIn.description())
                .builtin(true)
                .revision(builtIn.revision())
                .hasFiles(!builtIn.files().isEmpty())
                .pinned(pinned)
                .build();
        merged.put(builtIn.id(), frozen);
      }
    }

    // 2. 收集所有已启用或显式挂载的本人自定义技能。
    for (AgentSkillSummary summary : store.listSummariesByOwner(ownerId)) {
      boolean pinned = pinnedIds.contains(summary.id());
      if (summary.enabled() || pinned) {
        FrozenSkill frozen =
            FrozenSkill.builder()
                .id(summary.id())
                .name(summary.name())
                .description(summary.description())
                .builtin(false)
                .revision(summary.revision())
                .hasFiles(summary.fileCount() > 0)
                .pinned(pinned)
                .build();
        merged.put(summary.id(), frozen);
      }
    }

    // 3. 核验全部显式指定技能均存在且归属当前账号（防止跨账号引用或无效 ID）。
    for (String requestedId : normalizedRequested) {
      if (!merged.containsKey(requestedId)) {
        throw new BusinessException(ErrorCode.NOT_FOUND);
      }
    }
    return List.copyOf(merged.values());
  }

  /**
   * 运行时按需读取单个技能文件；读取 SKILL.md 或缺席附带路径均不访问对象存储。
   *
   * @param ownerId 可信当前账号标识
   * @param frozen 任务冻结的技能快照
   * @param relativePath 技能包内相对路径
   * @return 对应文件正文，不存在时返回空
   */
  Optional<String> readRuntimeFile(String ownerId, FrozenSkill frozen, String relativePath) {
    if (frozen == null || StringUtils.isBlank(relativePath)) {
      return Optional.empty();
    }
    if (isBuiltIn(frozen)) {
      Optional<AgentSkillDetail> builtIn = builtIns.findById(frozen.id());
      if (builtIn.isEmpty()) {
        return Optional.empty();
      }
      if (SKILL_MD.equals(relativePath)) {
        return Optional.of(builtIn.get().skillMd());
      }
      return builtIns.findFile(frozen.id(), relativePath).map(AgentSkillFile::content);
    }
    Optional<StoredAgentSkill> storedOpt = store.findById(ownerId, frozen.id());
    if (storedOpt.isEmpty()) {
      return Optional.empty();
    }
    StoredAgentSkill stored = storedOpt.get();
    if (SKILL_MD.equals(relativePath)) {
      return Optional.ofNullable(stored.skillMd());
    }
    boolean listed =
        stored.fileManifest().stream().anyMatch(entry -> entry.path().equals(relativePath));
    if (!listed || !stored.hasBundle()) {
      return Optional.empty();
    }
    byte[] zipBytes = bundles.read(ownerId, stored.bundleAssetId(), stored.bundleSha256());
    return SkillBundleArchive.readAttachedFile(zipBytes, relativePath);
  }

  /**
   * 运行时列出冻结技能的文件路径清单（SKILL.md 在前），仅查询数据库清单，不读取对象存储。
   *
   * @param ownerId 可信当前账号标识
   * @param frozen 任务冻结的技能快照
   * @return 相对路径列表
   */
  List<String> listRuntimeFiles(String ownerId, FrozenSkill frozen) {
    if (frozen == null) {
      return List.of();
    }
    if (isBuiltIn(frozen)) {
      Optional<AgentSkillDetail> builtIn = builtIns.findById(frozen.id());
      if (builtIn.isEmpty()) {
        return List.of();
      }
      List<String> paths = new ArrayList<>(1 + builtIn.get().files().size());
      paths.add(SKILL_MD);
      for (AgentSkillFileSummary file : builtIn.get().files()) {
        paths.add(file.path());
      }
      return List.copyOf(paths);
    }
    Optional<StoredAgentSkill> storedOpt = store.findById(ownerId, frozen.id());
    if (storedOpt.isEmpty()) {
      return List.of();
    }
    StoredAgentSkill stored = storedOpt.get();
    List<String> paths = new ArrayList<>(1 + stored.fileManifest().size());
    paths.add(SKILL_MD);
    for (AgentSkillFileSummary entry : stored.fileManifest()) {
      paths.add(entry.path());
    }
    return List.copyOf(paths);
  }

  /**
   * 运行时计算冻结技能总未压缩字节数（仅使用内存内置目录或数据库 skill_md 与 file_manifest）。
   *
   * @param ownerId 可信当前账号标识
   * @param frozen 任务冻结的技能快照
   * @return 总未压缩 UTF-8 字节数
   */
  long runtimeByteSize(String ownerId, FrozenSkill frozen) {
    if (frozen == null) {
      return 0L;
    }
    if (isBuiltIn(frozen)) {
      Optional<AgentSkillDetail> builtIn = builtIns.findById(frozen.id());
      if (builtIn.isEmpty()) {
        return 0L;
      }
      long total = Utf8.encodedLength(builtIn.get().skillMd());
      for (AgentSkillFileSummary file : builtIn.get().files()) {
        total += file.size();
      }
      return total;
    }
    Optional<StoredAgentSkill> storedOpt = store.findById(ownerId, frozen.id());
    if (storedOpt.isEmpty()) {
      return 0L;
    }
    StoredAgentSkill stored = storedOpt.get();
    long total = stored.skillMd() == null ? 0L : Utf8.encodedLength(stored.skillMd());
    for (AgentSkillFileSummary entry : stored.fileManifest()) {
      total += entry.size();
    }
    return total;
  }

  /**
   * 解析用于远端沙箱挂载的目标描述（权威 SKILL.md 始终直传；有伴生文件时优先签发短时预签名 URL 或内联缓存 ZIP，无伴生文件不访问 R2）。
   *
   * @param ownerId 可信当前账号标识
   * @param frozen 任务冻结的技能快照
   * @param allowInternet 沙箱是否允许联网直拉预签名地址
   * @return 沙箱挂载目标描述，技能不存在时返回空
   */
  Optional<SkillMountTarget> resolveSandboxMountTarget(
      String ownerId, FrozenSkill frozen, boolean allowInternet) {
    if (frozen == null) {
      return Optional.empty();
    }
    if (isBuiltIn(frozen)) {
      return resolveBuiltInMountTarget(frozen.id());
    }
    return resolveUserMountTarget(ownerId, frozen.id(), allowInternet);
  }

  private Optional<SkillMountTarget> resolveBuiltInMountTarget(String skillId) {
    Optional<AgentSkillDetail> builtIn = builtIns.findById(skillId);
    if (builtIn.isEmpty()) {
      return Optional.empty();
    }
    AgentSkillDetail detail = builtIn.get();
    List<AgentSkillFile> companionFiles = builtIns.filesOf(detail.id());
    if (companionFiles.isEmpty()) {
      SkillMountTarget target =
          SkillMountTarget.builder()
              .name(detail.name())
              .skillMd(detail.skillMd())
              .mountDigest(SkillMountTarget.computeMountDigest(null, detail.skillMd()))
              .build();
      return Optional.of(target);
    }
    byte[] zipBytes = SkillBundleArchive.pack(companionFiles);
    String bundleSha256 = ContentDigests.sha256(zipBytes);
    SkillMountTarget target =
        SkillMountTarget.builder()
            .name(detail.name())
            .skillMd(detail.skillMd())
            .mountDigest(SkillMountTarget.computeMountDigest(bundleSha256, detail.skillMd()))
            .bundleSha256(bundleSha256)
            .bundleSize(zipBytes.length)
            .inlineZipBytes(zipBytes)
            .build();
    return Optional.of(target);
  }

  private Optional<SkillMountTarget> resolveUserMountTarget(
      String ownerId, String skillId, boolean allowInternet) {
    Optional<StoredAgentSkill> storedOpt = store.findById(ownerId, skillId);
    if (storedOpt.isEmpty()) {
      return Optional.empty();
    }
    StoredAgentSkill stored = storedOpt.get();
    if (stored.fileManifest().isEmpty() || !stored.hasBundle()) {
      SkillMountTarget target =
          SkillMountTarget.builder()
              .name(stored.name())
              .skillMd(stored.skillMd())
              .mountDigest(SkillMountTarget.computeMountDigest(null, stored.skillMd()))
              .build();
      return Optional.of(target);
    }
    String mountDigest =
        SkillMountTarget.computeMountDigest(stored.bundleSha256(), stored.skillMd());
    if (allowInternet) {
      Optional<AssetApi.PresignedDownload> presigned =
          bundles.presignRead(ownerId, stored.bundleAssetId(), SANDBOX_PRESIGN_VALIDITY);
      if (presigned.isPresent()) {
        AssetApi.PresignedDownload download = presigned.get();
        if (!stored.bundleSha256().equalsIgnoreCase(download.sha256())) {
          throw new BusinessException(ErrorCode.INTERNAL_ERROR);
        }
        SkillMountTarget target =
            SkillMountTarget.builder()
                .name(stored.name())
                .skillMd(stored.skillMd())
                .mountDigest(mountDigest)
                .bundleAssetId(stored.bundleAssetId())
                .bundleSha256(stored.bundleSha256())
                .bundleSize(stored.bundleSize())
                .presignedUrl(download.url())
                .build();
        return Optional.of(target);
      }
    }
    byte[] zipBytes = bundles.read(ownerId, stored.bundleAssetId(), stored.bundleSha256());
    SkillMountTarget target =
        SkillMountTarget.builder()
            .name(stored.name())
            .skillMd(stored.skillMd())
            .mountDigest(mountDigest)
            .bundleAssetId(stored.bundleAssetId())
            .bundleSha256(stored.bundleSha256())
            .bundleSize(zipBytes.length)
            .inlineZipBytes(zipBytes)
            .build();
    return Optional.of(target);
  }

  private static boolean isBuiltIn(FrozenSkill frozen) {
    return frozen.builtin() || BuiltInSkillCatalog.isBuiltInId(frozen.id());
  }
}
