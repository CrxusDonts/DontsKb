package com.donts.backend.agent.infrastructure.engine;

import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.execution.port.RunControl;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.StreamSink;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskStreamStore;
import com.donts.backend.agent.infrastructure.engine.trace.ExecutionMessages;
import java.util.Locale;
import java.util.Set;
import org.apache.commons.lang3.StringUtils;

/**
 * 模型正文输出触及 {@code MAX_TOKENS} 截断后的状态分析与恢复指令构造器。
 *
 * <p>区分两类场景：
 *
 * <ul>
 *   <li>未闭合的代码围栏（尤其是 {@code dontskb-*}、{@code mermaid}、{@code html}、{@code json}）或过短残缺输出：
 *       丢弃已流式片段，避免半截结构化块留在聊天流中，并引导模型改道沙箱脚本生成 {@code outputs/*.html} 或精简内联规模；
 *   <li>闭合围栏之外的足量自然语言正文截断（不少于 200 字符）：保留前半段流式正文，携带截断末尾片段指令模型无缝精炼续写。
 * </ul>
 */
public final class MaxTokensRecovery {
  /** 视为可保留并无缝续写的最小正文字符数。 */
  static final int MIN_PRESERVABLE_PROSE_CHARS = 200;

  /** 续写提示中附带的截断末尾字符数上限。 */
  static final int CONTINUATION_TAIL_CHARS = 200;

  /** 残缺围栏诊断中附带的末尾片段字符数上限。 */
  private static final int BROKEN_TAIL_CHARS = 120;

  /** 未声明语言时的代码围栏默认显示名。 */
  private static final String DEFAULT_FENCE_LABEL = "代码块";

  /** 高风险结构化或富表达围栏语言集合。 */
  private static final Set<String> STRUCTURED_FENCES =
      Set.of(
          "dontskb-timeline",
          "dontskb-widget",
          "dontskb-chart",
          "dontskb-metrics",
          "dontskb-tabs",
          "dontskb-mindmap",
          "mermaid",
          "html",
          "json",
          "svg",
          "xml",
          "yaml");

  private MaxTokensRecovery() {}

  /**
   * 分析被 {@code MAX_TOKENS} 截断的助手流式文本，生成丢弃/保留判定、恢复提示词与断点轨迹摘要。
   *
   * @param partialText 截断前已流式累积的助手正文文本，可为空
   * @param sandboxEnabled 当前任务是否启用沙箱工作区与 {@code publish_output} 能力
   * @return 结构化恢复方案
   */
  public static RecoveryPlan analyze(String partialText, boolean sandboxEnabled) {
    String raw = partialText == null ? "" : partialText;
    String trimmed = raw.strip();
    int length = trimmed.length();
    FenceState fence = inspectFenceState(raw);
    if (fence.unclosed()) {
      String instruction =
          buildBrokenFenceInstruction(fence.language(), length, raw, sandboxEnabled);
      String summary = formatTruncationSummary(true, fence.language(), length, sandboxEnabled);
      return new RecoveryPlan(true, true, fence.language(), length, instruction, summary);
    }
    if (length < MIN_PRESERVABLE_PROSE_CHARS) {
      String instruction = buildShortBrokenInstruction(length, sandboxEnabled);
      String summary = formatTruncationSummary(false, "", length, sandboxEnabled);
      return new RecoveryPlan(true, false, "", length, instruction, summary);
    }
    String instruction = buildContinuationInstruction(length, raw, sandboxEnabled);
    String summary = formatTruncationSummary(false, "", length, sandboxEnabled);
    return new RecoveryPlan(false, false, "", length, instruction, summary);
  }

  /**
   * 判断指定围栏语言是否属于结构化或富表达代码块。
   *
   * @param language 小写或原始围栏语言标识
   * @return 命中结构化围栏集合返回 {@code true}
   */
  public static boolean isStructuredFence(String language) {
    if (StringUtils.isBlank(language)) {
      return false;
    }
    return STRUCTURED_FENCES.contains(language.strip().toLowerCase(Locale.ROOT));
  }

