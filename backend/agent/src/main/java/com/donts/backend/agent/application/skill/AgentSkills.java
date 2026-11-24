package com.donts.backend.agent.application.skill;

import com.donts.backend.agent.application.serviceconfig.dto.ToolServiceProvider;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnection;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnections;
import com.donts.backend.agent.application.skill.dto.AgentSkillDetail;
import com.donts.backend.agent.application.skill.dto.AgentSkillFile;
import com.donts.backend.agent.application.skill.dto.AgentSkillFileSummary;
import com.donts.backend.agent.application.skill.dto.AgentSkillSourceKind;
import com.donts.backend.agent.application.skill.dto.AgentSkillSummary;
import com.donts.backend.agent.application.skill.dto.AgentSkillUrlCandidate;
import com.donts.backend.agent.application.skill.dto.AgentSkillUrlInspection;
import com.donts.backend.agent.application.skill.dto.CreateAgentSkillCommand;
import com.donts.backend.agent.application.skill.dto.DiscoveredArchiveSkill;
import com.donts.backend.agent.application.skill.dto.FrozenSkill;
import com.donts.backend.agent.application.skill.dto.ParsedSkillDocument;
import com.donts.backend.agent.application.skill.dto.SkillMountTarget;
import com.donts.backend.agent.application.skill.dto.StoredAgentSkill;
import com.donts.backend.agent.application.skill.dto.UpdateAgentSkillCommand;
import com.donts.backend.agent.application.skill.port.AgentSkillStore;
import com.donts.backend.agent.application.skill.port.SkillBundleStore;
import com.donts.backend.agent.application.skill.port.SkillMarkdownParser;
import com.donts.backend.agent.application.skill.port.SkillUrlFetcher;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionOperations;
import org.springframework.transaction.support.TransactionTemplate;

/** 标准 Agent Skills 管理、导入与任务运行时冻结服务。 */
@Slf4j
@Service
public class AgentSkills {
  /** 单账号最多可创建的自定义技能数量。 */
  public static final int MAX_USER_SKILLS = 50;

  /** 单次任务最多可显式指定的技能数量。 */
  public static final int MAX_TASK_PINNED_SKILLS = 5;

  /** 技能 ID 最大长度。 */
  private static final int MAX_SKILL_ID_LENGTH = 128;

  /** 搜索关键字最大字符数。 */
  private static final int MAX_QUERY_CHARS = 200;

  /** 沙箱直连拉取技能包的短时预签名有效窗口。 */
  private static final Duration SANDBOX_PRESIGN_VALIDITY = Duration.ofSeconds(60);

  /** 技能主文件名。 */
  private static final String SKILL_MD = "SKILL.md";

  /** 只读内置技能目录。 */
  private final BuiltInSkillCatalog builtIns;

  /** 用户技能与偏好持久化存储。 */
  private final AgentSkillStore store;

  /** 受 SSRF 防护的公开链接抓取器。 */
  private final SkillUrlFetcher urlFetcher;

  /** 可信系统时钟。 */
  private final Clock clock;

  /** 技能压缩包私有对象存储端口。 */
  private final SkillBundleStore bundles;

  /** 可选工具服务配置（用于解析已启用的出站代理）。 */
  private final ToolServiceConnections toolServices;

  /** 持久化写入事务边界（网络抓取、归档打包与对象存储 I/O 不占用数据库事务）。 */
  private final TransactionOperations transactions;

  /** 技能 SKILL.md frontmatter 解析端口。 */
  private final SkillMarkdownParser markdownParser;

  public AgentSkills(
      BuiltInSkillCatalog builtIns,
      AgentSkillStore store,
      SkillUrlFetcher urlFetcher,
      Clock clock,
      SkillBundleStore bundles,
      SkillMarkdownParser markdownParser) {
    this(
        builtIns,
        store,
        urlFetcher,
        clock,
        bundles,
        null,
        TransactionOperations.withoutTransaction(),
        markdownParser);
  }

