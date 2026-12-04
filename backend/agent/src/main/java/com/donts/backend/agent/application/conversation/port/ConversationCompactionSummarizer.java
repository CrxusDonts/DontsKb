package com.donts.backend.agent.application.conversation.port;

import com.donts.backend.agent.application.conversation.dto.CompactionSummaryRequest;
import java.util.concurrent.CompletableFuture;

/** 在有界阻塞调度器与共享模型门禁下异步生成会话级交接摘要的引擎端口。 */
public interface ConversationCompactionSummarizer {
  /**
   * 执行单次无工具模型调用，将较早对话历史浓缩为不超过 8,000 字符的结构化交接摘要。
   *
   * @param request 不可变的模型版本、历史文本与可选保留重点请求
   * @return 异步完成后的交接摘要正文
   */
  CompletableFuture<String> summarize(CompactionSummaryRequest request);
}
