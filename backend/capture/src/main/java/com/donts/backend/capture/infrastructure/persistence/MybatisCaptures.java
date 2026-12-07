package com.donts.backend.capture.infrastructure.persistence;

import com.donts.backend.capture.domain.model.Capture;
import com.donts.backend.capture.domain.model.CaptureAsset;
import com.donts.backend.capture.domain.model.CaptureCreationReceipt;
import com.donts.backend.capture.domain.model.CaptureEntry;
import com.donts.backend.capture.domain.model.CaptureEntrySummary;
import com.donts.backend.capture.domain.model.CaptureKind;
import com.donts.backend.capture.domain.model.CaptureListQuery;
import com.donts.backend.capture.domain.model.CapturePageCursor;
import com.donts.backend.capture.domain.model.CaptureStats;
import com.donts.backend.capture.domain.model.CaptureTag;
import com.donts.backend.capture.domain.model.CaptureTagCount;
import com.donts.backend.capture.domain.model.CaptureWithEntries;
import com.donts.backend.capture.domain.model.TagOrigin;
import com.donts.backend.capture.domain.repository.CaptureRepository;
import com.donts.backend.identity.api.OwnerLockApi;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/**
 * 基于 MyBatis 的收集卡片聚合根、标签、追记与创建回执持久化适配器。
 */
@Repository
@RequiredArgsConstructor
public class MybatisCaptures implements CaptureRepository {
  /**
   * 账号级串行化咨询锁作用域。
   */
  private static final String OWNER_LOCK_SCOPE = "capture";

  /**
   * 底层 MyBatis Mapper。
   */
  private final CaptureMapper mapper;

  /**
   * 跨模块账号事务锁接口。
   */
  private final OwnerLockApi ownerLocks;

  @Override
  public boolean lockOwner(String ownerId) {
    return ownerLocks.lockOwner(OWNER_LOCK_SCOPE, ownerId);
  }

  @Override
  public Optional<CaptureCreationReceipt> findCreation(String ownerId, String clientOperationId) {
    CaptureReceiptRow row = mapper.findReceipt(ownerId, clientOperationId);
    if (row == null) {
      return Optional.empty();
    }
    return Optional.of(new CaptureCreationReceipt(row.getRequestHash(), row.getCaptureId()));
  }

  @Override
  public void recordCreation(
      String ownerId, String clientOperationId, String requestHash, String captureId, Instant now) {
    mapper.insertReceipt(ownerId, clientOperationId, requestHash, captureId, now);
  }

  @Override
  public void insert(Capture capture) {
    mapper.insertCapture(toCaptureRow(capture));
    for (CaptureAsset asset : capture.assets()) {
      mapper.insertAsset(
          capture.ownerId(),
          capture.id(),
          asset.assetId(),
          asset.position(),
          asset.width(),
          asset.height());
    }
    for (CaptureTag tag : capture.tags()) {
      String tagId = ensureTagId(capture.ownerId(), tag.name(), capture.createdAt());
      if (tag.origin() == TagOrigin.USER) {
        mapper.upsertUserTagLink(capture.ownerId(), capture.id(), tagId, capture.createdAt());
      } else {
        mapper.insertAiTagLinkIfAbsent(capture.ownerId(), capture.id(), tagId, capture.createdAt());
      }
    }
  }

  @Override
  public Optional<Capture> findOwned(String ownerId, String captureId) {
    CaptureRow row = mapper.findCapture(ownerId, captureId);
    if (row == null) {
      return Optional.empty();
    }
    List<String> ids = List.of(captureId);
    List<CaptureAssetRow> assetRows = mapper.listAssetsByCaptureIds(ownerId, ids);
    List<CaptureTagRow> tagRows = mapper.listTagsByCaptureIds(ownerId, ids);
    return Optional.of(toDomain(row, assetRows, tagRows));
  }

  @Override
  public Optional<CaptureWithEntries> findOwnedWithEntries(String ownerId, String captureId) {
    return findOwned(ownerId, captureId)
        .map(
            capture -> {
              List<CaptureEntry> entries =
                  mapper.listEntries(ownerId, captureId).stream()
                      .map(MybatisCaptures::toEntry)
                      .toList();
              return new CaptureWithEntries(capture, entries);
            });
  }

