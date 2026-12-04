package com.donts.backend.agent.infrastructure.engine.context;

import com.donts.backend.agent.application.execution.TraceText;
import com.donts.backend.agent.application.material.ExecutionResults;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.infrastructure.engine.AgentTool;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** 在模型请求边界执行 L1 零成本微压缩：将较早的可恢复只读或命令输出存根化，不修改框架权威状态。 */
@Component
@RequiredArgsConstructor
public class ToolResultProjection {
  /** 单条工具返回内联阈值（UTF-8 字节）：超过 8 KiB 且早于最近 4 次时触发折叠。 */
  private static final int SINGLE_INLINE_BYTES = 8 * 1024;

  /** 工具返回内联总量阈值（UTF-8 字节）：超过 96 KiB 时按从早到晚折叠较早可折叠条目。 */
  private static final int TOTAL_INLINE_BYTES = 96 * 1024;

  /** 严格保持完整内联的最近工具结果条数。 */
  private static final int PROTECTED_RECENT_RESULTS = 4;

  /** 折叠存根中附带的脱敏预览最大字符数。 */
  private static final int PREVIEW_MAX_CHARS = 160;

  /** 折叠存根类型标识。 */
  private static final String STUB_TYPE = "execution_result_ref";

  /**
   * 允许折叠的只读、联网、委派及命令输出工具集合。
   * 严格排除结构化编辑基准与提案/审批/回执类工具（如 read_document_blocks、read_block_source、
   * prepare_*、revise_*、inspect_*、apply_*、create_capture_note、ask_user、request_mcp_access）。
   */
  private static final Set<AgentTool> FOLDABLE_TOOLS =
      Set.of(
          AgentTool.SEARCH_KNOWLEDGE,
          AgentTool.READ_CAPTURE,
          AgentTool.QUERY_CONNECTION,
          AgentTool.READ_DOCUMENT,
          AgentTool.OPEN_REFERENCE,
          AgentTool.EXECUTE,
          AgentTool.READ_FILE,
          AgentTool.LIST_FILES,
          AgentTool.GLOB_FILES,
          AgentTool.GREP_FILES,
          AgentTool.TAVILY_SEARCH,
          AgentTool.TAVILY_EXTRACT,
          AgentTool.TAVILY_CRAWL,
          AgentTool.TAVILY_RESEARCH_RESULT,
          AgentTool.DELEGATE_TASKS,
          AgentTool.LIST_CONNECTION_TOOLS,
          AgentTool.LIST_CONNECTION_ACTIONS);

  /** 完整原文存储。 */
  private final ExecutionResults results;

  /** 旧目录没有恢复工具时原样保留；只替换与真实调用配对的旧结果。 */
  public List<Msg> project(RunLease lease, List<Msg> messages, boolean readerAuthorized) {
    return project(lease, messages, readerAuthorized, false);
  }

