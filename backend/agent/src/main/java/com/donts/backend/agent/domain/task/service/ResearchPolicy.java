package com.donts.backend.agent.domain.task.service;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashSet;
import java.util.Set;
import org.commonmark.node.AbstractVisitor;
import org.commonmark.node.Link;
import org.commonmark.parser.Parser;

public final class ResearchPolicy {
  /** CommonMark 解析器在解析之间不保存文档状态。 */
  private static final Parser MARKDOWN = Parser.builder().build();

  private ResearchPolicy() {}

  public static int materialBytes(String body) {
    int bytes = body.getBytes(StandardCharsets.UTF_8).length;
    if (bytes > 65536) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    return bytes;
  }

  /** 网页正文保持完整；仍受单次供应商响应与任务累计预算约束。 */
  public static int webMaterialBytes(String body) {
    int bytes = body.getBytes(StandardCharsets.UTF_8).length;
    if (bytes > 1048576) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    return bytes;
  }

  public static void materialBudget(int count, long bytes) {
    if (count > 20 || bytes > 1048576L) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
  }

  /** 返回正文实际引用、且在当前目标修订中尚无阅读证据的材料，按首次出现顺序排列。 */
  public static Set<String> missingCitations(String answer, Set<String> readMaterialIds) {
    Set<String> missing = citedMaterialIds(answer);
    missing.removeAll(readMaterialIds);
    return missing;
  }

  /** 只从 Markdown 链接提取材料，正文、代码示例里的协议文本不构成引用。 */
  public static Set<String> citedMaterialIds(String answer) {
    Set<String> ids = new LinkedHashSet<>();
    if (answer == null || answer.isEmpty()) {
      return ids;
    }
    MARKDOWN
        .parse(answer)
        .accept(
            new AbstractVisitor() {
              @Override
              public void visit(Link link) {
                String destination = link.getDestination();
                String prefix = "dontskb-material:";
                if (destination.regionMatches(true, 0, prefix, 0, prefix.length())) {
                  ids.add(destination.substring(prefix.length()));
                }
                visitChildren(link);
              }
            });
    return ids;
  }
}
