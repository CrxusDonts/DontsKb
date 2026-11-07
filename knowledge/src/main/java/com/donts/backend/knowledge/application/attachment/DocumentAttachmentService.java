package com.donts.backend.knowledge.application.attachment;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.application.document.DocumentService;
import com.donts.backend.knowledge.domain.attachment.model.DocumentAttachment;
import com.donts.backend.knowledge.domain.attachment.repository.DocumentAttachmentRepository;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
@ConditionalOnProperty(prefix = "backend.asset", name = "enabled", havingValue = "true")
public class DocumentAttachmentService {
  /** 当前文档归属与活动状态的统一校验入口。 */
  private final DocumentService documents;

  /** 附件模块公开能力，只按可信归属获取元数据。 */
  private final AssetApi assets;

  /** 文档附件关联的有界读取、账号行锁及写入边界。 */
  private final DocumentAttachmentRepository attachments;

  /** 首次绑定时刻的可控业务时钟。 */
  private final Clock clock;

  public List<AssetView> list(String ownerId, String documentId) {
    // 先拒绝外归属或回收站文档，再批量读取关联附件，不逐个调用 get 形成 N+1。
    return assets.listOwned(ownerId, listIds(ownerId, documentId));
  }

  /** 导出一致快照只读取关联标识，所有文件元数据稍后跨页面一次汇总查询。 */
  public List<String> listIds(String ownerId, String documentId) {
    documents.get(ownerId, documentId);
    List<String> ids =
        attachments.listAssetIds(ownerId, documentId, DocumentAttachment.MAX_ATTACHMENTS + 1);
    if (ids.size() > DocumentAttachment.MAX_ATTACHMENTS) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return List.copyOf(ids);
  }

  /** 同事务恢复离线批次的手工附件，完整预检后再写关联，不改变正文修订或历史。 */
  @Transactional
  public void bindBatch(String ownerId, Map<String, List<String>> requested) {
    if (requested == null || requested.isEmpty() || requested.size() > 100) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (!attachments.lockOwner(ownerId)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    Set<String> uniqueAssets = new LinkedHashSet<>();
    List<DocumentAttachment> additions = new ArrayList<>();
    Instant now = clock.instant();
    // 1. 页面活动/归属、完整数量及全部资源一次检查，任一缺失不能先绑定部分集合。
    for (Map.Entry<String, List<String>> entry : requested.entrySet()) {
      List<String> ids = entry.getValue();
      if (ids == null
          || ids.size() > DocumentAttachment.MAX_ATTACHMENTS
          || new HashSet<>(ids).size() != ids.size()) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      List<String> existing = listIds(ownerId, entry.getKey());
      Set<String> merged = new HashSet<>(existing);
      for (String id : ids) {
        try {
          if (id == null || !UUID.fromString(id).toString().equalsIgnoreCase(id)) {
            throw new BusinessException(ErrorCode.INVALID_INPUT);
          }
        } catch (IllegalArgumentException invalid) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
        uniqueAssets.add(id);
        if (merged.add(id)) {
          additions.add(
              new DocumentAttachment(
                  ownerId, entry.getKey(), id, now.plusNanos(additions.size() * 1000L)));
        }
      }
      if (merged.size() > DocumentAttachment.MAX_ATTACHMENTS) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }
    validateBatchAssets(ownerId, uniqueAssets);
    // 2. 已持有相同账号行锁；来源顺序使用微秒精度递增的绑定时间稳定恢复。
    for (DocumentAttachment attachment : additions) {
      attachments.bind(attachment);
    }
  }

  /** 检查整批唯一资源预算，并通过一次元数据查询确认完整归属。 */
  private void validateBatchAssets(String ownerId, Set<String> uniqueAssets) {
    if (uniqueAssets.size() > 100) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    List<AssetView> metadata =
        uniqueAssets.isEmpty()
            ? List.of()
            : assets.listOwned(ownerId, new ArrayList<>(uniqueAssets));
    Set<String> found = new HashSet<>();
    for (AssetView asset : metadata) {
      found.add(asset.id());
    }
    if (metadata.size() != uniqueAssets.size() || !found.equals(uniqueAssets)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
  }

  @Transactional
  public AssetView bind(String ownerId, String documentId, String assetId) {
    // 1. 先锁账号再校验活动文档与附件归属，与移动、回收站操作使用同一锁边界。
    if (!attachments.lockOwner(ownerId)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    documents.get(ownerId, documentId);
    if (assetId == null || assetId.isBlank() || assetId.length() > 36) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    AssetView asset = assets.get(ownerId, assetId);

    // 2. 重复绑定不写入也不改变原排序；仅新增关联受 100 个唯一附件上限限制。
    List<String> ids =
        attachments.listAssetIds(ownerId, documentId, DocumentAttachment.MAX_ATTACHMENTS + 1);
    if (ids.size() > DocumentAttachment.MAX_ATTACHMENTS) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (ids.contains(assetId)) {
      return asset;
    }
    if (ids.size() >= DocumentAttachment.MAX_ATTACHMENTS) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    attachments.bind(new DocumentAttachment(ownerId, documentId, assetId, clock.instant()));
    return asset;
  }

  @Transactional
  public void unbind(String ownerId, String documentId, String assetId) {
    // 先在账号锁内验证双方归属和文档活动状态，只删除确切关联，不删除原始资源。
    if (!attachments.lockOwner(ownerId)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    documents.get(ownerId, documentId);
    if (assetId == null || assetId.isBlank() || assetId.length() > 36) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    assets.get(ownerId, assetId);
    attachments.unbind(ownerId, documentId, assetId);
  }
}
