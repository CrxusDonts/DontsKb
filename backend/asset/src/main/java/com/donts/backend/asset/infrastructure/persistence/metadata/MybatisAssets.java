package com.donts.backend.asset.infrastructure.persistence.metadata;

import com.donts.backend.asset.api.AssetReferenceChecker;
import com.donts.backend.asset.api.placement.*;
import com.donts.backend.asset.domain.model.Asset;
import com.donts.backend.asset.domain.model.AssetState;
import com.donts.backend.asset.domain.repository.AssetRepository;
import com.donts.backend.common.json.JsonUtils;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

@Repository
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

  /**
   * 可选跨模块附件引用检查器，确保无外键场景下仍不会误删被引用附件。
   */
  private final ObjectProvider<AssetReferenceChecker> referenceCheckers;

  /**
   * 供 Spring 装配的完整构造器。
   *
   * @param mapper 附件元数据 Mapper
   * @param referenceCheckers 可选跨模块附件引用检查器提供者
   */
  @Autowired
  public MybatisAssets(
      AssetMapper mapper, ObjectProvider<AssetReferenceChecker> referenceCheckers) {
    this.mapper = mapper;
    this.referenceCheckers = referenceCheckers;
  }

  /**
   * 仅依赖附件表自身的兼容构造器（供不装配跨模块检查器的测试使用）。
   *
   * @param mapper 附件元数据 Mapper
   */
  public MybatisAssets(AssetMapper mapper) {
    this(mapper, null);
  }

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
  @Transactional
  public boolean deleteOwnedIfUnreferenced(String ownerId, String assetId) {
    if (referenceCheckers != null) {
      for (AssetReferenceChecker checker : referenceCheckers) {
        if (checker.isReferenced(ownerId, assetId)) {
          return false;
        }
      }
    }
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