  /**
   * 按恢复方案格式化写入执行轨迹与断点恢复上下文的精简中文截断摘要（稳定控制在 500 字符以内）。
   *
   * @param plan 已生成的恢复方案
   * @param sandboxEnabled 当前任务是否启用沙箱能力
   * @return 精简中文截断摘要
   */
  public static String formatTruncationSummary(RecoveryPlan plan, boolean sandboxEnabled) {
    if (plan == null) {
      return formatTruncationSummary(false, "", 0, sandboxEnabled);
    }
    return formatTruncationSummary(
        plan.unclosedFence(), plan.fenceLanguage(), plan.partialLength(), sandboxEnabled);
  }

  /**
   * 合并保留的前半段正文与续写结果，避免单侧为空时引入多余空白。
   *
   * @param preservedPrefix 已保留并展示给用户的前半段正文
   * @param continuation 续写阶段生成的后半段正文
   * @return 完整合并后的答复文本
   */
  public static String joinContinuation(String preservedPrefix, String continuation) {
    if (StringUtils.isBlank(preservedPrefix)) {
      return continuation;
    }
    if (StringUtils.isBlank(continuation)) {
      return preservedPrefix;
    }
    return preservedPrefix + continuation;
  }

  /**
   * 评估一次阶段异常是否可走正文 {@code MAX_TOKENS} 恢复重试；不可重试或已重试过时清理残缺流并落库截断轨迹。
   *
   * @param incomplete 异常链中提取的模型不完整输出异常，可为空
   * @param runInput 当前运行输入
   * @param partialText 本阶段最后一次模型调用已流式输出的助手正文
   * @param maxTokensRetried 本次运行是否已执行过一次输出上限恢复重试
   * @param stream 当前运行流汇聚器
   * @param streams 流消息持久化端口
   * @param budgets 任务预算存储端口
   * @param history 执行轨迹存储端口
   * @param control 运行取消与租约控制句柄
   * @return 允许执行恢复重试时返回恢复方案，否则返回 {@code null}
   */
  static RecoveryPlan recoverOrRecord(
      IncompleteModelOutputException incomplete,
      RunInput runInput,
      String partialText,
      boolean maxTokensRetried,
      StreamSink stream,
      TaskStreamStore streams,
      TaskBudgetStore budgets,
      ExecutionHistoryStore history,
      RunControl control) {
    if (incomplete == null
        || incomplete.getReason() != IncompleteModelOutputException.Reason.MAX_TOKENS
        || incomplete.isToolOutput()) {
      return null;
    }
    RunLease lease = runInput.lease();
    RecoveryPlan plan = analyze(partialText, runInput.capabilities().sandboxEnabled());
    if (!maxTokensRetried
        && incomplete.canReplanAfterTruncation()
        && control.keepRunning()
        && hasRemainingBudget(budgets, lease)) {
      stream.boundary();
      if (plan.discardPartial()) {
        streams.discardAnswer(lease);
      } else {
        streams.retryAnswer(lease);
      }
      return plan;
    }
    stream.boundary();
    if (plan.discardPartial()) {
      streams.discardAnswer(lease);
    }
    try {
      ExecutionMessages.recordTruncation(history, lease, plan.truncationSummary());
    } catch (RuntimeException ignored) {
      /* 轨迹写入受租约或并发状态阻断时，不掩盖原始 MAX_TOKENS 失败原因。 */
    }
    return null;
  }

  private static boolean hasRemainingBudget(TaskBudgetStore budgets, RunLease lease) {
    if (budgets == null) {
      return true;
    }
    ExecutionBudgetRemaining remaining = budgets.remaining(lease);
    return remaining != null && remaining.modelRequests() > 0 && remaining.activeMillis() > 0;
  }

  private static String buildBrokenFenceInstruction(
      String fenceLanguage, int length, String raw, boolean sandboxEnabled) {
    String blockLabel = formatFenceLabel(fenceLanguage);
    String tail = compactTail(raw, BROKEN_TAIL_CHARS);
    StringBuilder out = new StringBuilder();
    out.append("上一轮输出在 ")
        .append(blockLabel)
        .append(" 内触及单次输出上限被截断（已输出约 ")
        .append(length)
        .append(" 字符");
    if (StringUtils.isNotBlank(tail)) {
      out.append("，截断处末尾：`").append(tail).append("`");
    }
    out.append("），残缺回复已丢弃。\n");
    out.append("严禁在聊天正文中重新硬写超大 JSON 或超长内联代码块。\n");
    if (sandboxEnabled) {
      out.append(
          "若当前任务涉及大数据集或全量明细（如超过 25 条逐条时间线、清单或多维交互视图），请直接用沙箱脚本将已读材料整理生成自包含交互页 `outputs/*.html` 并调用 `publish_output` 交付，聊天正文只提供精炼摘要与产物入口；若无需独立页面，请精简条目数量（内联时间线不超过 25 条）在单次输出预算内完整输出。");
    } else {
      out.append(
          "请精简条目数量（如合并同类项、按阶段概括，内联时间线不超过 25 条）或改用紧凑摘要结构，确保在单次输出预算内完整收尾；若确实需要全量交互明细页，请先交付精炼摘要并提示开启沙箱工作区生成完整 HTML 页面。");
    }
    return out.toString();
  }