  @Override
  public boolean update(Capture capture, long baseRevision) {
    return mapper.updateCapture(toCaptureRow(capture), baseRevision) > 0;
  }

  @Override
  @Transactional
  public boolean deleteTrashed(String ownerId, String captureId) {
    if (mapper.lockTrashedCaptureId(ownerId, captureId) == null) {
      return false;
    }
    mapper.deleteAssetsByCapture(ownerId, captureId);
    mapper.deleteCreationReceiptsByCapture(ownerId, captureId);
    mapper.deleteEnrichmentsByCapture(ownerId, captureId);
    mapper.deleteEntriesByCapture(ownerId, captureId);
    mapper.deleteSnapshotsByCapture(ownerId, captureId);
    mapper.deleteTagLinksByCapture(ownerId, captureId);
    return mapper.deleteTrashed(ownerId, captureId) > 0;
  }

  @Override
  public List<Capture> listOwned(
      String ownerId,
      CaptureListQuery query,
      CapturePageCursor cursor,
      String searchPattern,
      int fetchLimit) {
    boolean hasCursor = cursor != null;
    List<CaptureRow> rows =
        mapper.listOwned(
            ownerId,
            query.view().getCode(),
            query.kind() == null ? null : query.kind().getCode(),
            query.tag(),
            searchPattern,
            hasCursor,
            hasCursor && cursor.pinned(),
            hasCursor ? cursor.createdAt() : null,
            hasCursor ? cursor.trashedAt() : null,
            hasCursor ? cursor.id() : null,
            fetchLimit);
    if (rows.isEmpty()) {
      return List.of();
    }
    List<String> ids = rows.stream().map(CaptureRow::getId).toList();
    Map<String, List<CaptureAssetRow>> assetMap = new HashMap<>();
    for (CaptureAssetRow asset : mapper.listAssetsByCaptureIds(ownerId, ids)) {
      assetMap.computeIfAbsent(asset.getCaptureId(), _ -> new ArrayList<>()).add(asset);
    }
    Map<String, List<CaptureTagRow>> tagMap = new HashMap<>();
    for (CaptureTagRow tag : mapper.listTagsByCaptureIds(ownerId, ids)) {
      tagMap.computeIfAbsent(tag.getCaptureId(), _ -> new ArrayList<>()).add(tag);
    }
    return rows.stream()
        .map(
            row ->
                toDomain(
                    row,
                    assetMap.getOrDefault(row.getId(), List.of()),
                    tagMap.getOrDefault(row.getId(), List.of())))
        .toList();
  }

  @Override
  public CaptureStats stats(String ownerId) {
    CaptureStatsRow row = mapper.stats(ownerId);
    if (row == null) {
      return new CaptureStats(0L, 0L, 0L, 0L);
    }
    return new CaptureStats(row.getTotal(), row.getPinned(), row.getArchived(), row.getTrashed());
  }

  @Override
  public List<CaptureTag> addUserTag(
      String ownerId, String captureId, String tagName, Instant now) {
    String tagId = ensureTagId(ownerId, tagName, now);
    mapper.upsertUserTagLink(ownerId, captureId, tagId, now);
    return toTags(mapper.listTagsByCaptureIds(ownerId, List.of(captureId)));
  }

  @Override
  public int removeTag(String ownerId, String captureId, String tagName) {
    return mapper.deleteTagLink(ownerId, captureId, tagName);
  }

  @Override
  public void replaceAiTags(
      String ownerId, String captureId, List<String> aiTagNames, Instant now) {
    mapper.deleteAiTagLinks(ownerId, captureId);
    if (aiTagNames == null || aiTagNames.isEmpty()) {
      return;
    }
    for (String tagName : aiTagNames) {
      String tagId = ensureTagId(ownerId, tagName, now);
      mapper.insertAiTagLinkIfAbsent(ownerId, captureId, tagId, now);
    }
  }

