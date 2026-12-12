package com.donts.backend.capture.support;

import static org.mockito.Mockito.mock;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetDownload;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.capture.api.CaptureAiEnricher;
import com.donts.backend.capture.application.CaptureAgentFacade;
import com.donts.backend.capture.application.CaptureCommandService;
import com.donts.backend.capture.application.CaptureDocumentPromoter;
import com.donts.backend.capture.application.CaptureQueryService;
import com.donts.backend.capture.application.CaptureViewAssembler;
import com.donts.backend.capture.application.enrichment.CaptureEnrichmentService;
import com.donts.backend.capture.application.enrichment.EnrichmentOutcomeRecorder;
import com.donts.backend.capture.application.snapshot.CaptureSnapshotService;
import com.donts.backend.capture.application.snapshot.port.WebPageFetcher;
import com.donts.backend.capture.domain.enrichment.model.CaptureEnrichment;
import com.donts.backend.capture.domain.enrichment.model.EnrichmentJob;
import com.donts.backend.capture.domain.enrichment.model.EnrichmentStatus;
import com.donts.backend.capture.domain.enrichment.repository.CaptureEnrichmentRepository;
import com.donts.backend.capture.domain.model.Capture;
import com.donts.backend.capture.domain.model.CaptureCreationReceipt;
import com.donts.backend.capture.domain.model.CaptureEntry;
import com.donts.backend.capture.domain.model.CaptureEntrySummary;
import com.donts.backend.capture.domain.model.CaptureListQuery;
import com.donts.backend.capture.domain.model.CapturePageCursor;
import com.donts.backend.capture.domain.model.CaptureStats;
import com.donts.backend.capture.domain.model.CaptureTag;
import com.donts.backend.capture.domain.model.CaptureTagCount;
import com.donts.backend.capture.domain.model.CaptureViewType;
import com.donts.backend.capture.domain.model.CaptureWithEntries;
import com.donts.backend.capture.domain.model.TagOrigin;
import com.donts.backend.capture.domain.repository.CaptureRepository;
import com.donts.backend.capture.domain.snapshot.model.CaptureSnapshot;
import com.donts.backend.capture.domain.snapshot.model.SnapshotJob;
import com.donts.backend.capture.domain.snapshot.model.SnapshotOrigin;
import com.donts.backend.capture.domain.snapshot.model.SnapshotStatus;
import com.donts.backend.capture.domain.snapshot.repository.CaptureSnapshotRepository;
import com.donts.backend.capture.infrastructure.media.ImageInspector;
import com.donts.backend.capture.infrastructure.web.JsoupReadableExtractor;
import com.donts.backend.capture.infrastructure.worker.InMemoryCaptureWorkerSignal;
import com.donts.backend.capture.interfaces.http.CaptureController;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeApi.DocumentSnapshot;
import com.donts.backend.knowledge.api.KnowledgeApi.MarkdownConversion;
import com.donts.backend.knowledge.domain.content.editor.model.FieldValue;
import com.donts.backend.knowledge.domain.content.editor.model.text.DocNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.ParagraphNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextBlockAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.support.StaticListableBeanFactory;

/**
 * 收集引擎 v2 的纯内存集成装配夹具，模拟 PostgreSQL 仓库及跨模块契约而不跳过业务与校验逻辑。
 */
public final class InMemoryCaptureHarness {
  public final MutableClock clock = new MutableClock(Instant.parse("2026-11-21T10:00:00Z"));
  public final InMemoryCaptureRepository captureRepo = new InMemoryCaptureRepository();
  public final InMemorySnapshotRepository snapshotRepo = new InMemorySnapshotRepository();
  public final InMemoryEnrichmentRepository enrichmentRepo = new InMemoryEnrichmentRepository();
  public final RecordingSignal workerSignal = new RecordingSignal();
  public final InMemoryAssetApi assetApi = new InMemoryAssetApi();
  public final RecordingKnowledgeApi knowledgeApi = new RecordingKnowledgeApi();
  public final WebPageFetcher webPageFetcher = mock(WebPageFetcher.class);
  public final ImageInspector imageInspector = new ImageInspector();
  public final JsoupReadableExtractor extractor = new JsoupReadableExtractor();

