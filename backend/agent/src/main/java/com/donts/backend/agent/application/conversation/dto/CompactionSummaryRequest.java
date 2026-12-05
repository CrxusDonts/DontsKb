package com.donts.backend.agent.application.conversation.dto;

import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import java.util.List;
import lombok.Builder;

/**
 * 请求引擎层生成会话级交接摘要的不可变输入。
 *
 * @param ownerId 可信账号标识
 * @param modelVersion 已校验的不可变模型版本标识
 * @param options 绑定模型的执行选项
 * @param sourceTranscript 按时间排序的待压缩对话历史与前序摘要文本
 * @param instruction 可选用户保留重点说明，未指定时为 null
 * @param conversationId 可选所属会话标识（供可观测追踪聚合 Session）
 * @param effectiveSupportedEfforts 当前模型生效支持的思考强度列表，用于精确保底压缩降档
 */
@Builder
public record CompactionSummaryRequest(
    String ownerId,
    String modelVersion,
    ModelExecutionOptions options,
    String sourceTranscript,
    String instruction,
    String conversationId,
    List<String> effectiveSupportedEfforts) {
  public CompactionSummaryRequest {
    effectiveSupportedEfforts =
        effectiveSupportedEfforts == null ? List.of() : List.copyOf(effectiveSupportedEfforts);
  }

  public CompactionSummaryRequest(
      String ownerId,
      String modelVersion,
      ModelExecutionOptions options,
      String sourceTranscript,
      String instruction,
      String conversationId) {
    this(ownerId, modelVersion, options, sourceTranscript, instruction, conversationId, List.of());
  }
}
