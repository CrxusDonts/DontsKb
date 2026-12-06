package com.donts.backend.agent.application.skill;

import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnections;
import com.donts.backend.agent.application.skill.dto.AgentSkillDetail;
import com.donts.backend.agent.application.skill.dto.AgentSkillFile;
import com.donts.backend.agent.application.skill.dto.AgentSkillFileSummary;
import com.donts.backend.agent.application.skill.dto.AgentSkillSourceKind;
import com.donts.backend.agent.application.skill.dto.AgentSkillSummary;
import com.donts.backend.agent.application.skill.dto.AgentSkillUrlInspection;
import com.donts.backend.agent.application.skill.dto.CreateAgentSkillCommand;
import com.donts.backend.agent.application.skill.dto.FrozenSkill;
import com.donts.backend.agent.application.skill.dto.ParsedSkillDocument;
import com.donts.backend.agent.application.skill.dto.SkillMountTarget;
import com.donts.backend.agent.application.skill.dto.StoredAgentSkill;
import com.donts.backend.agent.application.skill.dto.UpdateAgentSkillCommand;
import com.donts.backend.agent.application.skill.port.AgentSkillStore;
import com.donts.backend.agent.application.skill.port.SkillBundleStore;
import com.donts.backend.agent.application.skill.port.SkillMarkdownParser;
import com.donts.backend.agent.application.skill.port.SkillUrlFetcher;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import jakarta.annotation.PreDestroy;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionOperations;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.util.CollectionUtils;

/** 标准 Agent Skills 管理、导入与任务运行时冻结服务。 */
@Slf4j
@Service
public class AgentSkills {
  /**
   * 单账号最多可创建的自定义技能数量。
   */
  public static final int MAX_USER_SKILLS = 50;

  /**
   * 单次任务最多可显式指定的技能数量。
   */
  public static final int MAX_TASK_PINNED_SKILLS = 5;

  /**
   * 技能 ID 最大长度。
   */
  private static final int MAX_SKILL_ID_LENGTH = 128;

  /**
   * 搜索关键字最大字符数。
   */
  private static final int MAX_QUERY_CHARS = 200;

  /**
   * 只读内置技能目录。
   */
  private final BuiltInSkillCatalog builtIns;

  /**
   * 用户技能与偏好持久化存储。
   */
  private final AgentSkillStore store;

  /**
   * 可信系统时钟。
   */
  private final Clock clock;

  /**
   * 技能压缩包私有对象存储端口。
   */
  private final SkillBundleStore bundles;

  /**
   * 持久化写入事务边界（网络抓取、归档打包与对象存储 I/O 不占用数据库事务）。
   */
  private final TransactionOperations transactions;

  /**
   * 技能 SKILL.md frontmatter 解析端口。
   */
  private final SkillMarkdownParser markdownParser;

  /**
   * 远程技能 URL 抓取与候选解析协作者。
   */
  private final SkillUrlImporter urlImporter;

  /**
   * 任务运行期技能冻结与文件访问协作者。
   */
  private final SkillRuntimeAccess runtimeAccess;

  /**
   * 自定义技能增量更新与零 R2 快路径规划器。
   */
  private final SkillUpdatePlanner updatePlanner;

  /**
   * 旧伴生 bundle 异步清理的有界虚拟线程执行器。
   */
  private final SkillBundleCleanupExecutor cleanupExecutor;

  @Autowired
  public AgentSkills(
      BuiltInSkillCatalog builtIns,
      AgentSkillStore store,
      SkillUrlFetcher urlFetcher,
      Clock clock,
      SkillBundleStore bundles,
      ObjectProvider<ToolServiceConnections> toolServicesProvider,
      ObjectProvider<PlatformTransactionManager> transactionManagerProvider,
      SkillMarkdownParser markdownParser) {
    this.builtIns = builtIns;
    this.store = store;
    this.clock = clock;
    this.bundles = Objects.requireNonNull(bundles, "SkillBundleStore is required");
    ToolServiceConnections toolServices =
        toolServicesProvider == null ? null : toolServicesProvider.getIfAvailable();
    this.transactions = toTransactionOperations(transactionManagerProvider);
    this.markdownParser = Objects.requireNonNull(markdownParser, "SkillMarkdownParser is required");
    this.urlImporter =
        new SkillUrlImporter(builtIns, store, urlFetcher, toolServices, this.markdownParser);
    this.runtimeAccess = new SkillRuntimeAccess(builtIns, store, this.bundles);
    this.updatePlanner = new SkillUpdatePlanner(builtIns, store, this.bundles, this.markdownParser);
    this.cleanupExecutor = new SkillBundleCleanupExecutor();
  }