  private static String buildShortBrokenInstruction(int length, boolean sandboxEnabled) {
    StringBuilder out = new StringBuilder();
    if (length == 0) {
      out.append("上一轮在生成有效可见正文前即触及单次输出上限被截断，残缺回复已丢弃。\n");
    } else {
      out.append("上一轮仅输出约 ").append(length).append(" 字符即触及单次输出上限被截断，残缺回复已丢弃。\n");
    }
    out.append("严禁在聊天正文中硬写超大 JSON 或超长内联代码块。");
    if (sandboxEnabled) {
      out.append(
          "若需交付大数据集或全量明细，请直接用沙箱脚本生成 `outputs/*.html` 并调用 `publish_output` 交付，聊天正文只保留精炼摘要与产物入口；否则请直接输出精简完整的正文回复。");
    } else {
      out.append("请精简输出结构并压缩条目数量，确保在单次输出预算内完整收尾。");
    }
    return out.toString();
  }

  private static String buildContinuationInstruction(
      int length, String raw, boolean sandboxEnabled) {
    String tail = rawTail(raw, CONTINUATION_TAIL_CHARS);
    StringBuilder out = new StringBuilder();
    out.append("上一轮正文输出在约 ")
        .append(length)
        .append(" 字符处触及单次输出上限被截断，前半部分已保留并展示给用户。截断处末尾如下：\n<<<\n")
        .append(tail)
        .append("\n>>>\n")
        .append("请从上述截断处无缝续写剩余内容并尽快精炼收尾：\n")
        .append("- 严禁重复已输出的前文内容、标题或开头；\n");
    if (sandboxEnabled) {
      out.append(
          "- 严禁在续写中内联超大 JSON 或超长代码块；若后续涉及大数据集或全量明细，改用沙箱脚本生成 `outputs/*.html` 并调用 `publish_output` 交付。");
    } else {
      out.append("- 严禁在续写中内联超大 JSON 或超长代码块，请以紧凑结构在单次预算内完整收尾。");
    }
    return out.toString();
  }

  private static String formatTruncationSummary(
      boolean unclosedFence, String fenceLanguage, int length, boolean sandboxEnabled) {
    StringBuilder out = new StringBuilder();
    out.append("[输出上限截断] ");
    if (unclosedFence) {
      String blockLabel = formatFenceLabel(fenceLanguage);
      out.append("上次生成在 ")
          .append(blockLabel)
          .append(" 内达到单次输出上限被中断（已输出约 ")
          .append(length)
          .append(" 字符）。继续执行时严禁在聊天正文中重试超大 JSON 或超长内联代码块；");
    } else {
      out.append("上次生成在输出约 ").append(length).append(" 字符后达到单次输出上限被中断。继续执行时请勿重复前文或内联超长代码块；");
    }
    if (sandboxEnabled) {
      out.append(
          "若需大数据集或全量明细，请直接用沙箱脚本整理已读材料生成 `outputs/*.html` 并调用 `publish_output` 交付，聊天正文只保留精炼摘要与入口。");
    } else {
      out.append("请精简条目数量（内联时间线不超过 25 条）并在单次输出预算内完整收尾。");
    }
    return out.toString();
  }

  private static FenceState inspectFenceState(String text) {
    if (StringUtils.isEmpty(text)) {
      return new FenceState(false, "");
    }
    boolean inFence = false;
    char activeChar = 0;
    int activeLength = 0;
    String activeLanguage = "";
    int pos = 0;
    int len = text.length();
    while (pos < len) {
      int end = text.indexOf('\n', pos);
      if (end < 0) {
        end = len;
      }
      int lineEnd = end > pos && text.charAt(end - 1) == '\r' ? end - 1 : end;
      String line = text.substring(pos, lineEnd);
      pos = end + 1;
      String trimmed = stripLeadingIndent(line);
      if (!inFence) {
        FenceOpening opening = parseOpening(trimmed);
        if (opening != null) {
          inFence = true;
          activeChar = opening.marker();
          activeLength = opening.length();
          activeLanguage = opening.language();
        }
      } else if (isClosingFence(trimmed, activeChar, activeLength)) {
        inFence = false;
        activeChar = 0;
        activeLength = 0;
        activeLanguage = "";
      }
    }
    return new FenceState(inFence, activeLanguage);
  }