  public AgentSkills(
      BuiltInSkillCatalog builtIns,
      AgentSkillStore store,
      SkillUrlFetcher urlFetcher,
      Clock clock,
      SkillBundleStore bundles,
      ToolServiceConnections toolServices,
      SkillMarkdownParser markdownParser) {
    this(
        builtIns,
        store,
        urlFetcher,
        clock,
        bundles,
        toolServices,
        TransactionOperations.withoutTransaction(),
        markdownParser);
  }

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
    this(
        builtIns,
        store,
        urlFetcher,
        clock,
        bundles,
        toolServicesProvider == null ? null : toolServicesProvider.getIfAvailable(),
        toTransactionOperations(transactionManagerProvider),
        markdownParser);
  }

  private AgentSkills(
      BuiltInSkillCatalog builtIns,
      AgentSkillStore store,
      SkillUrlFetcher urlFetcher,
      Clock clock,
      SkillBundleStore bundles,
      ToolServiceConnections toolServices,
      TransactionOperations transactions,
      SkillMarkdownParser markdownParser) {
    this.builtIns = builtIns;
    this.store = store;
    this.urlFetcher = urlFetcher;
    this.clock = clock;
    this.bundles = Objects.requireNonNull(bundles, "SkillBundleStore is required");
    this.toolServices = toolServices;
    this.transactions =
        transactions == null ? TransactionOperations.withoutTransaction() : transactions;
    this.markdownParser = Objects.requireNonNull(markdownParser, "SkillMarkdownParser is required");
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

  /** 读取内置技能或本人自定义技能完整详情；非本人或不存在返回 404。 */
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
    if (stored.fileManifest().isEmpty()) {
      return stored.detail(List.of());
    }
    byte[] zipBytes = bundles.read(ownerId, stored.bundleAssetId(), stored.bundleSha256());
    List<AgentSkillFile> files = SkillBundleArchive.unpackAttachedFiles(zipBytes);
    return stored.detail(files);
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

  /** 乐观锁更新本人自定义技能；内置技能返回 400，修订号冲突返回 409 REVISION_CONFLICT。 */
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
    ParsedSkillDocument parsed =
        SkillContentValidator.validate(command.skillMd(), command.files(), markdownParser);
    if (builtIns.isReservedName(parsed.name())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    if (!existing.name().equals(parsed.name())) {
      Optional<StoredAgentSkill> duplicate = store.findByName(ownerId, parsed.name());
      if (duplicate.isPresent() && !duplicate.get().id().equals(skillId)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
    }
    byte[] zipBytes = SkillBundleArchive.pack(parsed.skillMd(), parsed.files());
    SkillBundleStore.StoredBundle newBundle = bundles.upload(ownerId, zipBytes);
    List<AgentSkillFileSummary> manifest =
        parsed.files().stream().map(AgentSkillFile::summary).toList();
    UpdateOutcome outcome;
    try {
      outcome =
          transactions.execute(
              status -> {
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
                if (!current.name().equals(parsed.name())) {
                  Optional<StoredAgentSkill> duplicate = store.findByName(ownerId, parsed.name());
                  if (duplicate.isPresent() && !duplicate.get().id().equals(skillId)) {
                    throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
                  }
                }
                Instant now = clock.instant();
                boolean nextEnabled =
                    command.enabled() == null ? current.enabled() : command.enabled();
                StoredAgentSkill updated =
                    current.toBuilder()
                        .name(parsed.name())
                        .description(parsed.description())
                        .skillMd(parsed.skillMd())
                        .fileManifest(manifest)
                        .bundleAssetId(newBundle.assetId())
                        .bundleSha256(newBundle.sha256())
                        .bundleSize(newBundle.size())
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
                return new UpdateOutcome(current.bundleAssetId(), updated.detail(parsed.files()));
              });
    } catch (RuntimeException failed) {
      discardUnreferencedSafely(ownerId, newBundle.assetId());
      throw failed;
    }
    if (outcome.previousBundleAssetId() != null
        && !outcome.previousBundleAssetId().equals(newBundle.assetId())) {
      discardUnreferencedSafely(ownerId, outcome.previousBundleAssetId());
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

  /** 删除本人自定义技能；内置技能不可删除返回 400。 */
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
      discardUnreferencedSafely(ownerId, deletedBundleAssetId);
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
    SkillUrlFetcher.FetchedSkillSource fetched = fetchSkillSource(ownerId, url);
    Set<String> installedNames = new LinkedHashSet<>();
    for (AgentSkillSummary summary : store.listSummariesByOwner(ownerId)) {
      installedNames.add(summary.name());
    }
    String sourceType;
    List<DiscoveredArchiveSkill> discovered;
    if (fetched instanceof SkillUrlFetcher.FetchedSkillSource.SingleFile single) {
      sourceType = "direct_url";
      ParsedSkillDocument parsed =
          SkillContentValidator.validate(single.content(), List.of(), markdownParser);
      discovered =
          List.of(
              new DiscoveredArchiveSkill("", parsed, 0, SkillContentValidator.totalBytes(parsed)));
    } else if (fetched instanceof SkillUrlFetcher.FetchedSkillSource.Archive archive) {
      sourceType = archive.sourceType();
      discovered =
          SkillArchiveReader.discoverSkillsFromZip(
              archive.zipBytes(), archive.subpathFilter(), true, markdownParser);
    } else {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    List<AgentSkillUrlCandidate> candidates = new ArrayList<>(discovered.size());
    for (DiscoveredArchiveSkill item : discovered) {
      ParsedSkillDocument doc = item.document();
      AgentSkillUrlCandidate candidate =
          AgentSkillUrlCandidate.builder()
              .skillPath(item.skillPath())
              .name(doc.name())
              .description(doc.description())
              .fileCount(doc.files().size())
              .totalBytes(item.totalBytes())
              .skippedFileCount(item.skippedFileCount())
              .alreadyInstalled(installedNames.contains(doc.name()))
              .conflictWithBuiltIn(builtIns.isReservedName(doc.name()))
              .build();
      candidates.add(candidate);
    }
    return new AgentSkillUrlInspection(sourceType, fetched.canonicalUrl(), candidates);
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
    String requestedPath = normalizeOptionalSkillPath(skillPath);
    SkillUrlFetcher.FetchedSkillSource fetched = fetchSkillSource(ownerId, url);
    if (fetched instanceof SkillUrlFetcher.FetchedSkillSource.SingleFile single) {
      if (requestedPath != null && !requestedPath.isEmpty()) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      ParsedSkillDocument parsed =
          SkillContentValidator.validate(single.content(), List.of(), markdownParser);
      String sourceRef = truncateSourceRef(single.normalizedUrl());
      return persistNewSkill(ownerId, parsed, AgentSkillSourceKind.URL, sourceRef, true);
    }
    if (fetched instanceof SkillUrlFetcher.FetchedSkillSource.Archive archive) {
      DiscoveredArchiveSkill selected = selectArchiveSkillFromZip(archive, requestedPath);
      String sourceRef = truncateSourceRef(buildArchiveSourceRef(archive, selected.skillPath()));
      return persistNewSkill(
          ownerId, selected.document(), AgentSkillSourceKind.URL, sourceRef, true);
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }

  private SkillUrlFetcher.FetchedSkillSource fetchSkillSource(String ownerId, String url) {
    SkillUrlFetcher.OutboundProxy proxy = resolveOutboundProxy(ownerId);
    return proxy == null ? urlFetcher.fetchSource(url) : urlFetcher.fetchSource(url, proxy);
  }

  private SkillUrlFetcher.OutboundProxy resolveOutboundProxy(String ownerId) {
    if (toolServices == null) {
      return null;
    }
    Optional<ToolServiceConnection> connection =
        toolServices.current(ownerId, ToolServiceProvider.OUTBOUND_PROXY);
    if (connection.isEmpty()) {
      return null;
    }
    ToolServiceConnection proxy = connection.get();
    return new SkillUrlFetcher.OutboundProxy(proxy.endpointUrl(), proxy.apiKey());
  }

  private DiscoveredArchiveSkill selectArchiveSkillFromZip(
      SkillUrlFetcher.FetchedSkillSource.Archive archive, String requestedPath) {
    if (requestedPath != null) {
      String baseFilter = archive.subpathFilter();
      if (!baseFilter.isEmpty()
          && !requestedPath.equals(baseFilter)
          && !requestedPath.startsWith(baseFilter + "/")) {
        throw new BusinessException(ErrorCode.NOT_FOUND);
      }
      List<DiscoveredArchiveSkill> matched =
          SkillArchiveReader.discoverSkillsFromZip(
              archive.zipBytes(), requestedPath, true, true, markdownParser);
      return selectArchiveSkill(matched, requestedPath);
    }
    List<DiscoveredArchiveSkill> discovered =
        SkillArchiveReader.discoverSkillsFromZip(
            archive.zipBytes(), archive.subpathFilter(), true, markdownParser);
    return selectArchiveSkill(discovered, null);
  }

  private static DiscoveredArchiveSkill selectArchiveSkill(
      List<DiscoveredArchiveSkill> discovered, String requestedPath) {
    if (requestedPath == null) {
      if (discovered.size() != 1) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      return discovered.getFirst();
    }
    for (DiscoveredArchiveSkill item : discovered) {
      if (item.skillPath().equals(requestedPath)) {
        return item;
      }
    }
    throw new BusinessException(ErrorCode.NOT_FOUND);
  }

  private static String buildArchiveSourceRef(
      SkillUrlFetcher.FetchedSkillSource.Archive archive, String selectedPath) {
    if (archive.githubOwner() != null && archive.githubRepo() != null) {
      String base = "https://github.com/" + archive.githubOwner() + "/" + archive.githubRepo();
      String ref =
          archive.githubRef() == null || archive.githubRef().isBlank()
              ? "HEAD"
              : archive.githubRef();
      if (selectedPath == null || selectedPath.isEmpty()) {
        return "HEAD".equals(ref) ? base : base + "/tree/" + ref;
      }
      return base + "/tree/" + ref + "/" + selectedPath;
    }
    return archive.canonicalUrl();
  }

  private static String normalizeOptionalSkillPath(String rawPath) {
    if (rawPath == null) {
      return null;
    }
    String trimmed = rawPath.strip();
    while (trimmed.startsWith("/")) {
      trimmed = trimmed.substring(1);
    }
    while (trimmed.endsWith("/")) {
      trimmed = trimmed.substring(0, trimmed.length() - 1);
    }
    return trimmed;
  }

  private static String truncateSourceRef(String sourceRef) {
    if (sourceRef == null) {
      return null;
    }
    return sourceRef.length() > 512 ? sourceRef.substring(0, 512) : sourceRef;
  }

  /** 规范化并去重任务创建请求的 skillIds（最多 5 项）。 */
  public static List<String> normalizeTaskSkillIds(List<String> rawSkillIds) {
    if (rawSkillIds == null || rawSkillIds.isEmpty()) {
      return List.of();
    }
    Set<String> unique = new LinkedHashSet<>();
    for (String raw : rawSkillIds) {
      if (raw == null || raw.isBlank()) {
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

  /** 校验用户提交的显式 skillIds 全部存在且归属当前账号。 */
  public void validateTaskSkillIds(String ownerId, List<String> skillIds) {
    List<String> normalized = normalizeTaskSkillIds(skillIds);
    for (String skillId : normalized) {
      if (BuiltInSkillCatalog.isBuiltInId(skillId)) {
        if (builtIns.findById(skillId).isEmpty()) {
          throw new BusinessException(ErrorCode.NOT_FOUND);
        }
      } else if (store.findById(ownerId, skillId).isEmpty()) {
        throw new BusinessException(ErrorCode.NOT_FOUND);
      }
    }
  }

  /**
   * 为任务准入冻结可用技能集合：合并当前账号所有已启用技能 + 本次显式指定技能（pinned=true，允许显式挂载已停用技能）。
   */
  public List<FrozenSkill> freezeForTask(String ownerId, List<String> requestedSkillIds) {
    List<String> normalizedRequested = normalizeTaskSkillIds(requestedSkillIds);
    Set<String> pinnedIds = new LinkedHashSet<>(normalizedRequested);
    Map<String, Boolean> preferences = store.findPreferences(ownerId);
    Map<String, FrozenSkill> merged = new LinkedHashMap<>();

    // 1. 收集所有已启用内置技能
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

    // 2. 收集所有已启用本人自定义技能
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

    // 3. 核验全部显式指定技能均存在且归属当前账号（防止跨账号引用或无效 ID）
    for (String requestedId : normalizedRequested) {
      if (!merged.containsKey(requestedId)) {
        throw new BusinessException(ErrorCode.NOT_FOUND);
      }
    }
    return List.copyOf(merged.values());
  }

  /** 运行时按冻结记录读取完整技能内容（内置或本人自定义）。 */
  public Optional<AgentSkillDetail> resolveForRuntime(String ownerId, FrozenSkill frozen) {
    if (frozen == null) {
      return Optional.empty();
    }
    if (isBuiltIn(frozen)) {
      return builtIns.findById(frozen.id());
    }
    Optional<StoredAgentSkill> storedOpt = store.findById(ownerId, frozen.id());
    if (storedOpt.isEmpty()) {
      return Optional.empty();
    }
    StoredAgentSkill stored = storedOpt.get();
    if (stored.fileManifest().isEmpty()) {
      return Optional.of(stored.detail(List.of()));
    }
    byte[] zipBytes = bundles.read(ownerId, stored.bundleAssetId(), stored.bundleSha256());
    List<AgentSkillFile> files = SkillBundleArchive.unpackAttachedFiles(zipBytes);
    return Optional.of(stored.detail(files));
  }

  /** 运行时按需读取单个技能文件；读取 SKILL.md 或缺席附带路径均不访问对象存储。 */
  public Optional<String> readRuntimeFile(String ownerId, FrozenSkill frozen, String relativePath) {
    if (frozen == null || relativePath == null || relativePath.isBlank()) {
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
      for (AgentSkillFile file : builtIn.get().files()) {
        if (file.path().equals(relativePath)) {
          return Optional.of(file.content());
        }
      }
      return Optional.empty();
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
    if (!listed) {
      return Optional.empty();
    }
    byte[] zipBytes = bundles.read(ownerId, stored.bundleAssetId(), stored.bundleSha256());
    return SkillBundleArchive.readAttachedFile(zipBytes, relativePath);
  }

  /** 运行时列出冻结技能的文件路径清单（SKILL.md 在前），仅查询数据库清单，不读取对象存储。 */
  public List<String> listRuntimeFiles(String ownerId, FrozenSkill frozen) {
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
      for (AgentSkillFile file : builtIn.get().files()) {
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

  /** 运行时计算冻结技能总未压缩字节数（仅使用内存内置目录或数据库 skill_md + file_manifest）。 */
  public long runtimeByteSize(String ownerId, FrozenSkill frozen) {
    if (frozen == null) {
      return 0L;
    }
    if (isBuiltIn(frozen)) {
      Optional<AgentSkillDetail> builtIn = builtIns.findById(frozen.id());
      if (builtIn.isEmpty()) {
        return 0L;
      }
      long total = builtIn.get().skillMd().getBytes(StandardCharsets.UTF_8).length;
      for (AgentSkillFile file : builtIn.get().files()) {
        total += file.size();
      }
      return total;
    }
    Optional<StoredAgentSkill> storedOpt = store.findById(ownerId, frozen.id());
    if (storedOpt.isEmpty()) {
      return 0L;
    }
    StoredAgentSkill stored = storedOpt.get();
    long total =
        stored.skillMd() == null ? 0L : stored.skillMd().getBytes(StandardCharsets.UTF_8).length;
    for (AgentSkillFileSummary entry : stored.fileManifest()) {
      total += entry.size();
    }
    return total;
  }

  /** 解析用于远端沙箱挂载的目标描述（沙箱联网时优先签发短时 R2 预签名 URL，否则内联缓存 ZIP 字节）。 */
  public Optional<SkillMountTarget> resolveSandboxMountTarget(
      String ownerId, FrozenSkill frozen, boolean allowInternet) {
    if (frozen == null) {
      return Optional.empty();
    }
    if (isBuiltIn(frozen)) {
      Optional<AgentSkillDetail> builtIn = builtIns.findById(frozen.id());
      if (builtIn.isEmpty()) {
        return Optional.empty();
      }
      AgentSkillDetail detail = builtIn.get();
      byte[] zipBytes = SkillBundleArchive.pack(detail.skillMd(), detail.files());
      String sha256 = ContentDigests.sha256(zipBytes);
      return Optional.of(new SkillMountTarget(detail.name(), sha256, null, zipBytes));
    }
    Optional<StoredAgentSkill> storedOpt = store.findById(ownerId, frozen.id());
    if (storedOpt.isEmpty()) {
      return Optional.empty();
    }
    StoredAgentSkill stored = storedOpt.get();
    if (allowInternet) {
      Optional<AssetApi.PresignedDownload> presigned =
          bundles.presignRead(ownerId, stored.bundleAssetId(), SANDBOX_PRESIGN_VALIDITY);
      if (presigned.isPresent()) {
        AssetApi.PresignedDownload download = presigned.get();
        if (!stored.bundleSha256().equalsIgnoreCase(download.sha256())) {
          throw new BusinessException(ErrorCode.INTERNAL_ERROR);
        }
        return Optional.of(
            new SkillMountTarget(stored.name(), stored.bundleSha256(), download.url(), null));
      }
    }
    byte[] zipBytes = bundles.read(ownerId, stored.bundleAssetId(), stored.bundleSha256());
    return Optional.of(new SkillMountTarget(stored.name(), stored.bundleSha256(), null, zipBytes));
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
    byte[] zipBytes = SkillBundleArchive.pack(parsed.skillMd(), parsed.files());
    SkillBundleStore.StoredBundle bundle = bundles.upload(ownerId, zipBytes);
    List<AgentSkillFileSummary> manifest =
        parsed.files().stream().map(AgentSkillFile::summary).toList();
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
                    .bundleAssetId(bundle.assetId())
                    .bundleSha256(bundle.sha256())
                    .bundleSize(bundle.size())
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
            return toSave.detail(parsed.files());
          });
    } catch (RuntimeException failed) {
      discardUnreferencedSafely(ownerId, bundle.assetId());
      throw failed;
    }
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

  private static boolean isBuiltIn(FrozenSkill frozen) {
    return frozen.builtin() || BuiltInSkillCatalog.isBuiltInId(frozen.id());
  }

  private static String normalizeSkillId(String raw) {
    if (raw == null || raw.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String trimmed = raw.strip();
    if (trimmed.length() > MAX_SKILL_ID_LENGTH) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return trimmed;
  }

  private static String normalizeQuery(String query) {
    if (query == null || query.isBlank()) {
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
