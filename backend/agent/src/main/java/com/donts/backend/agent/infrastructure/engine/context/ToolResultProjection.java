package com.donts.backend.agent.infrastructure.engine.context;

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

/** 在模型请求边界压缩可恢复的旧只读结果，不修改框架权威状态。 */
@Component
@RequiredArgsConstructor
public class ToolResultProjection {
  /** 父任务允许折叠的只读工具；保留 read_document 作为潜在编辑基准不折叠。 */
  private static final Set<AgentTool> READS =
      Set.of(AgentTool.SEARCH_KNOWLEDGE, AgentTool.READ_CAPTURE, AgentTool.QUERY_CONNECTION);

  /** 只读子 Agent 无写入能力，额外允许折叠较早的文档与会话引用读取结果防止撑爆上下文。 */
  private static final Set<AgentTool> DELEGATED_READS =
      Set.of(
          AgentTool.SEARCH_KNOWLEDGE,
          AgentTool.READ_CAPTURE,
          AgentTool.QUERY_CONNECTION,
          AgentTool.READ_DOCUMENT,
          AgentTool.OPEN_REFERENCE);

  /** 完整原文存储。 */
  private final ExecutionResults results;

  /** 旧目录没有恢复工具时原样保留；只替换与真实调用配对的旧结果。 */
  public List<Msg> project(RunLease lease, List<Msg> messages, boolean readerAuthorized) {
    return project(lease, messages, readerAuthorized, false);
  }

  /**
   * 按运行角色压缩可恢复的旧只读工具结果；子 Agent 模式额外折叠旧的 {@code read_document} 与 {@code open_reference}。
   *
   * @param lease 当前运行租约
   * @param messages 即将发往模型的消息序列
   * @param readerAuthorized 当前工具箱是否允许调用 {@code read_execution_result}
   * @param delegated 是否为只读派生子 Agent 请求
   * @return 投影后的消息列表
   */
  public List<Msg> project(
      RunLease lease, List<Msg> messages, boolean readerAuthorized, boolean delegated) {
    if (!readerAuthorized) {
      return messages;
    }
    Set<AgentTool> foldable = delegated ? DELEGATED_READS : READS;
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
                  foldable,
                  ordinal <= total - 4,
                  inlineBytes > 128 * 1024);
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
      Set<AgentTool> foldable,
      boolean old,
      boolean overTarget) {
    String id = result.getId();
    if (!old
        || id == null
        || ambiguous.contains(id)
        || calls.get(id) == null
        || AgentTool.find(calls.get(id)).filter(foldable::contains).isEmpty()
        || !Objects.equals(result.getName(), calls.get(id))
        || result.getState() != ToolResultState.SUCCESS
        || result.getOutput().size() != 1
        || !(result.getOutput().getFirst() instanceof TextBlock text)) {
      return result;
    }
    String original = text.getText();
    if (original == null
        || (original.getBytes(StandardCharsets.UTF_8).length <= 8192 && !overTarget)) {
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
    String summary =
        JsonUtils.toJson(
            Map.of(
                "type",
                "execution_result_ref",
                "resultRef",
                ref,
                "callId",
                id,
                "byteLength",
                original.getBytes(StandardCharsets.UTF_8).length));
    TextBlock replacement = TextBlock.builder().text(summary).build();
    return ToolResultBlock.builder()
        .id(result.getId())
        .name(result.getName())
        .state(result.getState())
        .metadata(result.getMetadata())
        .output(replacement)
        .build();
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
