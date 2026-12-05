package com.donts.backend.agent.application.conversation;

import com.donts.backend.agent.application.conversation.dto.CompactableHistory;
import com.donts.backend.agent.application.execution.TraceText;
import com.donts.backend.agent.domain.task.model.ConversationExchange;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.Objects;
import org.apache.commons.lang3.StringUtils;

/** 会话手动压缩的指令校验、请求指纹计算、源历史计量与摘要正文格式化协作者。 */
final class CompactionTranscriptFormatter {
  /** 喂给摘要模型的历史文本最大字符数，防止超长历史触发模型自身超窗。 */
  private static final int MAX_TRANSCRIPT_CHARS = 200_000;

  /** 单条问答文本在摘要输入中的最大字符数。 */
  private static final int MAX_SINGLE_TURN_CHARS = 12_000;

  /** 终态完成状态编码。 */
  private static final String STATUS_COMPLETED = "completed";

  private CompactionTranscriptFormatter() {}

  /**
   * 规范化可选保留重点说明，阻断超长或包含 NUL 字符的输入。
   *
   * @param raw 原始保留重点说明，可为空
   * @return 规范化后的说明，空白返回 null
   */
  static String normalizeInstruction(String raw) {
    if (raw == null) {
      return null;
    }
    String stripped = raw.strip();
    if (stripped.isEmpty()) {
      return null;
    }
    if (stripped.codePointCount(0, stripped.length())
            > ConversationCompactionService.MAX_INSTRUCTION_CODE_POINTS
        || stripped.indexOf('\u0000') >= 0) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return stripped;
  }

  /**
   * 清洗并裁剪模型生成的交接摘要，确保满足落库长度上限且非空白。
   *
   * @param raw 模型返回的原始摘要文本
   * @return 清洗并截断后的有效摘要
   */
  static String normalizeSummary(String raw) {
    if (raw == null) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    String clean =
        TraceText.limit(
            TraceText.scrub(raw.strip()), ConversationCompactionService.MAX_SUMMARY_CHARS);
    if (StringUtils.isBlank(clean)) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    return clean;
  }

  /**
   * 计算手动压缩请求的幂等指纹。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 目标会话标识
   * @param operationId 幂等操作标识
   * @param instruction 规范化后的保留重点，可为空
   * @return SHA-256 十六进制请求指纹
   */
  static String fingerprint(
      String ownerId, String conversationId, String operationId, String instruction) {
    String normalized = Objects.requireNonNullElse(instruction, "");
    return ContentDigests.sha256(
        ownerId + ":" + conversationId + ":" + operationId + ":" + normalized);
  }

  /**
   * 统计待压缩历史片段的原始总字符数。
   *
   * @param slice 待压缩历史片段
   * @return 饱和上限为 {@link Integer#MAX_VALUE} 的字符总数
   */
  static int measureSourceChars(CompactableHistory slice) {
    long total = slice.priorSummary() == null ? 0L : slice.priorSummary().length();
    for (ConversationExchange exchange : slice.exchanges()) {
      total += exchange.question() == null ? 0L : exchange.question().length();
      total += exchange.answer() == null ? 0L : exchange.answer().length();
      total += exchange.reason() == null ? 0L : exchange.reason().length();
    }
    return (int) Math.min(Integer.MAX_VALUE, total);
  }

  /**
   * 将前序压缩摘要与增量对话轮次格式化为有界摘要输入文本。
   *
   * @param slice 待压缩历史片段
   * @return 格式化后的文本
   */
  static String formatSourceTranscript(CompactableHistory slice) {
    StringBuilder out = new StringBuilder();
    if (StringUtils.isNotBlank(slice.priorSummary())) {
      out.append("### 前序压缩摘要\n").append(boundTurnText(slice.priorSummary())).append("\n\n");
    }
    int turn = 0;
    for (ConversationExchange exchange : slice.exchanges()) {
      turn++;
      if (out.length() >= MAX_TRANSCRIPT_CHARS) {
        break;
      }
      StringBuilder block = new StringBuilder();
      block.append("### 第 ").append(turn).append(" 轮");
      if (exchange.status() != null && !STATUS_COMPLETED.equals(exchange.status())) {
        block.append("（状态：").append(exchange.status());
        if (StringUtils.isNotBlank(exchange.reason())) {
          block.append("，原因：").append(exchange.reason());
        }
        block.append("）");
      }
      block.append('\n');
      if (StringUtils.isNotBlank(exchange.question())) {
        block.append("用户：").append(boundTurnText(exchange.question())).append('\n');
      }
      if (StringUtils.isNotBlank(exchange.answer())) {
        block.append("助手：").append(boundTurnText(exchange.answer())).append('\n');
      }
      block.append('\n');
      int remaining = MAX_TRANSCRIPT_CHARS - out.length();
      if (block.length() > remaining) {
        out.append(TraceText.limit(block.toString(), remaining));
        break;
      }
      out.append(block);
    }
    return out.toString().strip();
  }

  private static String boundTurnText(String text) {
    String safe = TraceText.scrub(text);
    if (safe.length() <= MAX_SINGLE_TURN_CHARS) {
      return safe;
    }
    return TraceText.limit(safe, MAX_SINGLE_TURN_CHARS) + "…[已截断]";
  }
}