  public final StaticListableBeanFactory beanFactory = new StaticListableBeanFactory();
  public final CaptureViewAssembler assembler = new CaptureViewAssembler();
  public final CaptureQueryService queries =
      new CaptureQueryService(captureRepo, snapshotRepo, enrichmentRepo, assembler);
  public final CaptureDocumentPromoter promoter;
  public final CaptureCommandService commands;
  public final CaptureSnapshotService snapshots;
  public final CaptureEnrichmentService enrichments;
  public final CaptureAgentFacade agentFacade;
  public final CaptureController controller;

  private String currentUserId = "00000000-0000-4000-8000-000000000099";

  public InMemoryCaptureHarness() {
    this(null);
  }

  public InMemoryCaptureHarness(CaptureAiEnricher aiEnricher) {
    beanFactory.addBean("assetApi", assetApi);
    if (aiEnricher != null) {
      beanFactory.addBean("captureAiEnricher", aiEnricher);
    }
    ObjectProvider<AssetApi> assetProvider = beanFactory.getBeanProvider(AssetApi.class);
    ObjectProvider<CaptureAiEnricher> enricherProvider =
        beanFactory.getBeanProvider(CaptureAiEnricher.class);

    this.promoter = new CaptureDocumentPromoter(knowledgeApi, assetProvider);
    this.commands =
        new CaptureCommandService(
            captureRepo,
            snapshotRepo,
            enrichmentRepo,
            queries,
            promoter,
            assetProvider,
            imageInspector,
            workerSignal,
            clock,
            beanFactory.getBeanProvider(
                org.springframework.transaction.PlatformTransactionManager.class));
    this.snapshots =
        new CaptureSnapshotService(
            captureRepo,
            snapshotRepo,
            queries,
            webPageFetcher,
            extractor,
            imageInspector,
            assetProvider,
            workerSignal,
            clock);
    this.enrichments =
        new CaptureEnrichmentService(
            captureRepo,
            snapshotRepo,
            enrichmentRepo,
            new EnrichmentOutcomeRecorder(enrichmentRepo, captureRepo),
            queries,
            enricherProvider,
            assetProvider,
            imageInspector,
            workerSignal,
            clock);
    this.agentFacade = new CaptureAgentFacade(commands, queries);
    CurrentActor actor = () -> currentUserId;
    this.controller = new CaptureController(commands, queries, snapshots, enrichments, actor);
    captureRepo.registerOwner(currentUserId);
  }

  public void setCurrentUserId(String userId) {
    this.currentUserId = userId;
    captureRepo.registerOwner(userId);
  }

  public static final class MutableClock extends Clock {
    private Instant now;

    MutableClock(Instant initial) {
      this.now = initial;
    }

    public void advance(Duration delta) {
      this.now = this.now.plus(delta);
    }

    @Override
    public ZoneOffset getZone() {
      return ZoneOffset.UTC;
    }

    @Override
    public Clock withZone(java.time.ZoneId zone) {
      return this;
    }

    @Override
    public Instant instant() {
      return now;
    }
  }

  public static final class RecordingSignal extends InMemoryCaptureWorkerSignal {
    public final AtomicInteger snapshotSignals = new AtomicInteger();
    public final AtomicInteger enrichmentSignals = new AtomicInteger();

    @Override
    public void signalSnapshot() {
      snapshotSignals.incrementAndGet();
    }

    @Override
    public void signalEnrichment() {
      enrichmentSignals.incrementAndGet();
    }

    @Override
    public void awaitSnapshot(Duration timeout) {}

