package com.donts.backend.capture.infrastructure.persistence;

import com.donts.backend.capture.domain.model.Capture;
import com.donts.backend.capture.domain.model.CaptureCreationReceipt;
import com.donts.backend.capture.domain.model.CaptureKind;
import com.donts.backend.capture.domain.model.CaptureQuery;
import com.donts.backend.capture.domain.model.CaptureSource;
import com.donts.backend.capture.domain.model.OrganizationState;
import com.donts.backend.capture.domain.repository.CaptureRepository;
import com.donts.backend.common.json.JsonUtils;
import java.net.URI;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

@Repository
@RequiredArgsConstructor
public class MybatisCaptures implements CaptureRepository {
  /**
   * 卡片与引用、创建回执的事务内 SQL 边界。
   */
  private final CaptureMapper mapper;

  @Override
  public boolean lockOwner(String ownerId) {
    return mapper.lockOwner(ownerId) != null;
  }

  @Override
  public Optional<CaptureCreationReceipt> findCreation(String ownerId, String operationId) {
    CaptureReceiptRow row = mapper.findCreation(ownerId, operationId);
    if (row == null) {
      return Optional.empty();
    }
    Capture original = fromRow(JsonUtils.fromJson(row.snapshotJson(), CaptureRow.class));
    return Optional.of(new CaptureCreationReceipt(row.requestHash(), original));
  }

  @Override
  public void recordCreation(
      String ownerId, String operationId, String requestHash, Capture original) {
    mapper.recordCreation(
        ownerId, operationId, original.id(), requestHash, JsonUtils.toJson(toRow(original)));
  }

  @Override
  public void insert(Capture capture) {
    mapper.insert(toRow(capture));
    if (!capture.assetIds().isEmpty()) {
      mapper.insertAssets(capture.ownerId(), capture.id(), capture.assetIds());
    }
  }

  @Override
  public Optional<Capture> findOwned(String ownerId, String captureId) {
    return Optional.ofNullable(mapper.findOwned(ownerId, captureId)).map(this::fromRow);
  }

  @Override
  public boolean update(Capture capture, long baseRevision) {
    return mapper.update(toRow(capture), baseRevision) == 1;
  }

  @Override
  public void replaceDocumentLinks(String ownerId, String captureId, List<String> documentIds) {
    mapper.deleteDocumentLinks(ownerId, captureId);
    if (!documentIds.isEmpty()) {
      mapper.insertDocumentLinks(ownerId, captureId, documentIds);
    }
  }

  @Override
  public long countOwned(String ownerId, CaptureQuery query) {
    return mapper.countOwned(ownerId, query);
  }

  @Override
  public List<Capture> listOwned(String ownerId, CaptureQuery query) {
    return mapper.listOwned(ownerId, query).stream().map(this::fromRow).toList();
  }

  private Capture fromRow(CaptureRow row) {
    return new Capture(
        row.getId(),
        row.getOwnerId(),
        CaptureKind.fromCode(row.getKind()),
        CaptureSource.fromCode(row.getSource()),
        row.getRawText(),
        row.getSourceUrl(),
        row.getUserTitle(),
        row.getNote(),
        OrganizationState.fromCode(row.getOrganizationState()),
        row.getArchivedFrom() == null ? null : OrganizationState.fromCode(row.getArchivedFrom()),
        row.getRevision(),
        row.getTrashedAt(),
        row.getCreatedAt(),
        row.getUpdatedAt(),
        Arrays.asList(JsonUtils.fromJson(row.getAssetIdsJson(), String[].class)),
        Arrays.asList(JsonUtils.fromJson(row.getDocumentIdsJson(), String[].class)));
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
    row.setAssetIdsJson(JsonUtils.toJson(capture.assetIds()));
    row.setDocumentIdsJson(JsonUtils.toJson(capture.documentIds()));
    return row;
  }
}