  private static String stripLeadingIndent(String line) {
    int i = 0;
    int max = Math.min(line.length(), 4);
    while (i < max && (line.charAt(i) == ' ' || line.charAt(i) == '\t')) {
      i++;
    }
    return line.substring(i);
  }

  private static FenceOpening parseOpening(String trimmed) {
    if (trimmed.length() < 3) {
      return null;
    }
    char ch = trimmed.charAt(0);
    if (ch != '`' && ch != '~') {
      return null;
    }
    int count = 0;
    while (count < trimmed.length() && trimmed.charAt(count) == ch) {
      count++;
    }
    if (count < 3) {
      return null;
    }
    String info = trimmed.substring(count).strip();
    if (ch == '`' && info.indexOf('`') >= 0) {
      return null;
    }
    String language = extractLanguageToken(info);
    return new FenceOpening(ch, count, language);
  }

  private static boolean isClosingFence(String trimmed, char fenceChar, int minLength) {
    if (trimmed.length() < minLength || trimmed.charAt(0) != fenceChar) {
      return false;
    }
    int count = 0;
    while (count < trimmed.length() && trimmed.charAt(count) == fenceChar) {
      count++;
    }
    return count >= minLength && trimmed.substring(count).isBlank();
  }

  private static String extractLanguageToken(String info) {
    if (StringUtils.isBlank(info)) {
      return "";
    }
    int end = 0;
    while (end < info.length() && !Character.isWhitespace(info.charAt(end))) {
      end++;
    }
    return info.substring(0, end).toLowerCase(Locale.ROOT);
  }

  private static String rawTail(String raw, int maxChars) {
    String trimmedEnd = StringUtils.stripEnd(raw, null);
    if (trimmedEnd.length() <= maxChars) {
      return trimmedEnd;
    }
    return trimmedEnd.substring(trimmedEnd.length() - maxChars);
  }

  private static String formatFenceLabel(String fenceLanguage) {
    return StringUtils.isBlank(fenceLanguage)
        ? DEFAULT_FENCE_LABEL
        : "`" + fenceLanguage + "` " + DEFAULT_FENCE_LABEL;
  }

  private static String compactTail(String raw, int maxChars) {
    String tail = rawTail(raw, maxChars);
    return tail.replace("\r\n", " ")
        .replace('\n', ' ')
        .replace('\r', ' ')
        .replace('`', '\'')
        .strip();
  }

  /**
   * 扫描 Markdown 正文末尾后的围栏闭合状态。
   *
   * @param unclosed 文本末尾是否仍位于未闭合的代码围栏中
   * @param language 未闭合围栏的小写语言标识，无围栏时为空字符串
   */
  private record FenceState(boolean unclosed, String language) {}

  /**
   * 单行代码围栏起始标记解析结果。
   *
   * @param marker 围栏字符（反引号或波浪线）
   * @param length 连续起始标记字符数量
   * @param language 规范化后的小写语言标识，未指定时为空字符串
   */
  private record FenceOpening(char marker, int length, String language) {}

  /**
   * 单次输出触及 {@code MAX_TOKENS} 后的恢复决策与提示词方案。
   *
   * @param discardPartial 是否应丢弃残缺的已流式输出
   * @param unclosedFence 截断位置是否处于未闭合的代码围栏内
   * @param fenceLanguage 未闭合代码围栏的小写语言标识，无围栏时为空字符串
   * @param partialLength 截断前已流式输出的非空白正文字符数
   * @param recoveryInstruction 注入下一轮模型推理的中文恢复指令
   * @param truncationSummary 写入执行轨迹与断点恢复上下文的精简截断说明
   */
  public record RecoveryPlan(
      boolean discardPartial,
      boolean unclosedFence,
      String fenceLanguage,
      int partialLength,
      String recoveryInstruction,
      String truncationSummary) {}
}