    @Override
    public void awaitEnrichment(Duration timeout) {}
  }

  public static final class InMemoryAssetApi implements AssetApi {
    private final Map<String, StoredAsset> store = new LinkedHashMap<>();

    public String seed(String ownerId, String fileName, String contentType, byte[] bytes) {
      String id = UUID.randomUUID().toString();
      store.put(
          id, new StoredAsset(id, ownerId, fileName, contentType, bytes.clone(), Instant.now()));
      return id;
    }

    @Override
    public AssetView get(String ownerId, String assetId) {
      StoredAsset asset = store.get(assetId);
      if (asset == null || !ownerId.equals(asset.ownerId())) {
        throw new IllegalArgumentException("Asset not owned: " + assetId);
      }
      return toAssetView(asset);
    }

    @Override
    public List<AssetView> listOwned(String ownerId, List<String> assetIds) {
      return assetIds.stream()
          .distinct()
          .map(store::get)
          .filter(a -> a != null && ownerId.equals(a.ownerId()))
          .map(InMemoryAssetApi::toAssetView)
          .toList();
    }

    @Override
    public Map<String, AssetView> requireOwned(String ownerId, List<String> assetIds) {
      Map<String, AssetView> result = new LinkedHashMap<>();
      for (AssetView asset : listOwned(ownerId, assetIds)) {
        result.put(asset.id(), asset);
      }
      if (!result.keySet().containsAll(assetIds)) {
        throw new BusinessException(ErrorCode.NOT_FOUND);
      }
      return Collections.unmodifiableMap(result);
    }

    @Override
    public AssetDownload read(String ownerId, String assetId) {
      StoredAsset asset = store.get(assetId);
      if (asset == null || !ownerId.equals(asset.ownerId())) {
        throw new IllegalArgumentException("Asset not owned: " + assetId);
      }
      return new AssetDownload(toAssetView(asset), asset.bytes().clone());
    }

    @Override
    public AssetView upload(String ownerId, String fileName, String contentType, byte[] bytes) {
      String id = seed(ownerId, fileName, contentType, bytes);
      return toAssetView(store.get(id));
    }

    @Override
    public void discardUnreferenced(String ownerId, String assetId) {
      StoredAsset existing = store.get(assetId);
      if (existing != null && ownerId.equals(existing.ownerId())) {
        store.remove(assetId);
      }
    }

    private static AssetView toAssetView(StoredAsset asset) {
      return AssetView.builder()
          .id(asset.id())
          .fileName(asset.fileName())
          .contentType(asset.contentType())
          .size(asset.bytes().length)
          .sha256("0".repeat(64))
          .createdAt(asset.createdAt())
          .build();
    }

    private record StoredAsset(
        String id,
        String ownerId,
        String fileName,
        String contentType,
        byte[] bytes,
        Instant createdAt) {}
  }

  public static final class RecordingKnowledgeApi implements KnowledgeApi {
    public DocumentContent lastCreatedContent;
    public String lastCreatedTitle;
    public String lastOperationId;

    @Override
    public List<DocumentReference> listOwnedDocuments(String ownerId, List<String> ids) {
      return List.of();
    }

    @Override
    public List<DocumentReference> requireActiveDocuments(String ownerId, List<String> ids) {
      return List.of();
    }

    @Override
    public DocumentSnapshot readSnapshot(String ownerId, String documentId) {
      throw new UnsupportedOperationException();
    }

    @Override
    public DocumentRevisionSnapshot readRevision(String ownerId, String documentId, long revision) {
      throw new UnsupportedOperationException();
    }

    @Override
    public DocumentSnapshot createFromSource(
        String ownerId,
        String operationId,
        SourceCreation source,
        String resolvedTitle,
        java.util.function.Supplier<DocumentContent> convert) {
      DocumentContent content = convert.get();
      return createDocument(
          ownerId, operationId, resolvedTitle, content, source.parentId(), source.position());
    }