  /** Spring 容器停机时优雅关闭旧 bundle 异步清理执行器。 */
  @PreDestroy
  public void close() {
    cleanupExecutor.close();
  }

  private static TransactionOperations toTransactionOperations(
      ObjectProvider<PlatformTransactionManager> transactionManagerProvider) {
    PlatformTransactionManager manager =
        transactionManagerProvider == null ? null : transactionManagerProvider.getIfAvailable();
    if (manager == null) {
      return TransactionOperations.withoutTransaction();
    }
    return new TransactionTemplate(manager);
  }

  /** 列出内置技能（固定序在前）与本人自定义技能（按 updatedAt DESC 在后），支持按启用状态与关键字过滤。 */
  public List<AgentSkillSummary> list(String ownerId, Boolean enabledFilter, String query) {
    String normalizedQuery = normalizeQuery(query);
    Map<String, Boolean> preferences = store.findPreferences(ownerId);
    List<AgentSkillSummary> results = new ArrayList<>();
    for (AgentSkillDetail builtIn : builtIns.all()) {
      boolean enabled = preferences.getOrDefault(builtIn.id(), true);
      AgentSkillSummary summary = builtIn.toBuilder().enabled(enabled).build().summary();
      if (matchesFilter(summary, enabledFilter, normalizedQuery)) {
        results.add(summary);
      }
    }
    for (AgentSkillSummary summary : store.listSummariesByOwner(ownerId)) {
      if (matchesFilter(summary, enabledFilter, normalizedQuery)) {
        results.add(summary);
      }
    }
    return List.copyOf(results);
  }

