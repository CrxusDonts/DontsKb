package com.donts.backend.asset.infrastructure.persistence.metadata;

import com.donts.backend.asset.api.placement.*;
import com.donts.backend.asset.domain.model.Asset;
import com.donts.backend.asset.domain.model.AssetState;
import com.donts.backend.asset.domain.repository.AssetRepository;
import com.donts.backend.common.json.JsonUtils;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Repository;

@Repository
@RequiredArgsConstructor
public class MybatisAssets implements AssetRepository {
  /**
   * 放置位置 JSON 字段：目录角色。
   */
  private static final String AREA_KEY = "area";

  /**
   * 放置位置 JSON 字段：相对路径。
   */
  private static final String RELATIVE_PATH_KEY = "relativePath";

  /**
   * 写入附件元数据，并按可信账号限定读取范围。
   */
  private final AssetMapper mapper;

  @Override
  public void insert(Asset asset) {
    AssetRow row = row(asset);
    if (mapper.insert(row) != 1) {
      throw new IllegalStateException("附件元数据未完整保存");
    }
  }

  private AssetRow row(Asset asset) {
    AssetRow row = new AssetRow();
    row.setId(asset.id());
    row.setOwnerId(asset.ownerId());
    row.setObjectKey(asset.objectKey());
    row.setFileName(asset.fileName());
    row.setContentType(asset.contentType());
    row.setSize(asset.size());
    row.setSha256(asset.sha256());
    row.setState(asset.state().getCode());
    row.setCreatedAt(asset.createdAt());
    return row;
  }

  @Override
  public void insertPlaced(Asset asset, AssetPlacement placement) {
    Map<String, Object> stored =
        switch (placement) {
          case TaskFilePlacement task ->
              Map.of(
                  "conversationId",
                  task.conversationId(),
                  "taskId",
                  task.taskId(),
                  AREA_KEY,
                  task.area().getCode(),
                  "slotId",
                  task.slotId(),
                  RELATIVE_PATH_KEY,
                  task.relativePath());
          case ArtifactFilePlacement artifact ->
              Map.of(
                  "artifactId",
                  artifact.artifactId(),
                  "version",
                  artifact.version(),
                  AREA_KEY,
                  artifact.area().getCode(),
                  RELATIVE_PATH_KEY,
                  artifact.relativePath());
        };
    String json = JsonUtils.toJson(stored);
    AssetRow row = row(asset);
    mapper.insertPlaced(row, json);
  }

  @Override
  public Optional<Asset> findOwned(String ownerId, String assetId) {
    AssetRow row = mapper.findOwned(ownerId, assetId);
    if (row == null) {
      return Optional.empty();
    }
    return Optional.of(toAsset(row));
  }

  @Override
  public List<Asset> listOwned(String ownerId, List<String> assetIds) {
    if (assetIds.isEmpty()) {
      return List.of();
    }
    List<AssetRow> rows = mapper.listOwned(ownerId, assetIds);
    return rows.stream().map(this::toAsset).toList();
  }

  @Override
  public boolean deleteOwnedIfUnreferenced(String ownerId, String assetId) {
    try {
      return mapper.deleteOwnedIfUnreferenced(ownerId, assetId) == 1;
    } catch (DataIntegrityViolationException stillReferenced) {
      return false;
    }
  }

  private Asset toAsset(AssetRow row) {
    return new Asset(
        row.getId(),
        row.getOwnerId(),
        row.getObjectKey(),
        row.getFileName(),
        row.getContentType(),
        row.getSize(),
        row.getSha256(),
        AssetState.fromCode(row.getState()),
        row.getCreatedAt());
  }
}
