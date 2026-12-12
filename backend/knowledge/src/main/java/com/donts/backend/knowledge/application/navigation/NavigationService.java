package com.donts.backend.knowledge.application.navigation;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.domain.tree.model.NavigationEntry;
import com.donts.backend.knowledge.domain.tree.model.NavigationNode;
import com.donts.backend.knowledge.domain.tree.repository.NavigationRepository;
import com.donts.backend.knowledge.domain.tree.service.DocumentTree;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class NavigationService {
  /**
   * 读取页面树，并在账号锁内保存导航位置。
   */
  private final NavigationRepository navigation;

  public List<NavigationNode> list(String ownerId) {
    // 单条查询提供同一数据库快照，多取一条以明确检测总量超限。
    List<NavigationEntry> entries = navigation.listOwned(ownerId, DocumentTree.MAX_DOCUMENTS + 1);
    DocumentTree tree = new DocumentTree(entries);
    return tree.nodes();
  }

  @Transactional
  public List<NavigationNode> move(
      String ownerId, String documentId, String parentId, int position) {
    // 1. 同账号移动先获得事务咨询锁，再读取树；锁保持到本事务提交或回滚。
    if (!navigation.lockOwner(ownerId)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    List<NavigationEntry> entries = navigation.listOwned(ownerId, DocumentTree.MAX_DOCUMENTS + 1);
    DocumentTree tree = new DocumentTree(entries);

    // 2. 在完整有界快照内校验归属、环和位置，任一拒绝均不产生部分写入。
    List<NavigationNode> snapshot = tree.move(documentId, parentId, position);

    // 3. 只写入位置变化的节点，仍返回完整快照供客户端更新导航。
    List<NavigationNode> changes = DocumentTree.changedPositions(entries, snapshot);
    if (!changes.isEmpty()) {
      navigation.saveOwned(ownerId, changes);
    }
    return snapshot;
  }
}
