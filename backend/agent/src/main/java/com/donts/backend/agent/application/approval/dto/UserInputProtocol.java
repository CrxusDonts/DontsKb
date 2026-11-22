package com.donts.backend.agent.application.approval.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * 向用户确认（user_input）提问定义、答复校验与工具回传结果的统一协议。
 */
public final class UserInputProtocol {
  /** 单次提问允许的最大问题数。 */
  public static final int MAX_QUESTIONS = 4;

  /** 单个问题允许的最大预设选项数。 */
  public static final int MAX_OPTIONS = 6;

  /** 提案正文内联序列化上限（字节）。 */
  public static final int MAX_BODY_BYTES = 16384;

  /** 单选模式。 */
  public static final String MODE_SINGLE = "single";

  /** 多选模式。 */
  public static final String MODE_MULTIPLE = "multiple";

  /** 合法标识格式（字母、数字、下划线或连字符）。 */
  private static final Pattern ID_PATTERN = Pattern.compile("^[a-zA-Z0-9_-]{1,64}$");

  /** 标题最大字符数。 */
  private static final int MAX_TITLE_CHARS = 120;

  /** 背景说明最大字符数。 */
  private static final int MAX_CONTEXT_CHARS = 600;

  /** 问题正文最大字符数。 */
  private static final int MAX_PROMPT_CHARS = 300;

  /** 预设选项标题最大字符数。 */
  private static final int MAX_OPTION_LABEL_CHARS = 100;

  /** 预设选项说明最大字符数。 */
  private static final int MAX_OPTION_DESC_CHARS = 240;

  /** 自定义输入框占位文本最大字符数。 */
  private static final int MAX_PLACEHOLDER_CHARS = 120;

  /** 用户补充文本最大字符数。 */
  private static final int MAX_CUSTOM_TEXT_CHARS = 1000;

  /** 错误提示中使用的单个问题前缀。 */
  private static final String QUESTION_PREFIX = "question '";

  private UserInputProtocol() {}

  /**
   * 校验并规范化 ask_user 问题定义。
   *
   * @param raw 原始输入定义
   * @return 规范化后的不可变问题定义
   */
  public static UserInputContent normalizeContent(UserInputContent raw) {
    if (raw == null) {
      throw new IllegalArgumentException("questions payload must not be null");
    }
    String title = requireBoundedText(raw.title(), "title", MAX_TITLE_CHARS);
    String context = optionalBoundedText(raw.context(), "context", MAX_CONTEXT_CHARS);
    List<UserInputQuestion> rawQuestions = raw.questions();
    if (rawQuestions == null || rawQuestions.isEmpty()) {
      throw new IllegalArgumentException("questions must contain at least 1 item");
    }
    if (rawQuestions.size() > MAX_QUESTIONS) {
      throw new IllegalArgumentException(
          "questions must contain at most " + MAX_QUESTIONS + " items");
    }
    Set<String> seenQuestionIds = new HashSet<>();
    List<UserInputQuestion> normalizedQuestions = new ArrayList<>(rawQuestions.size());
    for (int i = 0; i < rawQuestions.size(); i++) {
      normalizedQuestions.add(normalizeQuestion(rawQuestions.get(i), i, seenQuestionIds));
    }
    UserInputContent normalized = new UserInputContent(title, context, normalizedQuestions);
    if (JsonUtils.toJson(normalized).getBytes(StandardCharsets.UTF_8).length > MAX_BODY_BYTES) {
      throw new IllegalArgumentException("serialized ask_user payload exceeds size limit");
    }
    return normalized;
  }

  private static UserInputQuestion normalizeQuestion(
      UserInputQuestion raw, int index, Set<String> seenQuestionIds) {
    if (raw == null) {
      throw new IllegalArgumentException("questions[" + index + "] must not be null");
    }
    String id = requireId(raw.id(), "questions[" + index + "].id");
    if (!seenQuestionIds.add(id)) {
      throw new IllegalArgumentException("duplicate question id: " + id);
    }
    String qPrefix = questionFieldPrefix(id);
    String prompt = requireBoundedText(raw.prompt(), qPrefix + ".prompt", MAX_PROMPT_CHARS);
    String mode =
        raw.selectionMode() == null || raw.selectionMode().isBlank()
            ? MODE_SINGLE
            : raw.selectionMode().trim();
    if (!MODE_SINGLE.equals(mode) && !MODE_MULTIPLE.equals(mode)) {
      throw new IllegalArgumentException(qPrefix + " selectionMode must be single or multiple");
    }
    List<UserInputOption> normalizedOptions = normalizeOptions(id, raw.options());
    if (normalizedOptions.isEmpty() && !raw.allowCustomInput()) {
      throw new IllegalArgumentException(
          qPrefix + " has no options so allowCustomInput must be true");
    }
    String placeholder =
        raw.allowCustomInput()
            ? optionalBoundedText(
                raw.customInputPlaceholder(),
                qPrefix + ".customInputPlaceholder",
                MAX_PLACEHOLDER_CHARS)
            : null;
    return UserInputQuestion.builder()
        .id(id)
        .prompt(prompt)
        .selectionMode(mode)
        .required(raw.required())
        .allowCustomInput(raw.allowCustomInput())
        .customInputPlaceholder(placeholder)
        .options(normalizedOptions)
        .build();
  }