    @Override
    public DocumentSnapshot createDocument(
        String ownerId,
        String operationId,
        String title,
        DocumentContent content,
        String parentId,
        Integer position) {
      this.lastOperationId = operationId;
      this.lastCreatedTitle = title;
      this.lastCreatedContent = content;
      return DocumentSnapshot.builder()
          .id(UUID.randomUUID().toString())
          .title(title)
          .content(content)
          .revision(1L)
          .updatedAt(Instant.now())
          .tags(List.of())
          .build();
    }

    @Override
    public DocumentSnapshot saveDocument(
        String ownerId,
        String documentId,
        long baseRevision,
        String title,
        DocumentContent content) {
      throw new UnsupportedOperationException();
    }

    @Override
    public MarkdownConversion parseMarkdown(String markdown, List<AssetView> availableAssets) {
      ParagraphNode p =
          new ParagraphNode(
              new TextBlockAttributes(
                  FieldValue.of(UUID.randomUUID().toString()), FieldValue.absent()),
              null,
              List.of(new TextNode(markdown, List.of())),
              null);
      return new MarkdownConversion(new DocumentContent(4, new DocNode(List.of(p))), List.of());
    }

    @Override
    public MarkdownText renderMarkdown(DocumentContent content) {
      return new MarkdownText("", List.of());
    }
  }

  public final class InMemoryCaptureRepository implements CaptureRepository {
    private final Map<String, Boolean> owners = new HashMap<>();
    private final Map<String, CaptureCreationReceipt> receipts = new HashMap<>();
    private final Map<String, Capture> captures = new LinkedHashMap<>();
    private final Map<String, CaptureEntry> entries = new LinkedHashMap<>();

    public void registerOwner(String ownerId) {
      owners.put(ownerId, true);
    }

    @Override
    public boolean lockOwner(String ownerId) {
      return owners.getOrDefault(ownerId, false);
    }

    @Override
    public Optional<CaptureCreationReceipt> findCreation(String ownerId, String clientOperationId) {
      return Optional.ofNullable(receipts.get(ownerId + ":" + clientOperationId));
    }

    @Override
    public void recordCreation(
        String ownerId,
        String clientOperationId,
        String requestHash,
        String captureId,
        Instant now) {
      receipts.put(
          ownerId + ":" + clientOperationId, new CaptureCreationReceipt(requestHash, captureId));
    }

    @Override
    public void insert(Capture capture) {
      captures.put(capture.id(), capture);
    }

    @Override
    public Optional<Capture> findOwned(String ownerId, String captureId) {
      return Optional.ofNullable(captures.get(captureId))
          .filter(capture -> ownerId.equals(capture.ownerId()));
    }

    @Override
    public Optional<CaptureWithEntries> findOwnedWithEntries(String ownerId, String captureId) {
      return findOwned(ownerId, captureId)
          .map(capture -> new CaptureWithEntries(capture, listEntries(ownerId, captureId)));
    }

    @Override
    public boolean update(Capture capture, long baseRevision) {
      Capture current = captures.get(capture.id());
      if (current == null
          || !current.ownerId().equals(capture.ownerId())
          || current.revision() != baseRevision) {
        return false;
      }
      captures.put(capture.id(), capture);
      return true;
    }

    @Override
    public boolean deleteTrashed(String ownerId, String captureId) {
      Capture current = captures.get(captureId);
      if (current == null || !ownerId.equals(current.ownerId()) || current.trashedAt() == null) {
        return false;
      }
      captures.remove(captureId);
      entries.values().removeIf(e -> captureId.equals(e.captureId()));
      snapshotRepo.remove(captureId);
      enrichmentRepo.remove(captureId);
      return true;
    }

