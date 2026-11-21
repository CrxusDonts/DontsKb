package com.donts.backend.capture.application;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetDownload;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.capture.application.dto.CaptureCreateResult;
import com.donts.backend.capture.application.dto.CaptureDetailView;
import com.donts.backend.capture.application.dto.CapturePromoteResult;
import com.donts.backend.capture.application.port.CaptureAssetInspector;
import com.donts.backend.capture.application.port.CaptureWorkerSignal;
import com.donts.backend.capture.domain.enrichment.repository.CaptureEnrichmentRepository;
import com.donts.backend.capture.domain.model.Capture;
import com.donts.backend.capture.domain.model.CaptureAsset;
import com.donts.backend.capture.domain.model.CaptureCreationInput;
import com.donts.backend.capture.domain.model.CaptureCreationReceipt;
import com.donts.backend.capture.domain.model.CaptureEntry;
import com.donts.backend.capture.domain.model.CapturePatch;
import com.donts.backend.capture.domain.model.CaptureValidation;
import com.donts.backend.capture.domain.model.ClientSnapshotDraft;
import com.donts.backend.capture.domain.repository.CaptureRepository;
import com.donts.backend.capture.domain.snapshot.model.CaptureSnapshot;
import com.donts.backend.capture.domain.snapshot.model.ImageMetadata;
import com.donts.backend.capture.domain.snapshot.model.SnapshotOrigin;
import com.donts.backend.capture.domain.snapshot.model.SnapshotStatus;
import com.donts.backend.capture.domain.snapshot.repository.CaptureSnapshotRepository;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMediaTypes;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionOperations;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 收集箱写命令用例服务：幂等创建、局部更新、标签增删、追记时间线、回收站及转正为知识库页面。
 */
@Service
public class CaptureCommandService {
  /**
   * 卡片主表、标签、追记及创建回执存储。
   */
  private final CaptureRepository captures;

  /**
   * 网页快照持久化存储。
   */
  private final CaptureSnapshotRepository snapshots;

  /**
   * AI 理解任务存储。
   */
  private final CaptureEnrichmentRepository enrichments;

  /**
   * 收集详情只读查询与视图组装复用。
   */
  private final CaptureQueryService queries;

  /**
   * 一键转正知识库页面编排器。
   */
  private final CaptureDocumentPromoter promoter;

  /**
   * 可选私有附件访问入口，不含附件的收集无需启用。
   */
  private final ObjectProvider<AssetApi> assets;

  /**
   * 图片真实宽高解析器。
   */
  private final CaptureAssetInspector imageInspector;

  /**
   * 事务提交后唤醒后台工作线程的信号端口。
   */
  private final CaptureWorkerSignal workerSignal;

  /**
   * 服务端统一 UTC 时钟。
   */
  private final Clock clock;

  /**
   * 编程式短事务模板，确保 S3 读取与宽高解析不占用数据库事务与账号锁。
   */
  private final TransactionOperations transactions;

  public CaptureCommandService(
      CaptureRepository captures,
      CaptureSnapshotRepository snapshots,
      CaptureEnrichmentRepository enrichments,
      CaptureQueryService queries,
      CaptureDocumentPromoter promoter,
      ObjectProvider<AssetApi> assets,
      CaptureAssetInspector imageInspector,
      CaptureWorkerSignal workerSignal,
      Clock clock) {
    this(
        captures,
        snapshots,
        enrichments,
        queries,
        promoter,
        assets,
        imageInspector,
        workerSignal,
        clock,
        (TransactionOperations) null);
  }

  @Autowired
  public CaptureCommandService(
      CaptureRepository captures,
      CaptureSnapshotRepository snapshots,
      CaptureEnrichmentRepository enrichments,
      CaptureQueryService queries,
      CaptureDocumentPromoter promoter,
      ObjectProvider<AssetApi> assets,
      CaptureAssetInspector imageInspector,
      CaptureWorkerSignal workerSignal,
      Clock clock,
      ObjectProvider<PlatformTransactionManager> transactionManagerProvider) {
    this(
        captures,
        snapshots,
        enrichments,
        queries,
        promoter,
        assets,
        imageInspector,
        workerSignal,
        clock,
        toTransactionOperations(transactionManagerProvider));
  }

