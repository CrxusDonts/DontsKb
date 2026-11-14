package com.donts.backend.agent.infrastructure.engine.completion;

import com.donts.backend.agent.infrastructure.engine.completion.model.DocumentReadEvidence;
import com.donts.backend.agent.infrastructure.engine.contentedit.EditTools;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.*;
import java.util.*;
import java.util.stream.Collectors;
import org.springframework.stereotype.Component;

/**
 * 从当前隔离的 Harness 上下文提取工具结果，不采信用户或模型自报的读取声明。
 */
@Component
public class DocumentReadEvidenceReader {
  /**
   * 避免重复读取或长任务向自检注入无界历史。
   */
  private static final int MAX_READS = 10;

  /**
   * 为原生结构及其JSON转义预留的单条摘录上限。
   */
  private static final int MAX_EXCERPT = 4000;

  public List<DocumentReadEvidence> read(List<Msg> context, int characterBudget) {
    List<DocumentReadEvidence> evidence = new ArrayList<>();
    Set<String> seen = new HashSet<>();
    int remaining = characterBudget - 2;
    for (Msg message : context.reversed()) {
      if (message.getRole() != MsgRole.TOOL) {
        continue;
      }
      for (ToolResultBlock result : message.getContentBlocks(ToolResultBlock.class)) {
        if (!EditTools.READ.equals(result.getName())
            || result.getState() != ToolResultState.SUCCESS) {
          continue;
        }
        String snapshot =
            result.getOutput().stream()
                .filter(TextBlock.class::isInstance)
                .map(TextBlock.class::cast)
                .map(TextBlock::getText)
                .collect(Collectors.joining());
        Map<?, ?> data;
        try {
          data = JsonUtils.fromJson(snapshot, Map.class);
        } catch (RuntimeException invalid) {
          continue;
        }
        if (!(data.get("id") instanceof String id)
            || !(data.get("revision") instanceof Number revision)
            || revision.longValue() < 1
            || revision.doubleValue() != revision.longValue()
            || !seen.add(id + ":" + revision.longValue())) {
          continue;
        }
        int length = Math.min(snapshot.length(), Math.min(MAX_EXCERPT, Math.max(0, remaining)));
        while (length > 0) {
          if (Character.isHighSurrogate(snapshot.charAt(length - 1))) {
            length--;
          }
          DocumentReadEvidence item =
              new DocumentReadEvidence(
                  id,
                  revision.longValue(),
                  snapshot.substring(0, length),
                  length < snapshot.length(),
                  "仅证明该工具成功返回此修订的原生结构；摘录截断不表示工具读取截断。读取不代表本次已完成全文语义或外部事实核验。");
          int cost = JsonUtils.toJson(item).length() + 1;
          if (cost <= remaining) {
            evidence.add(item);
            remaining -= cost;
            break;
          }
          length /= 2;
        }
        if (evidence.size() == MAX_READS || remaining <= 0) {
          return List.copyOf(evidence);
        }
      }
    }
    return List.copyOf(evidence);
  }
}