    @Override
    public List<Capture> listOwned(
        String ownerId,
        CaptureListQuery query,
        CapturePageCursor cursor,
        String searchPattern,
        int fetchLimit) {
      List<Capture> filtered = new ArrayList<>();
      for (Capture c : captures.values()) {
        if (!ownerId.equals(c.ownerId()) || !matchesView(c, query.view())) {
          continue;
        }
        if (query.kind() != null && c.kind() != query.kind()) {
          continue;
        }
        if (query.tag() != null
            && c.tags().stream().noneMatch(t -> t.name().equalsIgnoreCase(query.tag()))) {
          continue;
        }
        if (searchPattern != null && !matchesSearch(ownerId, c, searchPattern)) {
          continue;
        }
        if (cursor != null && !afterCursor(c, query.view(), cursor)) {
          continue;
        }
        filtered.add(c);
      }

      if (query.view() == CaptureViewType.RANDOM) {
        Collections.shuffle(filtered);
      } else if (query.view() == CaptureViewType.TRASHED) {
        filtered.sort(
            Comparator.comparing(Capture::trashedAt, Comparator.reverseOrder())
                .thenComparing(Capture::id, Comparator.reverseOrder()));
      } else {
        Comparator<Capture> recent =
            Comparator.comparing(Capture::createdAt, Comparator.reverseOrder())
                .thenComparing(Capture::id, Comparator.reverseOrder());
        filtered.sort(
            query.view() == CaptureViewType.RECENT
                ? recent
                : Comparator.comparing(Capture::pinned, Comparator.reverseOrder())
                    .thenComparing(recent));
      }
      return filtered.stream().limit(fetchLimit).toList();
    }

    private boolean matchesView(Capture c, CaptureViewType view) {
      return switch (view) {
        case ALL, RECENT, RANDOM -> c.trashedAt() == null && !c.archived();
        case PINNED -> c.trashedAt() == null && !c.archived() && c.pinned();
        case ARCHIVED -> c.trashedAt() == null && c.archived();
        case TRASHED -> c.trashedAt() != null;
      };
    }

    private boolean afterCursor(Capture c, CaptureViewType view, CapturePageCursor cursor) {
      if (view == CaptureViewType.TRASHED) {
        int cmp = cursor.trashedAt().compareTo(c.trashedAt());
        return cmp > 0 || (cmp == 0 && c.id().compareTo(cursor.id()) < 0);
      }
      if (view != CaptureViewType.RECENT && c.pinned() != cursor.pinned()) {
        return cursor.pinned();
      }
      int cmp = cursor.createdAt().compareTo(c.createdAt());
      return cmp > 0 || (cmp == 0 && c.id().compareTo(cursor.id()) < 0);
    }

    private boolean matchesSearch(String ownerId, Capture c, String likePattern) {
      String needle =
          likePattern
              .substring(1, likePattern.length() - 1)
              .replace("\\%", "%")
              .replace("\\_", "_")
              .replace("\\\\", "\\");
      if (contains(c.rawText(), needle)
          || contains(c.title(), needle)
          || contains(c.sourceHostname(), needle)) {
        return true;
      }
      if (c.tags().stream().anyMatch(t -> contains(t.name(), needle))) {
        return true;
      }
      if (listEntries(ownerId, c.id()).stream().anyMatch(e -> contains(e.body(), needle))) {
        return true;
      }
      CaptureSnapshot snap = snapshotRepo.findOwned(ownerId, c.id()).orElse(null);
      if (snap != null
          && (contains(snap.title(), needle)
              || contains(snap.description(), needle)
              || contains(snap.readableMarkdown(), needle))) {
        return true;
      }
      CaptureEnrichment enr = enrichmentRepo.findOwned(ownerId, c.id()).orElse(null);
      return enr != null
          && (contains(enr.summary(), needle) || contains(enr.imageCaption(), needle));
    }

    private static boolean contains(String haystack, String lowerNeedle) {
      return haystack != null && haystack.toLowerCase(Locale.ROOT).contains(lowerNeedle);
    }

