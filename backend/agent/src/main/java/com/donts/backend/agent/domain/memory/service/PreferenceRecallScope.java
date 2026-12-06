package com.donts.backend.agent.domain.memory.service;

import java.util.List;
import java.util.regex.Pattern;

/** 匹配当前任务的偏好范围，承接上轮只用于读取。 */
public final class PreferenceRecallScope {
  /** 只识别显式承接，独立新任务不得借用上轮范围。 */
  private static final Pattern CONTINUATION =
      Pattern.compile(
          "(?i)^(?:请\\s*)?(?:(?:接着|继续)(?:写|改|编辑|整理|做|处理)"
              + "(?:下去|完|一份|一版|刚才那(?:份|篇|版)|上次那(?:份|篇|版))?(?=$|[，,。.!！、])"
              + "|(?:沿用|按照?|照着|基于)(?:刚才|上次|上一(?:份|篇|版)|原来)"
              + "|(?:please )?(?:continue(?: writing| editing| working on)?"
              + "(?: (?:it|that|the previous one))?|carry on|same as (?:before|last time))"
              + "(?=$|[,.!]))");

  /** 用于拆分多词适用范围（如“博客与文章”“周报/月报”）的常见分隔模式。 */
  private static final Pattern SCOPE_SPLIT = Pattern.compile("[、/／,，;；与和及\\s]+");

  /** 复合范围词末尾的核心领域名词（如“技术博客”→“博客”），避免修饰词过细导致漏召回。 */
  private static final List<String> CORE_SCOPE_SUFFIXES =
      List.of("博客", "文章", "文档", "周报", "月报", "日报", "季报", "年报", "邮件", "代码", "笔记", "写作");

  private PreferenceRecallScope() {}

  public static boolean matches(String current, String previousGoal, String scope, String id) {
    if (scope == null) {
      return true;
    }
    if (current == null || current.isBlank()) {
      return false;
    }
    if (matchesScopeText(current, scope) || PreferenceEvidencePolicy.mentions(current, id)) {
      return true;
    }
    return previousGoal != null && isContinuation(current) && matchesScopeText(previousGoal, scope);
  }

  private static boolean matchesScopeText(String text, String scope) {
    String trimmed = scope.strip();
    if (PreferenceEvidencePolicy.mentions(text, trimmed)) {
      return true;
    }
    String[] terms = SCOPE_SPLIT.split(trimmed);
    for (String term : terms) {
      if (terms.length > 1
          && term.codePointCount(0, term.length()) >= 2
          && PreferenceEvidencePolicy.mentions(text, term)) {
        return true;
      }
      if (matchesCoreSuffix(text, term)) {
        return true;
      }
    }
    return false;
  }

  private static boolean matchesCoreSuffix(String text, String term) {
    if (term.codePointCount(0, term.length()) < 3) {
      return false;
    }
    for (String suffix : CORE_SCOPE_SUFFIXES) {
      if (term.endsWith(suffix) && PreferenceEvidencePolicy.mentions(text, suffix)) {
        return true;
      }
    }
    return false;
  }

  public static boolean isContinuation(String text) {
    return text != null && CONTINUATION.matcher(text.strip()).find();
  }
}