  /** 读取内置技能或本人自定义技能详情（单次 SQL 查询，绝不访问 R2；附带文件仅返回元数据摘要）。 */
  public AgentSkillDetail get(String ownerId, String id) {
    String skillId = normalizeSkillId(id);
    if (BuiltInSkillCatalog.isBuiltInId(skillId)) {
      AgentSkillDetail builtIn =
          builtIns.findById(skillId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
      boolean enabled = store.findPreferences(ownerId).getOrDefault(skillId, true);
      return builtIn.toBuilder().enabled(enabled).build();
    }
    StoredAgentSkill stored =
        store
            .findById(ownerId, skillId)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    return stored.detail();
  }

  /** 按相对路径按需读取内置或本人自定义技能的单个附带文件完整内容；不存在或非本人返回 404，非法路径返回 400。 */
  public AgentSkillFile getFile(String ownerId, String id, String relativePath) {
    String skillId = normalizeSkillId(id);
    String cleanPath = SkillContentValidator.validateRelativePath(relativePath);
    if (BuiltInSkillCatalog.isBuiltInId(skillId)) {
      builtIns.findById(skillId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
      return builtIns
          .findFile(skillId, cleanPath)
          .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    }
    StoredAgentSkill stored =
        store
            .findById(ownerId, skillId)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    boolean listed =
        stored.fileManifest().stream().anyMatch(entry -> entry.path().equals(cleanPath));
    if (!listed || !stored.hasBundle()) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    byte[] zipBytes = bundles.read(ownerId, stored.bundleAssetId(), stored.bundleSha256());
    return SkillBundleArchive.readAttachedSkillFile(zipBytes, cleanPath)
        .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
  }

  /** 手动创建本人自定义技能。 */
  public AgentSkillDetail create(String ownerId, CreateAgentSkillCommand command) {
    if (command == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    ParsedSkillDocument parsed =
        SkillContentValidator.validate(command.skillMd(), command.files(), markdownParser);
    boolean enabled = command.enabled() == null || command.enabled();
    return persistNewSkill(ownerId, parsed, AgentSkillSourceKind.MANUAL, null, enabled);
  }

  /** 乐观锁增量更新本人自定义技能；纯 SKILL.md 修改走零 R2 快路径，内置技能返回 400，修订号冲突返回 409。 */
  public AgentSkillDetail update(String ownerId, String id, UpdateAgentSkillCommand command) {
    if (command == null || command.baseRevision() < 1) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String skillId = normalizeSkillId(id);
    if (BuiltInSkillCatalog.isBuiltInId(skillId)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    StoredAgentSkill existing =
        store
            .findById(ownerId, skillId)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    SkillUpdatePlanner.UpdatePlan plan = updatePlanner.plan(ownerId, skillId, existing, command);

    UpdateOutcome outcome;
    try {
      outcome = transactions.execute(status -> commitSkillUpdate(ownerId, skillId, command, plan));
    } catch (RuntimeException failed) {
      if (plan.newBundle() != null) {
        discardUnreferencedSafely(ownerId, plan.newBundle().assetId());
      }
      throw failed;
    }

    String nextAssetId = plan.newBundle() == null ? null : plan.newBundle().assetId();
    if (outcome.previousBundleAssetId() != null
        && !outcome.previousBundleAssetId().equals(nextAssetId)) {
      scheduleDiscardUnreferenced(ownerId, outcome.previousBundleAssetId());
    }
    return outcome.detail();
  }

  /** 切换内置技能或本人自定义技能的启用状态。 */
  @Transactional
  public AgentSkillSummary toggleEnabled(String ownerId, String id, boolean enabled) {
    String skillId = normalizeSkillId(id);
    Instant now = clock.instant();
    if (BuiltInSkillCatalog.isBuiltInId(skillId)) {
      AgentSkillDetail builtIn =
          builtIns.findById(skillId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
      store.upsertPreference(ownerId, skillId, enabled, now);
      return builtIn.toBuilder().enabled(enabled).build().summary();
    }
    if (!store.updateEnabled(ownerId, skillId, enabled, now)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    StoredAgentSkill refreshed =
        store
            .findById(ownerId, skillId)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    return refreshed.summary();
  }

  /** 删除本人自定义技能；内置技能不可删除返回 400，旧伴生 bundle 事务提交后异步清理。 */
  public void delete(String ownerId, String id) {
    String skillId = normalizeSkillId(id);
    if (BuiltInSkillCatalog.isBuiltInId(skillId)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String deletedBundleAssetId =
        transactions.execute(
            status -> {
              if (!store.lockOwner(ownerId)) {
                throw new BusinessException(ErrorCode.NOT_FOUND);
              }
              StoredAgentSkill existing =
                  store
                      .findById(ownerId, skillId)
                      .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
              if (!store.delete(ownerId, skillId)) {
                throw new BusinessException(ErrorCode.NOT_FOUND);
              }
              return existing.bundleAssetId();
            });
    if (deletedBundleAssetId != null) {
      scheduleDiscardUnreferenced(ownerId, deletedBundleAssetId);
    }
  }

  /** 上传 .md 或 .zip 技能包导入。 */
  public AgentSkillDetail importFile(String ownerId, String filename, byte[] bytes) {
    SkillArchiveReader.ImportedSkill imported =
        SkillArchiveReader.read(filename, bytes, markdownParser);
    return persistNewSkill(
        ownerId, imported.document(), imported.sourceKind(), imported.sourceRef(), true);
  }

  /** 解析公开 HTTPS SKILL.md、.zip 或 GitHub 仓库中包含的可安装技能列表（不落库）。 */
  public AgentSkillUrlInspection inspectUrl(String ownerId, String url) {
    return urlImporter.inspectUrl(ownerId, url);
  }

  /** 从公开 HTTPS SKILL.md、.zip 或单技能 GitHub 仓库链接导入。 */
  public AgentSkillDetail importUrl(String ownerId, String url) {
    return importUrl(ownerId, url, null);
  }

  /**
   * 从公开 HTTPS SKILL.md、.zip 或 GitHub 仓库链接导入指定技能。
   *
   * @param ownerId 可信当前账号标识
   * @param url 公开技能链接或 GitHub 仓库地址（支持 owner/repo、tree、blob）
   * @param skillPath 多技能仓库中指定安装的技能相对目录（单技能源可为空）
   * @return 持久化后的技能完整详情
   */
  public AgentSkillDetail importUrl(String ownerId, String url, String skillPath) {
    // 先在事务外完成远程抓取与压缩包校验，仅在持久化阶段持账号锁开启短事务。
    SkillUrlImporter.PreparedUrlImport prepared =
        urlImporter.prepareImport(ownerId, url, skillPath);
    return persistNewSkill(
        ownerId, prepared.document(), AgentSkillSourceKind.URL, prepared.sourceRef(), true);
  }

  /** 规范化并去重任务创建请求的 skillIds（最多 5 项）。 */
  public static List<String> normalizeTaskSkillIds(List<String> rawSkillIds) {
    if (CollectionUtils.isEmpty(rawSkillIds)) {
      return List.of();
    }
    Set<String> unique = new LinkedHashSet<>();
    for (String raw : rawSkillIds) {
      if (StringUtils.isBlank(raw)) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      String trimmed = raw.strip();
      if (trimmed.length() > MAX_SKILL_ID_LENGTH) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      unique.add(trimmed);
    }
    if (unique.size() > MAX_TASK_PINNED_SKILLS) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return List.copyOf(unique);
  }

  /**
   * 为任务准入冻结可用技能集合：合并当前账号所有已启用技能 + 本次显式指定技能（pinned=true，允许显式挂载已停用技能）。
   */
  public List<FrozenSkill> freezeForTask(String ownerId, List<String> requestedSkillIds) {
    return runtimeAccess.freezeForTask(ownerId, requestedSkillIds);
  }

  /** 运行时按需读取单个技能文件；读取 SKILL.md 或缺席附带路径均不访问对象存储。 */
  public Optional<String> readRuntimeFile(String ownerId, FrozenSkill frozen, String relativePath) {
    return runtimeAccess.readRuntimeFile(ownerId, frozen, relativePath);
  }

  /** 运行时列出冻结技能的文件路径清单（SKILL.md 在前），仅查询数据库清单，不读取对象存储。 */
  public List<String> listRuntimeFiles(String ownerId, FrozenSkill frozen) {
    return runtimeAccess.listRuntimeFiles(ownerId, frozen);
  }

  /** 运行时计算冻结技能总未压缩字节数（仅使用内存内置目录或数据库 skill_md + file_manifest）。 */
  public long runtimeByteSize(String ownerId, FrozenSkill frozen) {
    return runtimeAccess.runtimeByteSize(ownerId, frozen);
  }

  /** 解析用于远端沙箱挂载的目标描述（沙箱联网时优先签发短时 R2 预签名 URL，否则内联缓存 ZIP 字节）。 */
  public Optional<SkillMountTarget> resolveSandboxMountTarget(
      String ownerId, FrozenSkill frozen, boolean allowInternet) {
    return runtimeAccess.resolveSandboxMountTarget(ownerId, frozen, allowInternet);
  }

  private UpdateOutcome commitSkillUpdate(
      String ownerId,
      String skillId,
      UpdateAgentSkillCommand command,
      SkillUpdatePlanner.UpdatePlan plan) {
    if (!store.lockOwner(ownerId)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    StoredAgentSkill current =
        store
            .findById(ownerId, skillId)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    if (current.revision() != command.baseRevision()) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    ParsedSkillDocument parsed = plan.parsedSkillMd();
    updatePlanner.ensureUniqueRename(ownerId, skillId, current.name(), parsed.name());
    Instant now = clock.instant();
    boolean nextEnabled = command.enabled() == null ? current.enabled() : command.enabled();
    List<AgentSkillFileSummary> nextManifest =
        plan.bundleChanged() ? plan.manifest() : current.fileManifest();
    String nextAssetId =
        plan.bundleChanged()
            ? (plan.newBundle() == null ? null : plan.newBundle().assetId())
            : current.bundleAssetId();
    String nextSha256 =
        plan.bundleChanged()
            ? (plan.newBundle() == null ? null : plan.newBundle().sha256())
            : current.bundleSha256();
    Integer nextSize =
        plan.bundleChanged()
            ? (plan.newBundle() == null ? null : plan.newBundle().size())
            : current.bundleSize();
    StoredAgentSkill updated =
        current.toBuilder()
            .name(parsed.name())
            .description(parsed.description())
            .skillMd(parsed.skillMd())
            .fileManifest(nextManifest)
            .bundleAssetId(nextAssetId)
            .bundleSha256(nextSha256)
            .bundleSize(nextSize)
            .enabled(nextEnabled)
            .revision(command.baseRevision() + 1)
            .updatedAt(now)
            .build();
    if (!store.update(updated, command.baseRevision())) {
      if (store.findById(ownerId, skillId).isPresent()) {
        throw new BusinessException(ErrorCode.REVISION_CONFLICT);
      }
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    String previousBundleAssetId = plan.bundleChanged() ? current.bundleAssetId() : null;
    return new UpdateOutcome(previousBundleAssetId, updated.detail());
  }

  private AgentSkillDetail persistNewSkill(
      String ownerId,
      ParsedSkillDocument parsed,
      AgentSkillSourceKind sourceKind,
      String sourceRef,
      boolean enabled) {
    if (builtIns.isReservedName(parsed.name())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    List<AgentSkillFileSummary> manifest =
        parsed.files().stream().map(AgentSkillFile::summary).toList();
    SkillBundleStore.StoredBundle bundle = null;
    if (!parsed.files().isEmpty()) {
      byte[] zipBytes = SkillBundleArchive.pack(parsed.files());
      bundle = bundles.upload(ownerId, zipBytes);
    }
    SkillBundleStore.StoredBundle uploadedBundle = bundle;
    try {
      return transactions.execute(
          status -> {
            if (!store.lockOwner(ownerId)) {
              throw new BusinessException(ErrorCode.NOT_FOUND);
            }
            if (builtIns.isReservedName(parsed.name())) {
              throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
            }
            if (store.findByName(ownerId, parsed.name()).isPresent()) {
              throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
            }
            if (store.countByOwner(ownerId) >= MAX_USER_SKILLS) {
              throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
            }
            Instant now = clock.instant();
            StoredAgentSkill toSave =
                StoredAgentSkill.builder()
                    .id(UUID.randomUUID().toString())
                    .ownerId(ownerId)
                    .name(parsed.name())
                    .description(parsed.description())
                    .skillMd(parsed.skillMd())
                    .fileManifest(manifest)
                    .bundleAssetId(uploadedBundle == null ? null : uploadedBundle.assetId())
                    .bundleSha256(uploadedBundle == null ? null : uploadedBundle.sha256())
                    .bundleSize(uploadedBundle == null ? null : uploadedBundle.size())
                    .enabled(enabled)
                    .sourceKind(sourceKind.getCode())
                    .sourceRef(sourceRef)
                    .revision(1L)
                    .createdAt(now)
                    .updatedAt(now)
                    .build();
            if (!store.insert(toSave)) {
              throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
            }
            return toSave.detail();
          });
    } catch (RuntimeException failed) {
      if (uploadedBundle != null) {
        discardUnreferencedSafely(ownerId, uploadedBundle.assetId());
      }
      throw failed;
    }
  }

  private void scheduleDiscardUnreferenced(String ownerId, String assetId) {
    cleanupExecutor.schedule(ownerId, assetId, () -> discardUnreferencedSafely(ownerId, assetId));
  }

  private void discardUnreferencedSafely(String ownerId, String assetId) {
    try {
      bundles.discardUnreferenced(ownerId, assetId);
    } catch (RuntimeException suppressed) {
      log.warn(
          "Skill bundle compensation skipped: ownerId={}, assetId={}, cause={}",
          ownerId,
          assetId,
          suppressed.getClass().getSimpleName());
    }
  }

  private static String normalizeSkillId(String raw) {
    if (StringUtils.isBlank(raw)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String trimmed = raw.strip();
    if (trimmed.length() > MAX_SKILL_ID_LENGTH) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return trimmed;
  }

  private static String normalizeQuery(String query) {
    if (StringUtils.isBlank(query)) {
      return null;
    }
    String stripped = query.strip();
    if (stripped.codePointCount(0, stripped.length()) > MAX_QUERY_CHARS) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return stripped.toLowerCase(Locale.ROOT);
  }

  private static boolean matchesFilter(
      AgentSkillSummary summary, Boolean enabledFilter, String normalizedQuery) {
    if (enabledFilter != null && summary.enabled() != enabledFilter) {
      return false;
    }
    if (normalizedQuery == null) {
      return true;
    }
    return summary.name().toLowerCase(Locale.ROOT).contains(normalizedQuery)
        || summary.description().toLowerCase(Locale.ROOT).contains(normalizedQuery);
  }

  /**
   * 技能更新事务的内部提交结果，用于在事务提交后清理已被替换的旧 bundle 资产。
   *
   * @param previousBundleAssetId 更新前技能引用的旧 bundle 资产 ID
   * @param detail 更新后的公开技能详情
   */
  private record UpdateOutcome(String previousBundleAssetId, AgentSkillDetail detail) {}
}
