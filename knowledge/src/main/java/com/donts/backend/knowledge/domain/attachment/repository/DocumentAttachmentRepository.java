package com.donts.backend.knowledge.domain.attachment.repository;

import com.donts.backend.knowledge.domain.attachment.model.DocumentAttachment;
import java.util.List;

public interface DocumentAttachmentRepository {
  boolean lockOwner(String ownerId);

  List<String> listAssetIds(String ownerId, String documentId, int limit);

  void bind(DocumentAttachment attachment);

  void unbind(String ownerId, String documentId, String assetId);
}