  @Override
  public List<CaptureTagCount> listTagCounts(String ownerId, int limit) {
    return mapper.listTagCounts(ownerId, limit).stream()
        .map(row -> new CaptureTagCount(row.getName(), row.getCount()))
        .toList();
  }

  @Override
  public Map<String, CaptureEntrySummary> entrySummaries(String ownerId, List<String> captureIds) {
    if (captureIds.isEmpty()) {
      return Map.of();
    }
    Map<String, CaptureEntrySummary> summaries = new HashMap<>();
    for (CaptureEntrySummaryRow row : mapper.listEntrySummaries(ownerId, captureIds)) {
      summaries.put(row.getCaptureId(), new CaptureEntrySummary(row.getEntryCount(), toEntry(row)));
    }
    return summaries;
  }

  @Override
  public void insertEntry(CaptureEntry entry) {
    CaptureEntryRow row = new CaptureEntryRow();
    row.setId(entry.id());
    row.setOwnerId(entry.ownerId());
    row.setCaptureId(entry.captureId());
    row.setBody(entry.body());
    row.setCreatedAt(entry.createdAt());
    row.setUpdatedAt(entry.updatedAt());
    mapper.insertEntry(row);
  }

  @Override
  public boolean updateEntry(
      String ownerId, String captureId, String entryId, String body, Instant updatedAt) {
    return mapper.updateEntry(ownerId, captureId, entryId, body, updatedAt) > 0;
  }

  @Override
  public boolean deleteEntry(String ownerId, String captureId, String entryId) {
    return mapper.deleteEntry(ownerId, captureId, entryId) > 0;
  }

  @Override
  public boolean bumpRevision(String ownerId, String captureId, Instant updatedAt) {
    return mapper.bumpRevision(ownerId, captureId, updatedAt) > 0;
  }

  private String ensureTagId(String ownerId, String tagName, Instant now) {
    mapper.insertTagIfAbsent(UUID.randomUUID().toString(), ownerId, tagName, now);
    return mapper.findTagId(ownerId, tagName);
  }

  private static CaptureRow toCaptureRow(Capture capture) {
    CaptureRow row = new CaptureRow();
    row.setId(capture.id());
    row.setOwnerId(capture.ownerId());
    row.setKind(capture.kind().getCode());
    row.setRawText(capture.rawText());
    row.setSourceUrl(capture.sourceUrl());
    row.setSourceHostname(capture.sourceHostname());
    row.setTitle(capture.title());
    row.setPinned(capture.pinned());
    row.setArchived(capture.archived());
    row.setRevision(capture.revision());
    row.setTrashedAt(capture.trashedAt());
    row.setCreatedAt(capture.createdAt());
    row.setUpdatedAt(capture.updatedAt());
    return row;
  }

  private static Capture toDomain(
      CaptureRow row, List<CaptureAssetRow> assetRows, List<CaptureTagRow> tagRows) {
    return new Capture(
        row.getId(),
        row.getOwnerId(),
        CaptureKind.fromCode(row.getKind()),
        row.getRawText(),
        row.getSourceUrl(),
        row.getSourceHostname(),
        row.getTitle(),
        row.isPinned(),
        row.isArchived(),
        row.getRevision(),
        row.getTrashedAt(),
        row.getCreatedAt(),
        row.getUpdatedAt(),
        toAssets(assetRows),
        toTags(tagRows));
  }

  private static List<CaptureAsset> toAssets(List<CaptureAssetRow> rows) {
    return rows.stream()
        .map(
            row ->
                new CaptureAsset(
                    row.getAssetId(), row.getPosition(), row.getWidth(), row.getHeight()))
        .toList();
  }

  private static List<CaptureTag> toTags(List<CaptureTagRow> rows) {
    return rows.stream()
        .map(row -> new CaptureTag(row.getName(), TagOrigin.fromCode(row.getOrigin())))
        .toList();
  }

  private static CaptureEntry toEntry(CaptureEntryRow row) {
    return new CaptureEntry(
        row.getId(),
        row.getOwnerId(),
        row.getCaptureId(),
        row.getBody(),
        row.getCreatedAt(),
        row.getUpdatedAt());
  }
}