    @Override
    public CaptureStats stats(String ownerId) {
      long total = 0;
      long pinned = 0;
      long archived = 0;
      long trashed = 0;
      for (Capture c : captures.values()) {
        if (!ownerId.equals(c.ownerId())) continue;
        if (c.trashedAt() != null) {
          trashed++;
        } else if (c.archived()) {
          archived++;
        } else {
          total++;
          if (c.pinned()) pinned++;
        }
      }
      return new CaptureStats(total, pinned, archived, trashed);
    }

    @Override
    public List<CaptureTag> addUserTag(
        String ownerId, String captureId, String tagName, Instant now) {
      Capture current = captures.get(captureId);
      List<CaptureTag> next = new ArrayList<>();
      boolean replaced = false;
      for (CaptureTag tag : current.tags()) {
        if (tag.name().equalsIgnoreCase(tagName)) {
          next.add(new CaptureTag(tag.name(), TagOrigin.USER));
          replaced = true;
        } else {
          next.add(tag);
        }
      }
      if (!replaced) {
        next.add(new CaptureTag(tagName, TagOrigin.USER));
      }
      updateTags(current, next);
      return List.copyOf(next);
    }

    @Override
    public int removeTag(String ownerId, String captureId, String tagName) {
      Capture current = captures.get(captureId);
      List<CaptureTag> next =
          current.tags().stream().filter(t -> !t.name().equalsIgnoreCase(tagName)).toList();
      int removed = current.tags().size() - next.size();
      if (removed > 0) {
        updateTags(current, next);
      }
      return removed;
    }

    @Override
    public void replaceAiTags(
        String ownerId, String captureId, List<String> aiTagNames, Instant now) {
      Capture current = captures.get(captureId);
      if (current == null) return;
      List<CaptureTag> next = new ArrayList<>();
      for (CaptureTag tag : current.tags()) {
        if (tag.origin() == TagOrigin.USER) {
          next.add(tag);
        }
      }
      if (aiTagNames != null) {
        for (String name : aiTagNames) {
          boolean existsAsUser = next.stream().anyMatch(t -> t.name().equalsIgnoreCase(name));
          if (!existsAsUser) {
            next.add(new CaptureTag(name, TagOrigin.AI));
          }
        }
      }
      updateTags(current, next);
    }

    private void updateTags(Capture current, List<CaptureTag> tags) {
      captures.put(
          current.id(),
          new Capture(
              current.id(),
              current.ownerId(),
              current.kind(),
              current.rawText(),
              current.sourceUrl(),
              current.sourceHostname(),
              current.title(),
              current.pinned(),
              current.archived(),
              current.revision(),
              current.trashedAt(),
              current.createdAt(),
              current.updatedAt(),
              current.assets(),
              tags));
    }

    @Override
    public List<CaptureTagCount> listTagCounts(String ownerId, int limit) {
      Map<String, Long> counts = new LinkedHashMap<>();
      for (Capture c : captures.values()) {
        if (!ownerId.equals(c.ownerId()) || c.trashedAt() != null) continue;
        for (CaptureTag t : c.tags()) {
          counts.merge(t.name(), 1L, Long::sum);
        }
      }
      return counts.entrySet().stream()
          .sorted(
              Map.Entry.<String, Long>comparingByValue(Comparator.reverseOrder())
                  .thenComparing(e -> e.getKey().toLowerCase(Locale.ROOT)))
          .limit(limit)
          .map(e -> new CaptureTagCount(e.getKey(), e.getValue()))
          .toList();
    }

    @Override
    public Map<String, CaptureEntrySummary> entrySummaries(
        String ownerId, List<String> captureIds) {
      Map<String, CaptureEntrySummary> summaries = new HashMap<>();
      for (String captureId : captureIds) {
        List<CaptureEntry> timeline = listEntries(ownerId, captureId);
        if (!timeline.isEmpty()) {
          summaries.put(captureId, new CaptureEntrySummary(timeline.size(), timeline.getLast()));
        }
      }
      return summaries;
    }

