package com.donts.backend.agent.application.embedding.port;

/** 语义检索索引进度只读统计端口。 */
public interface EmbeddingProgressReader {
  /** 统计账号当前所有未撤销个人记忆总数。 */
  int countTotalMemories(String ownerId);

  /** 统计账号按当前指纹已完成向量化的个人记忆数。 */
  int countIndexedMemories(String ownerId, String fingerprint);

  /** 统计账号纳入历史情景索引范围（最新最多 2000 条）的任务总数。 */
  int countTotalEpisodes(String ownerId);

  /** 统计账号按当前指纹已完成向量化的历史任务数。 */
  int countIndexedEpisodes(String ownerId, String fingerprint);

  /** 查询该账号任意已有向量记录的最近维度，用于进程重启后恢复活跃维度提示。 */
  Integer findLatestActiveDimension(String ownerId, String fingerprintPrefixHint);
}
