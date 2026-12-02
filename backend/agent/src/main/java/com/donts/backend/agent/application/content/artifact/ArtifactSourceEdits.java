package com.donts.backend.agent.application.content.artifact;

import com.donts.backend.agent.application.content.artifact.dto.ArtifactIssueCode;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactKind;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactSourceException;
import com.donts.backend.knowledge.api.draft.DraftIssue;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** 在冻结原件上定位整批替换，避免新插入的字符参与后续匹配。 */
public final class ArtifactSourceEdits {
  /** 每次调用最多可定位的原始片段数。 */
  public static final int MAX_EDITS = 32;

  /** 整批编辑的诊断位置。 */
  private static final String EDITS_POINTER = "/edits";

  private ArtifactSourceEdits() {}

  /**
   * 一个精确原始片段及其替换文本。
   *
   * @param oldText 待替换的原始片段
   * @param newText 新文本，空字符串表示删除
   */
  public record Edit(String oldText, String newText) {}

  /**
   * 原件中的匹配范围与其对应的输入项。
   *
   * @param index 输入项下标
   * @param start 原件中的起始偏移
   * @param end 原件中的结束偏移，不含此位置
   * @param replacement 替换文本
   */
  private record Match(int index, int start, int end, String replacement) {}

  public static String apply(ArtifactKind kind, String original, List<Edit> edits) {
    List<Match> matches = new ArrayList<>();
    Set<String> anchors = new HashSet<>();
    for (int index = 0; index < edits.size(); index++) {
      Edit edit = edits.get(index);
      String anchor = edit.oldText();
      if (!anchors.add(anchor)) {
        throw issue("source_edit_duplicate", index, "同一个原始片段只能替换一次。");
      }
      int start = original.indexOf(anchor);
      if (start < 0) {
        throw issue("source_edit_no_match", index, "原始源码中找不到此片段，请重新读取并精确匹配。");
      }
      if (original.indexOf(anchor, start + 1) >= 0) {
        throw issue("source_edit_ambiguous", index, "原始源码中多次出现此片段，请增加上下文。");
      }
      matches.add(new Match(index, start, start + anchor.length(), edit.newText()));
    }
    matches.sort(Comparator.comparingInt(Match::start));
    int previousEnd = 0;
    StringBuilder result = new StringBuilder(original.length());
    for (Match match : matches) {
      if (match.start() < previousEnd) {
        throw issue("source_edit_overlap", match.index(), "替换片段在原始源码中重叠，请调整编辑范围。");
      }
      result.append(original, previousEnd, match.start()).append(match.replacement());
      previousEnd = match.end();
    }
    result.append(original, previousEnd, original.length());
    String source = result.toString();
    if (source.equals(original)) {
      throw new ArtifactSourceException(
          new DraftIssue("no_change", EDITS_POINTER, "整批编辑未改变源码，请检查替换内容。", null, Map.of()));
    }
    if (source.isBlank()
        || source.indexOf('\0') >= 0
        || !StandardCharsets.UTF_8.newEncoder().canEncode(source)) {
      throw new ArtifactSourceException(
          new DraftIssue(
              ArtifactIssueCode.SOURCE_ENCODING_INVALID.getCode(),
              EDITS_POINTER,
              "编辑后的完整源码必须是非空、无 NUL 的 UTF-8 文本。",
              null,
              Map.of()));
    }
    if (kind.exceedsTextSourceBudget(
        source.getBytes(StandardCharsets.UTF_8).length, source.length())) {
      throw new ArtifactSourceException(
          new DraftIssue(
              ArtifactIssueCode.SOURCE_BUDGET_EXCEEDED.getCode(),
              EDITS_POINTER,
              "编辑后的源码超过当前作品预算。",
              null,
              Map.of()));
    }
    return source;
  }

  private static ArtifactSourceException issue(String code, int index, String message) {
    return new ArtifactSourceException(
        new DraftIssue(code, "/edits/" + index + "/oldText", message, null, Map.of()));
  }
}