    private List<CaptureEntry> listEntries(String ownerId, String captureId) {
      return entries.values().stream()
          .filter(e -> ownerId.equals(e.ownerId()) && captureId.equals(e.captureId()))
          .sorted(Comparator.comparing(CaptureEntry::createdAt).thenComparing(CaptureEntry::id))
          .toList();
    }

    @Override
    public void insertEntry(CaptureEntry entry) {
      entries.put(entry.id(), entry);
    }

    @Override
    public boolean updateEntry(
        String ownerId, String captureId, String entryId, String body, Instant updatedAt) {
      CaptureEntry existing = entries.get(entryId);
      if (existing == null
          || !ownerId.equals(existing.ownerId())
          || !captureId.equals(existing.captureId())) {
        return false;
      }
      entries.put(
          entryId,
          new CaptureEntry(
              existing.id(), ownerId, captureId, body, existing.createdAt(), updatedAt));
      return true;
    }

    @Override
    public boolean deleteEntry(String ownerId, String captureId, String entryId) {
      CaptureEntry existing = entries.get(entryId);
      if (existing == null
          || !ownerId.equals(existing.ownerId())
          || !captureId.equals(existing.captureId())) {
        return false;
      }
      entries.remove(entryId);
      return true;
    }

    @Override
    public boolean bumpRevision(String ownerId, String captureId, Instant updatedAt) {
      Capture current = captures.get(captureId);
      if (current == null || !ownerId.equals(current.ownerId()) || current.trashedAt() != null) {
        return false;
      }
      captures.put(
          captureId,
          new Capture(
              current.id(),
              current.ownerId(),
              current.kind(),
              current.rawText(),
              current.sourceUrl(),
              current.sourceHostname(),
              current.title(),
              current.pinned(),
              current.archived(),
              current.revision() + 1,
              current.trashedAt(),
              current.createdAt(),
              updatedAt,
              current.assets(),
              current.tags()));
      return true;
    }
  }

  public final class InMemorySnapshotRepository implements CaptureSnapshotRepository {
    private final Map<String, CaptureSnapshot> snapshots = new LinkedHashMap<>();

    void remove(String captureId) {
      snapshots.remove(captureId);
    }

    @Override
    public void upsertInitial(CaptureSnapshot snapshot) {
      snapshots.put(snapshot.captureId(), snapshot);
    }

    @Override
    public boolean scheduleRefresh(String ownerId, String captureId, Instant now) {
      CaptureSnapshot current = snapshots.get(captureId);
      CaptureSnapshot pending =
          CaptureSnapshot.builder()
              .captureId(captureId)
              .ownerId(ownerId)
              .status(SnapshotStatus.PENDING)
              .origin(SnapshotOrigin.SERVER)
              .title(current == null ? null : current.title())
              .attempts(0)
              .updatedAt(now)
              .build();
      snapshots.put(captureId, pending);
      return true;
    }

    @Override
    public List<CaptureSnapshot> listOwned(String ownerId, List<String> captureIds) {
      return captureIds.stream()
          .map(snapshots::get)
          .filter(s -> s != null && ownerId.equals(s.ownerId()))
          .toList();
    }

    @Override
    public Optional<CaptureSnapshot> findOwned(String ownerId, String captureId) {
      CaptureSnapshot s = snapshots.get(captureId);
      return s != null && ownerId.equals(s.ownerId()) ? Optional.of(s) : Optional.empty();
    }

    @Override
    public Optional<SnapshotJob> claim(String leaseOwner, Instant now, Instant leaseExpiresAt) {
      return Optional.empty();
    }

    @Override
    public boolean complete(SnapshotJob job, CaptureSnapshot result) {
      snapshots.put(result.captureId(), result);
      return true;
    }