  /**
   * 压缩较早的可恢复工具结果：严格保护最近 4 次工具结果、失败结果、图片/非文本结果以及编辑与审批类工具。
   *
   * @param lease 当前运行租约
   * @param messages 即将发往模型的消息序列
   * @param readerAuthorized 当前工具箱是否允许调用 {@code read_execution_result}
   * @param delegated 是否为只读派生子 Agent 请求
   * @return 投影后的消息列表
   */
  public List<Msg> project(
      RunLease lease, List<Msg> messages, boolean readerAuthorized, boolean delegated) {
    if (!readerAuthorized || messages == null || messages.isEmpty()) {
      return messages;
    }
    // 1. 首遍扫描记录所有工具调用配对关系、重名冲突与当前内联文本字节总量。
    Map<String, String> calls = new HashMap<>();
    Set<String> ambiguous = new HashSet<>();
    int total = 0;
    long inlineBytes = 0;
    for (Msg message : messages) {
      for (ContentBlock block : message.getContent()) {
        if (block instanceof ToolUseBlock call && call.getId() != null) {
          if (calls.putIfAbsent(call.getId(), call.getName()) != null) {
            ambiguous.add(call.getId());
          }
        }
        if (block instanceof ToolResultBlock result) {
          total++;
          inlineBytes += textBytes(result);
        }
      }
    }
    // 2. 二遍按时间顺序折叠满足条件的较早结果，保留最近 4 次与全部受保护工具结果完整内联。
    int ordinal = 0;
    Map<String, String> preceding = new HashMap<>();
    List<Msg> projected = new ArrayList<>(messages.size());
    for (Msg message : messages) {
      List<ContentBlock> blocks = new ArrayList<>(message.getContent().size());
      boolean changed = false;
      for (ContentBlock block : message.getContent()) {
        if (block instanceof ToolUseBlock call && call.getId() != null) {
          preceding.putIfAbsent(call.getId(), call.getName());
        }
        if (block instanceof ToolResultBlock result) {
          ordinal++;
          ToolResultBlock replacement =
              fold(
                  lease,
                  result,
                  preceding,
                  ambiguous,
                  ordinal <= total - PROTECTED_RECENT_RESULTS,
                  inlineBytes > TOTAL_INLINE_BYTES);
          inlineBytes -= textBytes(result) - textBytes(replacement);
          blocks.add(replacement);
          changed |= replacement != result;
        } else {
          blocks.add(block);
        }
      }
      projected.add(changed ? message.withContent(blocks) : message);
    }
    return List.copyOf(projected);
  }

  private ToolResultBlock fold(
      RunLease lease,
      ToolResultBlock result,
      Map<String, String> calls,
      Set<String> ambiguous,
      boolean old,
      boolean overTarget) {
    String id = result.getId();
    if (!old
        || id == null
        || ambiguous.contains(id)
        || calls.get(id) == null
        || AgentTool.find(calls.get(id)).filter(FOLDABLE_TOOLS::contains).isEmpty()
        || !Objects.equals(result.getName(), calls.get(id))
        || result.getState() != ToolResultState.SUCCESS
        || result.getOutput().size() != 1
        || !(result.getOutput().getFirst() instanceof TextBlock text)) {
      return result;
    }
    String original = text.getText();
    if (original == null || isAlreadyFolded(original)) {
      return result;
    }
    int byteLength = original.getBytes(StandardCharsets.UTF_8).length;
    if (byteLength <= SINGLE_INLINE_BYTES && !overTarget) {
      return result;
    }
    String ref;
    try {
      ref = results.store(lease, id, original);
    } catch (BusinessException failure) {
      if (failure.getCode() == ErrorCode.DEPENDENCY_UNAVAILABLE
          || failure.getCode() == ErrorCode.PAYLOAD_TOO_LARGE) {
        return result;
      }
      throw failure;
    }
    Map<String, Object> stub = new LinkedHashMap<>();
    stub.put("type", STUB_TYPE);
    stub.put("resultRef", ref);
    stub.put("callId", id);
    stub.put("byteLength", byteLength);
    stub.put("preview", preview(original));
    String summary = JsonUtils.toJson(stub);
    TextBlock replacement = TextBlock.builder().text(summary).build();
    return ToolResultBlock.builder()
        .id(result.getId())
        .name(result.getName())
        .state(result.getState())
        .metadata(result.getMetadata())
        .output(replacement)
        .build();
  }

  private static boolean isAlreadyFolded(String text) {
    return text.length() <= 1024 && text.contains("\"type\":\"" + STUB_TYPE + "\"");
  }

  private static String preview(String original) {
    String scrubbed = TraceText.scrub(original);
    String normalized = scrubbed.replaceAll("\\s+", " ").strip();
    if (normalized.length() <= PREVIEW_MAX_CHARS) {
      return normalized;
    }
    return TraceText.limit(normalized, PREVIEW_MAX_CHARS - 1) + "…";
  }

  private long textBytes(ToolResultBlock result) {
    long bytes = 0;
    for (ContentBlock block : result.getOutput()) {
      if (block instanceof TextBlock text && text.getText() != null) {
        bytes += text.getText().getBytes(StandardCharsets.UTF_8).length;
      }
    }
    return bytes;
  }
}
