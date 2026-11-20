package com.donts.backend.capture.infrastructure.persistence;

import com.donts.backend.capture.domain.model.*;
import com.donts.backend.capture.domain.repository.CaptureRepository;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.OwnerLockApi;
import java.net.URI;
import java.time.Instant;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

@Repository
@RequiredArgsConstructor
public class MybatisCaptures implements CaptureRepository {
  /**
   * 跨模块账号串行化锁作用域。
   */
  private static final String LOCK_SCOPE = "capture";

  /**
   * 卡片与引用、创建回执的事务内 SQL 边界。
   */
  private final CaptureMapper mapper;

  /**
   * 账号存在性与串行化咨询锁契约。
   */
  private final OwnerLockApi ownerLocks;

  @Override
  public boolean lockOwner(String ownerId) {
    return ownerLocks.lockOwner(LOCK_SCOPE, ownerId);
  }

  @Override
  public Optional<CaptureCreationReceipt> findCreation(String ownerId, String operationId) {
    CaptureReceiptRow row = mapper.findCreation(ownerId, operationId);
    if (row == null) {
      return Optional.empty();
    }
    CaptureRow snapshot = JsonUtils.fromJson(row.snapshotJson(), CaptureRow.class);
    Capture original = fromRow(snapshot);
    return Optional.of(new CaptureCreationReceipt(row.requestHash(), original));
  }

  @Override
  public void recordCreation(
      String ownerId, String operationId, String requestHash, Capture original) {
    CaptureRow snapshot = toRow(original);
    String snapshotJson = JsonUtils.toJson(snapshot);
    mapper.recordCreation(ownerId, operationId, original.id(), requestHash, snapshotJson);
  }

  @Override
  public void insert(Capture capture) {
    CaptureRow row = toRow(capture);
    mapper.insert(row);
    if (!capture.assetIds().isEmpty()) {
      mapper.insertAssets(capture.ownerId(), capture.id(), capture.assetIds());
    }
  }

  @Override
  public Optional<Capture> findOwned(String ownerId, String captureId) {
    CaptureRow row = mapper.findOwned(ownerId, captureId);
    return Optional.ofNullable(row).map(this::fromRow);
  }

  @Override
  public boolean update(Capture capture, long baseRevision) {
    CaptureRow row = toRow(capture);
    return mapper.update(row, baseRevision) == 1;
  }

  @Override
  public void replaceDocumentLinks(String ownerId, String captureId, List<String> documentIds) {
    mapper.deleteDocumentLinks(ownerId, captureId);
    if (!documentIds.isEmpty()) {
      mapper.insertDocumentLinks(ownerId, captureId, documentIds);
    }
  }

  @Override
  public List<String> replaceTags(
      String ownerId, String captureId, List<String> tags, Instant now) {
    mapper.deleteTagLinks(ownerId, captureId);
    if (tags == null || tags.isEmpty()) {
      return List.of();
    }
    List<String> lowerNames =
        tags.stream().map(tag -> tag.toLowerCase(Locale.ROOT)).distinct().toList();
    Map<String, CaptureTagRow> existing = new HashMap<>();
    for (CaptureTagRow row : mapper.findTagsByLowerNames(ownerId, lowerNames)) {
      existing.put(row.name().toLowerCase(Locale.ROOT), row);
    }
    for (String tag : tags) {
      String lower = tag.toLowerCase(Locale.ROOT);
      if (!existing.containsKey(lower)) {
        mapper.insertTagIgnoreConflict(UUID.randomUUID().toString(), ownerId, tag, now);
      }
    }
    List<CaptureTagRow> resolved = mapper.findTagsByLowerNames(ownerId, lowerNames);
    List<CaptureTagRow> sorted =
        resolved.stream()
            .sorted(
                Comparator.comparing((CaptureTagRow row) -> row.name().toLowerCase(Locale.ROOT))
                    .thenComparing(CaptureTagRow::name))
            .toList();
    List<String> tagIds = sorted.stream().map(CaptureTagRow::id).toList();
    if (!tagIds.isEmpty()) {
      mapper.insertTagLinks(ownerId, captureId, tagIds, now);
    }
    return sorted.stream().map(CaptureTagRow::name).toList();
  }