    @Override
    public boolean scheduleRetry(
        SnapshotJob job, String errorCode, Instant nextAttemptAt, Instant now) {
      return true;
    }

    @Override
    public boolean releaseLease(SnapshotJob job, Instant now) {
      CaptureSnapshot current = snapshots.get(job.captureId());
      if (current == null || !job.ownerId().equals(current.ownerId())) {
        return false;
      }
      snapshots.put(
          job.captureId(),
          CaptureSnapshot.builder()
              .captureId(current.captureId())
              .ownerId(current.ownerId())
              .status(SnapshotStatus.PENDING)
              .origin(current.origin())
              .title(current.title())
              .description(current.description())
              .siteName(current.siteName())
              .author(current.author())
              .coverAssetId(current.coverAssetId())
              .coverWidth(current.coverWidth())
              .coverHeight(current.coverHeight())
              .coverImageUrl(current.coverImageUrl())
              .readableMarkdown(current.readableMarkdown())
              .errorCode(current.errorCode())
              .attempts(Math.max(0, current.attempts() - 1))
              .fetchedAt(current.fetchedAt())
              .updatedAt(now)
              .build());
      return true;
    }
  }

  public final class InMemoryEnrichmentRepository implements CaptureEnrichmentRepository {
    private final Map<String, CaptureEnrichment> store = new LinkedHashMap<>();

    void remove(String captureId) {
      store.remove(captureId);
    }

    @Override
    public void scheduleInitial(String ownerId, String captureId, Instant now) {
      CaptureEnrichment initial =
          CaptureEnrichment.builder()
              .captureId(captureId)
              .ownerId(ownerId)
              .status(EnrichmentStatus.PENDING)
              .attempts(0)
              .updatedAt(now)
              .build();
      store.putIfAbsent(captureId, initial);
    }

    @Override
    public boolean scheduleReEnrich(String ownerId, String captureId, Instant now) {
      CaptureEnrichment pending =
          CaptureEnrichment.builder()
              .captureId(captureId)
              .ownerId(ownerId)
              .status(EnrichmentStatus.PENDING)
              .attempts(0)
              .updatedAt(now)
              .build();
      store.put(captureId, pending);
      return true;
    }

    @Override
    public List<CaptureEnrichment> listOwned(String ownerId, List<String> captureIds) {
      return captureIds.stream()
          .map(store::get)
          .filter(e -> e != null && ownerId.equals(e.ownerId()))
          .toList();
    }

    @Override
    public Optional<CaptureEnrichment> findOwned(String ownerId, String captureId) {
      CaptureEnrichment e = store.get(captureId);
      return e != null && ownerId.equals(e.ownerId()) ? Optional.of(e) : Optional.empty();
    }

    @Override
    public Optional<EnrichmentJob> claim(String leaseOwner, Instant now, Instant leaseExpiresAt) {
      return Optional.empty();
    }

    @Override
    public boolean complete(EnrichmentJob job, CaptureEnrichment result) {
      store.put(result.captureId(), result);
      return true;
    }

    @Override
    public boolean scheduleRetry(
        EnrichmentJob job, String errorCode, Instant nextAttemptAt, Instant now) {
      return true;
    }

    @Override
    public boolean releaseLease(EnrichmentJob job, Instant now) {
      CaptureEnrichment current = store.get(job.captureId());
      if (current == null || !job.ownerId().equals(current.ownerId())) {
        return false;
      }
      store.put(
          job.captureId(),
          CaptureEnrichment.builder()
              .captureId(current.captureId())
              .ownerId(current.ownerId())
              .status(EnrichmentStatus.PENDING)
              .summary(current.summary())
              .imageCaption(current.imageCaption())
              .modelName(current.modelName())
              .errorCode(current.errorCode())
              .attempts(Math.max(0, current.attempts() - 1))
              .enrichedAt(current.enrichedAt())
              .updatedAt(now)
              .build());
      return true;
    }
  }
}
