package com.donts.backend.blog.domain.share;

import java.util.List;
import java.util.Optional;

/** 文章私密链接分享持久化端口。 */
public interface DocumentShareRepository {
  /** 在当前事务中获取账号级串行化咨询锁并核验账号存在。 */
  void lockOwner(String ownerId);

  /** 按归属账号与文档主键查询分享记录。 */
  Optional<DocumentShare> findByOwnerAndDocument(String ownerId, String documentId);

  /** 按分享令牌查询分享记录（匿名访问路径）。 */
  Optional<DocumentShare> findByToken(String token);

  /** 按最近更新时间倒序列出账号下全部文章分享记录。 */
  List<DocumentShare> listByOwner(String ownerId);

  /** 插入新分享记录。 */
  void insert(DocumentShare share);

  /** 按乐观锁期望修订号更新分享记录；修订不匹配时返回 false。 */
  boolean update(DocumentShare share, long expectedRevision);

  /** 删除指定文档的分享记录；记录不存在时返回 false。 */
  boolean deleteByOwnerAndDocument(String ownerId, String documentId);
}