  private CaptureCommandService(
      CaptureRepository captures,
      CaptureSnapshotRepository snapshots,
      CaptureEnrichmentRepository enrichments,
      CaptureQueryService queries,
      CaptureDocumentPromoter promoter,
      ObjectProvider<AssetApi> assets,
      CaptureAssetInspector imageInspector,
      CaptureWorkerSignal workerSignal,
      Clock clock,
      TransactionOperations transactions) {
    this.captures = captures;
    this.snapshots = snapshots;
    this.enrichments = enrichments;
    this.queries = queries;
    this.promoter = promoter;
    this.assets = assets;
    this.imageInspector = imageInspector;
    this.workerSignal = workerSignal;
    this.clock = clock;
    this.transactions =
        transactions == null ? TransactionOperations.withoutTransaction() : transactions;
  }

  private static TransactionOperations toTransactionOperations(
      ObjectProvider<PlatformTransactionManager> provider) {
    PlatformTransactionManager manager = provider == null ? null : provider.getIfAvailable();
    if (manager == null) {
      return TransactionOperations.withoutTransaction();
    }
    return new TransactionTemplate(manager);
  }

  public CaptureCreateResult create(String ownerId, CaptureCreationInput input) {
    // 1. 先在事务与账号咨询锁之外完成归属校验、S3 原始字节读取及图片宽高解析。
    String requestHash = inputHash(input);
    List<CaptureAsset> resolvedAssets = resolveOwnedAssets(ownerId, input.assetIds());

    // 2. 仅持短事务与账号行锁执行幂等判断与本地落库。
    return transactions.execute(
        status -> {
          if (!captures.lockOwner(ownerId)) {
            throw new BusinessException(ErrorCode.NOT_FOUND);
          }
          Optional<CaptureCreationReceipt> existing =
              captures.findCreation(ownerId, input.clientOperationId());
          if (existing.isPresent()) {
            CaptureCreationReceipt receipt = existing.get();
            if (!requestHash.equals(receipt.requestHash())) {
              throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
            }
            CaptureDetailView detail = queries.get(ownerId, receipt.captureId());
            return new CaptureCreateResult(detail.id(), detail.revision(), detail);
          }

          Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
          Capture created = Capture.create(ownerId, input, resolvedAssets, now);
          captures.insert(created);

          if (input.entry() != null) {
            CaptureEntry firstEntry =
                new CaptureEntry(
                    UUID.randomUUID().toString(), ownerId, created.id(), input.entry(), now, now);
            captures.insertEntry(firstEntry);
          }

          boolean needsSnapshotWorker =
              scheduleInitialSnapshot(ownerId, created, input.clientSnapshot(), now);
          enrichments.scheduleInitial(ownerId, created.id(), now);
          captures.recordCreation(
              ownerId, input.clientOperationId(), requestHash, created.id(), now);

          afterCommit(
              () -> {
                if (needsSnapshotWorker) {
                  workerSignal.signalSnapshot();
                } else {
                  workerSignal.signalEnrichment();
                }
              });

          CaptureDetailView detail = queries.get(ownerId, created.id());
          return new CaptureCreateResult(detail.id(), detail.revision(), detail);
        });
  }

  @Transactional
  public CaptureDetailView patch(String ownerId, String captureId, CapturePatch patch) {
    Capture current = lockedActiveCapture(ownerId, captureId);
    Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
    Capture updated = current.applyPatch(patch, now);
    if (!captures.update(updated, current.revision())) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    return queries.get(ownerId, updated.id());
  }

  @Transactional
  public CaptureDetailView addTag(String ownerId, String captureId, String rawName) {
    String tagName = CaptureValidation.normalizeTag(rawName);
    Capture current = lockedActiveCapture(ownerId, captureId);
    Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
    captures.addUserTag(ownerId, current.id(), tagName, now);
    captures.bumpRevision(ownerId, current.id(), now);
    return queries.get(ownerId, current.id());
  }

  @Transactional
  public CaptureDetailView removeTag(String ownerId, String captureId, String rawName) {
    String tagName = CaptureValidation.normalizeTag(rawName);
    Capture current = lockedActiveCapture(ownerId, captureId);
    int removed = captures.removeTag(ownerId, current.id(), tagName);
    if (removed > 0) {
      captures.bumpRevision(ownerId, current.id(), clock.instant().truncatedTo(ChronoUnit.MICROS));
    }
    return queries.get(ownerId, current.id());
  }