  @Override
  public List<CaptureTagCount> listTagCounts(String ownerId, int limit) {
    return mapper.listTagCounts(ownerId, limit).stream()
        .map(row -> new CaptureTagCount(row.name(), row.count()))
        .toList();
  }

  @Override
  public List<DuplicateCaptureSummary> listDuplicateCapturesByUrl(
      String ownerId, String sourceUrl, String excludeCaptureId, int limit) {
    return mapper.listDuplicateCapturesByUrl(ownerId, sourceUrl, excludeCaptureId, limit).stream()
        .map(
            row ->
                new DuplicateCaptureSummary(
                    row.getId(),
                    CaptureKind.fromCode(row.getKind()),
                    row.getRawText(),
                    row.getSourceUrl(),
                    row.getUserTitle(),
                    OrganizationState.fromCode(row.getOrganizationState()),
                    row.getCreatedAt()))
        .toList();
  }

  @Override
  public long countOwned(String ownerId, CaptureQuery query) {
    return mapper.countOwned(ownerId, query);
  }

  @Override
  public List<Capture> listOwned(String ownerId, CaptureQuery query) {
    List<CaptureRow> rows = mapper.listOwned(ownerId, query);
    return rows.stream().map(this::fromRow).toList();
  }

  private Capture fromRow(CaptureRow row) {
    String id = row.getId();
    String ownerId = row.getOwnerId();
    CaptureKind kind = CaptureKind.fromCode(row.getKind());
    CaptureSource source = CaptureSource.fromCode(row.getSource());
    OrganizationState organization = OrganizationState.fromCode(row.getOrganizationState());
    OrganizationState archivedFrom =
        row.getArchivedFrom() == null ? null : OrganizationState.fromCode(row.getArchivedFrom());
    String[] assetIds = JsonUtils.fromJson(row.getAssetIdsJson(), String[].class);
    List<String> assetReferences = Arrays.asList(assetIds);
    String[] documentIds = JsonUtils.fromJson(row.getDocumentIdsJson(), String[].class);
    List<String> documentReferences = Arrays.asList(documentIds);
    List<String> tags =
        row.getTagsJson() == null
            ? List.of()
            : Arrays.asList(JsonUtils.fromJson(row.getTagsJson(), String[].class));
    return new Capture(
        id,
        ownerId,
        kind,
        source,
        row.getRawText(),
        row.getSourceUrl(),
        row.getUserTitle(),
        row.getNote(),
        organization,
        archivedFrom,
        row.getRevision(),
        row.getTrashedAt(),
        row.getCreatedAt(),
        row.getUpdatedAt(),
        assetReferences,
        documentReferences,
        tags);
  }

  private CaptureRow toRow(Capture capture) {
    CaptureRow row = new CaptureRow();
    row.setId(capture.id());
    row.setOwnerId(capture.ownerId());
    row.setKind(capture.kind().getCode());
    row.setSource(capture.source().getCode());
    row.setRawText(capture.rawText());
    row.setSourceUrl(capture.sourceUrl());
    row.setSourceHostname(
        capture.sourceUrl() == null
            ? null
            : URI.create(capture.sourceUrl()).getHost().toLowerCase(Locale.ROOT));
    row.setUserTitle(capture.userTitle());
    row.setNote(capture.note());
    row.setOrganizationState(capture.organizationState().getCode());
    row.setArchivedFrom(capture.archivedFrom() == null ? null : capture.archivedFrom().getCode());
    row.setRevision(capture.revision());
    row.setTrashedAt(capture.trashedAt());
    row.setCreatedAt(capture.createdAt());
    row.setUpdatedAt(capture.updatedAt());
    String assetIdsJson = JsonUtils.toJson(capture.assetIds());
    row.setAssetIdsJson(assetIdsJson);
    String documentIdsJson = JsonUtils.toJson(capture.documentIds());
    row.setDocumentIdsJson(documentIdsJson);
    String tagsJson = JsonUtils.toJson(capture.tags());
    row.setTagsJson(tagsJson);
    return row;
  }
}
