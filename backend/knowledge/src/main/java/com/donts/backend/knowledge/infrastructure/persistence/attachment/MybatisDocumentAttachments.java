package com.donts.backend.knowledge.infrastructure.persistence.attachment;

import com.donts.backend.identity.api.OwnerLockApi;
import com.donts.backend.knowledge.domain.attachment.model.DocumentAttachment;
import com.donts.backend.knowledge.domain.attachment.repository.DocumentAttachmentRepository;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

@Repository
@RequiredArgsConstructor
public class MybatisDocumentAttachments implements DocumentAttachmentRepository {
  /**
   * 跨模块账号串行化锁作用域。
   */
  private static final String LOCK_SCOPE = "knowledge";

  /**
   * 显式归属 SQL 与附件关联写入边界，参与调用方事务。
   */
  private final DocumentAttachmentMapper mapper;

  /**
   * 账号存在性与事务级咨询锁契约。
   */
  private final OwnerLockApi ownerLocks;

  @Override
  public boolean lockOwner(String ownerId) {
    return ownerLocks.lockOwner(LOCK_SCOPE, ownerId);
  }

  @Override
  public List<String> listAssetIds(String ownerId, String documentId, int limit) {
    return mapper.listAssetIds(ownerId, documentId, limit);
  }

  @Override
  public void bind(DocumentAttachment attachment) {
    mapper.bind(attachment);
  }

  @Override
  public void unbind(String ownerId, String documentId, String assetId) {
    mapper.unbind(ownerId, documentId, assetId);
  }
}