  private static String questionFieldPrefix(String id) {
    return QUESTION_PREFIX + id + "'";
  }

  private static List<UserInputOption> normalizeOptions(
      String questionId, List<UserInputOption> rawOptions) {
    if (rawOptions == null || rawOptions.isEmpty()) {
      return List.of();
    }
    if (rawOptions.size() > MAX_OPTIONS) {
      throw new IllegalArgumentException(
          questionFieldPrefix(questionId) + " must contain at most " + MAX_OPTIONS + " options");
    }
    String qPrefix = questionFieldPrefix(questionId);
    Set<String> seenOptionIds = new HashSet<>();
    List<UserInputOption> normalized = new ArrayList<>(rawOptions.size());
    for (int i = 0; i < rawOptions.size(); i++) {
      UserInputOption raw = rawOptions.get(i);
      if (raw == null) {
        throw new IllegalArgumentException(qPrefix + " option[" + i + "] must not be null");
      }
      String id = requireId(raw.id(), qPrefix + " option[" + i + "].id");
      if (!seenOptionIds.add(id)) {
        throw new IllegalArgumentException("duplicate option id '" + id + "' in " + qPrefix);
      }
      String optPrefix = qPrefix + " option '" + id + "'";
      String label = requireBoundedText(raw.label(), optPrefix + ".label", MAX_OPTION_LABEL_CHARS);
      String desc =
          optionalBoundedText(raw.description(), optPrefix + ".description", MAX_OPTION_DESC_CHARS);
      normalized.add(new UserInputOption(id, label, desc, raw.recommended()));
    }
    return List.copyOf(normalized);
  }

  /**
   * 校验并规范化用户提交的答复（按问题定义顺序归一化）。
   *
   * @param content     不可变问题定义
   * @param skipped     是否跳过确认由智能体自行决定
   * @param rawAnswers  用户提交的各题答复
   * @param respondedAt 提交时间（预校验摘要时可为 null）
   * @return 规范化后的答复对象
   */
  public static UserInputResponse normalizeSubmission(
      UserInputContent content,
      boolean skipped,
      List<UserInputAnswer> rawAnswers,
      Instant respondedAt) {
    String timestamp = respondedAt == null ? null : respondedAt.toString();
    if (skipped) {
      return UserInputResponse.builder()
          .skipped(true)
          .answers(List.of())
          .respondedAt(timestamp)
          .build();
    }
    Map<String, UserInputQuestion> questionById = new HashMap<>();
    for (UserInputQuestion question : content.questions()) {
      questionById.put(question.id(), question);
    }
    Map<String, UserInputAnswer> submittedByQuestion = new HashMap<>();
    if (rawAnswers != null) {
      for (UserInputAnswer raw : rawAnswers) {
        if (raw == null || raw.questionId() == null || raw.questionId().isBlank()) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
        String qId = raw.questionId().trim();
        if (!questionById.containsKey(qId) || submittedByQuestion.containsKey(qId)) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
        submittedByQuestion.put(qId, raw);
      }
    }
    List<UserInputAnswer> canonical = new ArrayList<>();
    for (UserInputQuestion question : content.questions()) {
      UserInputAnswer submitted = submittedByQuestion.get(question.id());
      UserInputAnswer normalized = normalizeSingleAnswer(question, submitted);
      if (normalized != null) {
        canonical.add(normalized);
      }
    }
    return UserInputResponse.builder()
        .skipped(false)
        .answers(List.copyOf(canonical))
        .respondedAt(timestamp)
        .build();
  }

