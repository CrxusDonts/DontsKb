package com.donts.backend.agent.domain.memory.service;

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
    if (PreferenceEvidencePolicy.mentions(text, scope)) {
      return true;
    }
    String[] terms = SCOPE_SPLIT.split(scope.strip());
    if (terms.length <= 1) {
      return false;
    }
    for (String term : terms) {
      if (term.codePointCount(0, term.length()) >= 2
          && PreferenceEvidencePolicy.mentions(text, term)) {
        return true;
      }
    }
    return false;
  }

  public static boolean isContinuation(String text) {
    return text != null && CONTINUATION.matcher(text.strip()).find();
  }
}