  @Transactional
  public CaptureDetailView addEntry(String ownerId, String captureId, String rawBody) {
    String body = CaptureValidation.requiredBody(rawBody, CaptureValidation.MAX_ENTRY_CODE_POINTS);
    Capture current = lockedActiveCapture(ownerId, captureId);
    Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
    CaptureEntry entry =
        new CaptureEntry(UUID.randomUUID().toString(), ownerId, current.id(), body, now, now);
    captures.insertEntry(entry);
    captures.bumpRevision(ownerId, current.id(), now);
    return queries.get(ownerId, current.id());
  }

  @Transactional
  public CaptureDetailView updateEntry(
      String ownerId, String captureId, String entryId, String rawBody) {
    String validEntryId = CaptureValidation.id(entryId);
    String body = CaptureValidation.requiredBody(rawBody, CaptureValidation.MAX_ENTRY_CODE_POINTS);
    Capture current = lockedActiveCapture(ownerId, captureId);
    Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
    if (!captures.updateEntry(ownerId, current.id(), validEntryId, body, now)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    captures.bumpRevision(ownerId, current.id(), now);
    return queries.get(ownerId, current.id());
  }

  @Transactional
  public CaptureDetailView deleteEntry(String ownerId, String captureId, String entryId) {
    String validEntryId = CaptureValidation.id(entryId);
    Capture current = lockedActiveCapture(ownerId, captureId);
    Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
    if (!captures.deleteEntry(ownerId, current.id(), validEntryId)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    captures.bumpRevision(ownerId, current.id(), now);
    return queries.get(ownerId, current.id());
  }

  @Transactional
  public CaptureDetailView trash(String ownerId, String captureId) {
    Capture current = lockedCapture(ownerId, captureId);
    Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
    Capture trashed = current.trash(now);
    if (trashed != current && !captures.update(trashed, current.revision())) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    return queries.get(ownerId, current.id());
  }

  @Transactional
  public CaptureDetailView restore(String ownerId, String captureId) {
    Capture current = lockedCapture(ownerId, captureId);
    Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
    Capture restored = current.restore(now);
    if (restored != current && !captures.update(restored, current.revision())) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    return queries.get(ownerId, current.id());
  }

  @Transactional
  public void deletePermanently(String ownerId, String captureId) {
    Capture current = lockedCapture(ownerId, captureId);
    current.requireTrashed();
    if (!captures.deleteTrashed(ownerId, current.id())) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
  }

  @Transactional
  public CapturePromoteResult promoteToDocument(
      String ownerId,
      String captureId,
      String clientOperationId,
      String title,
      String parentId,
      Integer position) {
    String validOpId = clientOperationId == null ? null : CaptureValidation.id(clientOperationId);
    String validParentId = parentId == null ? null : CaptureValidation.id(parentId);
    if (position != null && (position < 0 || position > 10_000)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Capture current = lockedActiveCapture(ownerId, captureId);
    CaptureSnapshot snapshot = snapshots.findOwned(ownerId, current.id()).orElse(null);
    List<CaptureEntry> entries = captures.listEntriesByCaptureIds(ownerId, List.of(current.id()));
    return promoter.promote(
        ownerId, current, snapshot, entries, validOpId, title, validParentId, position);
  }

  private List<CaptureAsset> resolveOwnedAssets(String ownerId, List<String> assetIds) {
    if (assetIds.isEmpty()) {
      return List.of();
    }
    AssetApi api = assets.getIfAvailable();
    if (api == null) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    List<AssetView> owned = api.listOwned(ownerId, assetIds);
    Map<String, AssetView> byId = new HashMap<>();
    for (AssetView view : owned) {
      byId.put(view.id(), view);
    }
    if (owned.size() != assetIds.size() || !byId.keySet().containsAll(assetIds)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    List<CaptureAsset> resolved = new ArrayList<>(assetIds.size());
    for (int position = 0; position < assetIds.size(); position++) {
      String assetId = assetIds.get(position);
      AssetView view = byId.get(assetId);
      Integer width = null;
      Integer height = null;
      if (EditorMediaTypes.SUPPORTED_IMAGE_MIME_TYPES.contains(view.contentType())) {
        AssetDownload download = api.read(ownerId, assetId);
        Optional<ImageMetadata> decoded = imageInspector.inspect(download.bytes());
        if (decoded.isPresent()) {
          width = decoded.get().width();
          height = decoded.get().height();
        }
      }
      resolved.add(new CaptureAsset(assetId, position, width, height));
    }
    return List.copyOf(resolved);
  }

  private boolean scheduleInitialSnapshot(
      String ownerId, Capture capture, ClientSnapshotDraft draft, Instant now) {
    if (capture.sourceUrl() == null) {
      return false;
    }
    if (draft != null && draft.hasReadableMarkdown()) {
      boolean needsCoverDownload = draft.coverImageUrl() != null;
      CaptureSnapshot snapshot =
          CaptureSnapshot.builder()
              .captureId(capture.id())
              .ownerId(ownerId)
              .status(needsCoverDownload ? SnapshotStatus.PENDING : SnapshotStatus.READY)
              .origin(SnapshotOrigin.EXTENSION)
              .title(draft.title())
              .description(draft.description())
              .siteName(draft.siteName())
              .author(draft.author())
              .coverImageUrl(draft.coverImageUrl())
              .readableMarkdown(draft.readableMarkdown())
              .attempts(0)
              .fetchedAt(needsCoverDownload ? null : now)
              .updatedAt(now)
              .build();
      snapshots.upsertInitial(snapshot);
      return needsCoverDownload;
    }
    CaptureSnapshot pending =
        CaptureSnapshot.builder()
            .captureId(capture.id())
            .ownerId(ownerId)
            .status(SnapshotStatus.PENDING)
            .origin(SnapshotOrigin.SERVER)
            .title(draft == null ? null : draft.title())
            .description(draft == null ? null : draft.description())
            .siteName(draft == null ? null : draft.siteName())
            .author(draft == null ? null : draft.author())
            .coverImageUrl(draft == null ? null : draft.coverImageUrl())
            .attempts(0)
            .updatedAt(now)
            .build();
    snapshots.upsertInitial(pending);
    return true;
  }

  private Capture lockedActiveCapture(String ownerId, String captureId) {
    Capture current = lockedCapture(ownerId, captureId);
    current.requireNotTrashed();
    return current;
  }

  private Capture lockedCapture(String ownerId, String captureId) {
    String id = CaptureValidation.id(captureId);
    if (!captures.lockOwner(ownerId)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return captures
        .findOwned(ownerId, id)
        .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
  }

  private static void afterCommit(Runnable callback) {
    if (TransactionSynchronizationManager.isSynchronizationActive()) {
      TransactionSynchronizationManager.registerSynchronization(
          new TransactionSynchronization() {
            @Override
            public void afterCommit() {
              callback.run();
            }
          });
    } else {
      callback.run();
    }
  }

  private static String inputHash(CaptureCreationInput input) {
    List<String> normalizedTags =
        input.tags().stream().map(tag -> tag.toLowerCase(Locale.ROOT)).sorted().toList();
    CreationFingerprint fingerprint =
        new CreationFingerprint(
            input.rawText(),
            input.sourceUrl(),
            input.title(),
            input.entry(),
            normalizedTags,
            input.assetIds(),
            input.clientSnapshot());
    try {
      MessageDigest digest = MessageDigest.getInstance("SHA-256");
      String json = JsonUtils.toCanonicalJson(fingerprint);
      byte[] hashed = digest.digest(json.getBytes(StandardCharsets.UTF_8));
      return HexFormat.of().formatHex(hashed);
    } catch (NoSuchAlgorithmException unavailable) {
      throw new IllegalStateException("Required SHA-256 digest unavailable", unavailable);
    }
  }

  /**
   * 创建请求的规范化指纹，仅包含业务语义字段。
   *
   * @param rawText        原始材料
   * @param sourceUrl      规范化来源 URL
   * @param title          用户标题
   * @param entry          首条追记
   * @param tags           归一化小写标签列表
   * @param assetIds       有序附件列表
   * @param clientSnapshot 可选扩展快照草稿
   */
  private record CreationFingerprint(
      String rawText,
      String sourceUrl,
      String title,
      String entry,
      List<String> tags,
      List<String> assetIds,
      ClientSnapshotDraft clientSnapshot) {}
}