  private static UserInputAnswer normalizeSingleAnswer(
      UserInputQuestion question, UserInputAnswer raw) {
    List<String> selected = normalizeSelectedOptions(question, raw);
    String customText = normalizeCustomText(question, raw);
    if (question.required() && selected.isEmpty() && customText == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (selected.isEmpty() && customText == null) {
      return null;
    }
    return new UserInputAnswer(question.id(), selected, customText);
  }

  private static List<String> normalizeSelectedOptions(
      UserInputQuestion question, UserInputAnswer raw) {
    if (raw == null || raw.selectedOptionIds() == null || raw.selectedOptionIds().isEmpty()) {
      return List.of();
    }
    Set<String> allowedOptionIds = new HashSet<>();
    for (UserInputOption opt : question.options()) {
      allowedOptionIds.add(opt.id());
    }
    List<String> selected = new ArrayList<>();
    Set<String> seen = new HashSet<>();
    for (String rawOpt : raw.selectedOptionIds()) {
      if (rawOpt == null || rawOpt.isBlank()) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      String optId = rawOpt.trim();
      if (!allowedOptionIds.contains(optId)) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      if (seen.add(optId)) {
        selected.add(optId);
      }
    }
    if (MODE_SINGLE.equals(question.selectionMode()) && selected.size() > 1) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return List.copyOf(selected);
  }

  private static String normalizeCustomText(UserInputQuestion question, UserInputAnswer raw) {
    if (raw == null || raw.customText() == null) {
      return null;
    }
    String trimmed = raw.customText().trim();
    if (trimmed.isEmpty()) {
      return null;
    }
    if (!question.allowCustomInput() || trimmed.length() > MAX_CUSTOM_TEXT_CHARS) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return trimmed;
  }

  /**
   * 构造回注给 AgentScope 模型的结构化 ToolResult JSON。
   *
   * @param content  不可变问题定义
   * @param response 用户提交的答复
   * @return 规范 JSON 字符串
   */
  public static String formatToolResult(UserInputContent content, UserInputResponse response) {
    Map<String, Object> root = new LinkedHashMap<>();
    if (response.skipped()) {
      root.put("status", "skipped");
      root.put("respondedAt", response.respondedAt());
      root.put("note", "用户选择跳过确认并授权你自行决定最合理的方案继续执行。");
      root.put("answers", List.of());
      return JsonUtils.toJson(root);
    }
    Map<String, UserInputAnswer> answerByQuestion = new HashMap<>();
    if (response.answers() != null) {
      for (UserInputAnswer answer : response.answers()) {
        answerByQuestion.put(answer.questionId(), answer);
      }
    }
    List<Map<String, Object>> rendered = new ArrayList<>();
    for (UserInputQuestion question : content.questions()) {
      Map<String, String> labels = new LinkedHashMap<>();
      for (UserInputOption opt : question.options()) {
        labels.put(opt.id(), opt.label());
      }
      UserInputAnswer answer = answerByQuestion.get(question.id());
      List<String> selectedIds = answer == null ? List.of() : answer.selectedOptionIds();
      List<String> selectedLabels =
          selectedIds.stream().map(id -> labels.getOrDefault(id, id)).toList();
      Map<String, Object> item = new LinkedHashMap<>();
      item.put("questionId", question.id());
      item.put("prompt", question.prompt());
      item.put("selectedOptionIds", selectedIds);
      item.put("selectedLabels", selectedLabels);
      item.put("customText", answer == null ? null : answer.customText());
      rendered.add(item);
    }
    root.put("status", "answered");
    root.put("respondedAt", response.respondedAt());
    root.put("answers", rendered);
    return JsonUtils.toJson(root);
  }

  private static String requireId(String value, String field) {
    if (value == null) {
      throw new IllegalArgumentException(field + " is required");
    }
    String trimmed = value.trim();
    if (!ID_PATTERN.matcher(trimmed).matches()) {
      throw new IllegalArgumentException(field + " must match [a-zA-Z0-9_-]{1,64}");
    }
    return trimmed;
  }

  private static String requireBoundedText(String value, String field, int maxChars) {
    if (value == null || value.isBlank()) {
      throw new IllegalArgumentException(field + " must not be blank");
    }
    String trimmed = value.trim();
    if (trimmed.length() > maxChars) {
      throw new IllegalArgumentException(field + " exceeds " + maxChars + " characters");
    }
    return trimmed;
  }

  private static String optionalBoundedText(String value, String field, int maxChars) {
    if (value == null || value.isBlank()) {
      return null;
    }
    String trimmed = value.trim();
    if (trimmed.length() > maxChars) {
      throw new IllegalArgumentException(field + " exceeds " + maxChars + " characters");
    }
    return trimmed;
  }
}
