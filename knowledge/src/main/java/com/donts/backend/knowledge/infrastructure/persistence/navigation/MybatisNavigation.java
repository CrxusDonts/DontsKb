package com.donts.backend.knowledge.infrastructure.persistence.navigation;

import com.donts.backend.knowledge.domain.tree.model.NavigationEntry;
import com.donts.backend.knowledge.domain.tree.model.NavigationNode;
import com.donts.backend.knowledge.domain.tree.repository.NavigationRepository;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

@Repository
@RequiredArgsConstructor
public class MybatisNavigation implements NavigationRepository {
  /**
   * 归属 SQL、账号行锁和批量导航写入的 MyBatis 适配器。
   */
  private final NavigationMapper mapper;

  @Override
  public boolean lockOwner(String ownerId) {
    // 非键更新锁互斥同账号移动，兼容新建文档外键校验持有的 KEY SHARE 锁。
    return mapper.lockOwner(ownerId) != null;
  }

  @Override
  public List<NavigationEntry> listOwned(String ownerId, int limit) {
    return mapper.listOwned(ownerId, limit);
  }

  @Override
  public void saveOwned(String ownerId, List<NavigationNode> nodes) {
    if (!nodes.isEmpty() && mapper.saveOwned(ownerId, nodes) != nodes.size()) {
      throw new IllegalStateException("导航位置未完整保存");
    }
  }
}
