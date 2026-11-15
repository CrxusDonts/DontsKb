package com.donts.backend.agent.domain.task.service;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.commonmark.node.AbstractVisitor;
import org.commonmark.node.Link;
import org.commonmark.parser.Parser;

public final class ResearchPolicy {
  /**
   * 识别回答中材料身份引用的协议模式。
   */
  private static final Pattern CITATION = Pattern.compile("dontskb-material:([a-zA-Z0-9-]+)");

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

  public static boolean citationsValid(String answer, Set<String> materials) {
    // 至少存在一条材料引用，且所有引用都必须对应任务已冻结的材料身份。
    Matcher matcher = CITATION.matcher(answer);
    boolean found = false;
    while (matcher.find()) {
      found = true;
      if (!materials.contains(matcher.group(1))) {
        return false;
      }
    }
    return found;
  }

  public static boolean currentCitationsValid(String answer, Set<String> materials) {
    boolean[] valid = {true};
    Parser.builder()
        .build()
        .parse(answer)
        .accept(
            new AbstractVisitor() {
              @Override
              public void visit(Link link) {
                String destination = link.getDestination();
                String prefix = "dontskb-material:";
                if (destination.regionMatches(true, 0, prefix, 0, prefix.length())
                    && !materials.contains(destination.substring(prefix.length()))) {
                  valid[0] = false;
                }
                visitChildren(link);
              }
            });
    return valid[0];
  }

  public static boolean passed(
      boolean covered, boolean grounded, boolean limitations, List<String> missing) {
    return covered && grounded && limitations && missing != null && missing.isEmpty();
  }
}
