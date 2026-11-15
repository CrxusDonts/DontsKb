package com.donts.backend.agent.infrastructure.engine.context;

import com.donts.backend.agent.application.material.ExecutionResults;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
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
  /** 仅限确认的只读工具；编辑基准、审批和正式回执均不在此列。 */
  private static final Set<AgentTool> READS =
      Set.of(AgentTool.SEARCH_KNOWLEDGE, AgentTool.READ_CAPTURE, AgentTool.QUERY_CONNECTION);

  /** 完整原文存储。 */
  private final ExecutionResults results;

  /** 旧目录没有恢复工具时原样保留；只替换与真实调用配对的旧结果。 */
  public List<Msg> project(ExecutionLease lease, List<Msg> messages, boolean readerAuthorized) {
    if (!readerAuthorized) {
      return messages;
    }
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
      ExecutionLease lease,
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
        || AgentTool.find(calls.get(id)).filter(READS::contains).isEmpty()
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
