package com.donts.backend.agent.application.memory.port;

import com.donts.backend.agent.application.memory.dto.EpisodeMemoryHit;
import com.donts.backend.agent.application.memory.dto.EpisodeSearchQuery;
import java.util.List;
import java.util.UUID;

/** 跨会话情景记忆持久化检索端口。 */
public interface EpisodeMemoryStore {
  /**
   * 在校验账号归属与记忆开关后，执行混合检索（稀疏 + 稠密 + RRF + 时间衰减）或纯时间窗口近况浏览。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 当前会话标识（检索结果排除本会话）
   * @param query 已校验并完成结构化分词的检索请求
   * @return 最多 8 条按最终相关性或近况排序的历史任务命中项
   */
  List<EpisodeMemoryHit> search(UUID ownerId, UUID conversationId, EpisodeSearchQuery query);
}
