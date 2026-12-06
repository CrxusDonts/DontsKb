package com.donts.backend.common.security;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * 统一的 Gitleaks 风格凭据检测与脱敏器：结合精确运行态密钥遮罩、严格词法边界、结构化供应商令牌规则、香农熵校验及上下文鉴权模式，避免误伤普通标识符。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class SecretRedactor {
  /** 脱敏替换使用的统一占位文本。 */
  public static final String REDACTED = "[redacted]";

  /** 精确已知密钥遮罩的最小长度，防止误替换短词。 */
  private static final int MIN_KNOWN_SECRET_LENGTH = 8;

  /** 词法左边界：禁止紧接字母、数字、下划线或连字符，避免命中 {@code task-manager} 等词内片段。 */
  private static final String LEFT_BOUNDARY = "(?<![A-Za-z0-9_-])";

  /** 词法右边界：禁止紧随字母、数字、下划线或连字符。 */
  private static final String RIGHT_BOUNDARY = "(?![A-Za-z0-9_-])";

  /** 键值与请求头左边界：额外排除 URL 查询符，避免重复吞并已由查询规则处理的参数。 */
  private static final String KEY_VALUE_LEFT_BOUNDARY = "(?<![A-Za-z0-9_?&-])";

  /** 键值上下文中捕获双引号、单引号、已脱敏占位或非引号值的统一后缀片段。 */
  private static final String VALUE_CAPTURE =
      "(?:\"([^\"]*)\"|'([^']*)'|(\\[redacted\\])|([^\\s,;})\"'\\]]+))";

  /** 纯小写英文蛇形或短横线标识符（不含数字与大写字母），用于过滤 {@code e2b_unavailable} 等状态码。 */
  private static final Pattern PLAIN_LOWERCASE_IDENTIFIER =
      Pattern.compile("^[a-z]+(?:[_-][a-z]+)*$");

  /** 匹配完整或截断的 PEM 私钥块。 */
  private static final Pattern PEM_PRIVATE_KEY =
      Pattern.compile(
          "-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\\s\\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)");

  /** 匹配 URL 中的内联用户名与密码（{@code scheme://user:pass@host}）。 */
  private static final Pattern URL_USERINFO =
      Pattern.compile("([a-z][a-z0-9+.-]*://)([^/@\\s]+:[^/@\\s]+)@", Pattern.CASE_INSENSITIVE);

  /** 匹配 URL 查询串中的签名、访问令牌与密钥参数。 */
  private static final Pattern QUERY_SECRET =
      Pattern.compile(
          "([?&](?:(?:x-amz-|x-goog-)[^=\\s\"'&]*|(?:[^=\\s\"'&]*[_-])?(?:(?:api|access|refresh|id|auth|client|private|session)[_-]?)?(?:token|key|secret|password|signature|credential)|(?:[^=\\s\"'&]*[_-])?sig)=)(\\[redacted\\]|[^&\\s\"'}\\])]+)",
          Pattern.CASE_INSENSITIVE);

  /** 匹配上游 HTTP 请求头中显式回显的鉴权头（含 Bearer/Basic）或 API Key。 */
  private static final Pattern HEADER_CREDENTIALS =
      Pattern.compile(
          KEY_VALUE_LEFT_BOUNDARY
              + "((?:\"|')?(?:authorization|proxy-authorization|x-proxy-authorization|x-goog-api-key|x-api-key)(?:\"|')?\\s*[:=]\\s*)(?:(?:Bearer|Basic)\\s+)?"
              + VALUE_CAPTURE,
          Pattern.CASE_INSENSITIVE);

  /** 匹配独立出现的 {@code Bearer <token>} 令牌。 */
  private static final Pattern BEARER_TOKEN =
      Pattern.compile(
          LEFT_BOUNDARY + "(Bearer\\s+)(\\[redacted\\]|[^\\s\"',;})\\]]+)",
          Pattern.CASE_INSENSITIVE);

  /** 匹配诊断文本或 JSON 片段中的敏感键值赋值。 */
  private static final Pattern CREDENTIAL_ASSIGNMENT =
      Pattern.compile(
          KEY_VALUE_LEFT_BOUNDARY
              + "((?:\"|')?(?:api[_-]?key|access[_-]?key|secret[_-]?key|password|passwd|secret|access[_-]?token|refresh[_-]?token|auth[_-]?token|cookie)(?:\"|')?\\s*[:=]\\s*)"
              + VALUE_CAPTURE,
          Pattern.CASE_INSENSITIVE);

  /** 匹配自然语言文本（中英文）中的口令、密码、验证码与密钥赋值，仅用于凭据存在性检测。 */
  private static final Pattern CONVERSATIONAL_SECRET =
      Pattern.compile(
          "((?:"
              + LEFT_BOUNDARY
              + "(?:password|passwd|secret|token|api[ _-]?key|access[ _-]?key)\\s*(?:[:=：]|\\bis\\b)|(?:密码|口令|验证码|密钥|令牌)\\s*(?:[=：:]|为|是))\\s*)"
              + VALUE_CAPTURE,
          Pattern.CASE_INSENSITIVE);

  /** 供应商结构化令牌规则列表（参照 Gitleaks：严格词法边界 + 负载香农熵 + 纯词标识符过滤）。 */
  private static final List<TokenRule> TOKEN_RULES =
      List.of(
          new TokenRule(
              Pattern.compile(
                  LEFT_BOUNDARY
                      + "sk-(?:proj|svcacct|admin|ant|or-v1)-([A-Za-z0-9_-]{8,})"
                      + RIGHT_BOUNDARY),
              2.4,
              false),
          new TokenRule(
              Pattern.compile(LEFT_BOUNDARY + "(?:pk|sk)-lf-([A-Za-z0-9_-]{8,})" + RIGHT_BOUNDARY),
              2.4,
              false),
          new TokenRule(
              Pattern.compile(LEFT_BOUNDARY + "sk-([A-Za-z0-9_-]{16,})" + RIGHT_BOUNDARY),
              3.0,
              true),
          new TokenRule(
              Pattern.compile(LEFT_BOUNDARY + "AIza([0-9A-Za-z_-]{16,})" + RIGHT_BOUNDARY),
              2.6,
              true),
          new TokenRule(
              Pattern.compile(LEFT_BOUNDARY + "e2b_([A-Za-z0-9_-]{16,})" + RIGHT_BOUNDARY),
              2.8,
              true),
          new TokenRule(
              Pattern.compile(
                  LEFT_BOUNDARY + "tvly-(?:(?:dev|prod)-)?([A-Za-z0-9_-]{12,})" + RIGHT_BOUNDARY),
              2.8,
              true),
          new TokenRule(
              Pattern.compile(
                  LEFT_BOUNDARY + "(?:gh[pousr]_|github_pat_)([A-Za-z0-9_]{20,})" + RIGHT_BOUNDARY),
              3.0,
              true),
          new TokenRule(
              Pattern.compile(LEFT_BOUNDARY + "AKIA([0-9A-Z]{16})" + RIGHT_BOUNDARY), 2.5, false),
          new TokenRule(
              Pattern.compile(
                  LEFT_BOUNDARY
                      + "(eyJ[A-Za-z0-9_-]{8,}\\.eyJ[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]{8,})"
                      + RIGHT_BOUNDARY),
              3.0,
              false));

  /**
   * 脱敏文本中的所有结构化凭据、鉴权头、签名查询参数、URL 用户信息与私钥块。
   *
   * @param text 原始文本
   * @return 脱敏后的文本；入参为 {@code null} 时返回空串
   */
  public static String redact(String text) {
    return redact(text, List.of());
  }

  /**
   * 先精确遮罩调用方已知的运行态密钥，再执行结构化与供应商令牌脱敏。
   *
   * @param text 原始文本
   * @param knownSecrets 已知活跃凭据集合（空白与长度不足 8 的条目会被跳过）
   * @return 脱敏后的文本；入参为 {@code null} 时返回空串
   */
  public static String redact(String text, Collection<String> knownSecrets) {
    if (text == null || text.isEmpty()) {
      return "";
    }
    String safe = maskKnownSecrets(text, knownSecrets);
    safe = PEM_PRIVATE_KEY.matcher(safe).replaceAll(REDACTED);
    safe = replaceWithPrefix(URL_USERINFO, safe, "@");
    safe = replaceWithPrefix(QUERY_SECRET, safe, "");
    safe = replaceKeyValue(HEADER_CREDENTIALS, safe);
    safe = replaceWithPrefix(BEARER_TOKEN, safe, "");
    safe = replaceKeyValue(CREDENTIAL_ASSIGNMENT, safe);
    for (TokenRule rule : TOKEN_RULES) {
      safe = replaceTokenRule(rule, safe);
    }
    return safe;
  }

  /**
   * 检测文本中是否包含任意凭据、访问令牌、私钥、签名链接或自然语言凭据赋值。
   *
   * @param text 待检测文本
   * @return 命中任意真实凭据特征时返回 {@code true}
   */
  public static boolean containsSecret(String text) {
    if (text == null || text.isBlank()) {
      return false;
    }
    if (PEM_PRIVATE_KEY.matcher(text).find() || URL_USERINFO.matcher(text).find()) {
      return true;
    }
    if (hasLiveValue(QUERY_SECRET, text, 2)
        || hasLiveValue(BEARER_TOKEN, text, 2)
        || hasLiveKeyValue(HEADER_CREDENTIALS, text)
        || hasLiveKeyValue(CREDENTIAL_ASSIGNMENT, text)
        || hasLiveKeyValue(CONVERSATIONAL_SECRET, text)) {
      return true;
    }
    for (TokenRule rule : TOKEN_RULES) {
      if (matchesAnyToken(rule, text)) {
        return true;
      }
    }
    return false;
  }

  /**
   * 计算字符串的香农熵（bits/codePoint）：\(H(X) = -\sum p_i \log_2 p_i\)。
   *
   * @param value 待计算文本
   * @return 香农熵值；空串、{@code null} 或仅含单一字符时返回 {@code 0.0}
   */
  public static double shannonEntropy(String value) {
    if (value == null || value.isEmpty()) {
      return 0.0;
    }
    Map<Integer, Integer> frequencies = new HashMap<>();
    int total = 0;
    for (int index = 0; index < value.length(); ) {
      int codePoint = value.codePointAt(index);
      frequencies.merge(codePoint, 1, Integer::sum);
      total++;
      index += Character.charCount(codePoint);
    }
    if (frequencies.size() <= 1) {
      return 0.0;
    }
    double entropy = 0.0;
    double log2 = Math.log(2.0);
    for (int count : frequencies.values()) {
      double probability = (double) count / total;
      entropy -= probability * (Math.log(probability) / log2);
    }
    return entropy;
  }

  private static String maskKnownSecrets(String text, Collection<String> knownSecrets) {
    if (knownSecrets == null || knownSecrets.isEmpty()) {
      return text;
    }
    Set<String> candidates = new LinkedHashSet<>();
    for (String secret : knownSecrets) {
      if (secret != null && !secret.isBlank() && secret.length() >= MIN_KNOWN_SECRET_LENGTH) {
        candidates.add(secret);
      }
    }
    if (candidates.isEmpty()) {
      return text;
    }
    List<String> ordered = new ArrayList<>(candidates);
    ordered.sort(Comparator.comparingInt(String::length).reversed());
    String masked = text;
    for (String secret : ordered) {
      masked = masked.replace(secret, REDACTED);
    }
    return masked;
  }

  private static String replaceWithPrefix(Pattern pattern, String text, String suffix) {
    Matcher matcher = pattern.matcher(text);
    if (!matcher.find()) {
      return text;
    }
    StringBuilder result = new StringBuilder(text.length());
    int cursor = 0;
    do {
      result.append(text, cursor, matcher.start());
      result.append(matcher.group(1));
      result.append(REDACTED);
      result.append(suffix);
      cursor = matcher.end();
    } while (matcher.find());
    result.append(text, cursor, text.length());
    return result.toString();
  }

  private static String replaceKeyValue(Pattern pattern, String text) {
    Matcher matcher = pattern.matcher(text);
    if (!matcher.find()) {
      return text;
    }
    StringBuilder result = new StringBuilder(text.length());
    int cursor = 0;
    do {
      result.append(text, cursor, matcher.start());
      result.append(matcher.group(1));
      if (matcher.group(2) != null) {
        result.append('"').append(REDACTED).append('"');
      } else if (matcher.group(3) != null) {
        result.append('\'').append(REDACTED).append('\'');
      } else {
        result.append(REDACTED);
      }
      cursor = matcher.end();
    } while (matcher.find());
    result.append(text, cursor, text.length());
    return result.toString();
  }

  private static String replaceTokenRule(TokenRule rule, String text) {
    Matcher matcher = rule.pattern().matcher(text);
    if (!matcher.find()) {
      return text;
    }
    StringBuilder result = new StringBuilder(text.length());
    int cursor = 0;
    boolean changed = false;
    do {
      if (matchesTokenPayload(matcher.group(1), rule)) {
        result.append(text, cursor, matcher.start());
        result.append(REDACTED);
        cursor = matcher.end();
        changed = true;
      }
    } while (matcher.find());
    if (!changed) {
      return text;
    }
    result.append(text, cursor, text.length());
    return result.toString();
  }

  private static boolean matchesAnyToken(TokenRule rule, String text) {
    Matcher matcher = rule.pattern().matcher(text);
    while (matcher.find()) {
      if (matchesTokenPayload(matcher.group(1), rule)) {
        return true;
      }
    }
    return false;
  }

  private static boolean matchesTokenPayload(String payload, TokenRule rule) {
    if (payload == null || payload.isEmpty()) {
      return false;
    }
    if (rule.rejectPlainLowercaseIdentifier()
        && PLAIN_LOWERCASE_IDENTIFIER.matcher(payload).matches()) {
      return false;
    }
    return shannonEntropy(payload) >= rule.minEntropy();
  }

  private static boolean hasLiveValue(Pattern pattern, String text, int valueGroup) {
    Matcher matcher = pattern.matcher(text);
    while (matcher.find()) {
      if (isLiveSecretValue(matcher.group(valueGroup))) {
        return true;
      }
    }
    return false;
  }

  private static boolean hasLiveKeyValue(Pattern pattern, String text) {
    Matcher matcher = pattern.matcher(text);
    while (matcher.find()) {
      String value = firstNonNull(matcher.group(2), matcher.group(3), matcher.group(5));
      if (isLiveSecretValue(value)) {
        return true;
      }
    }
    return false;
  }

  private static String firstNonNull(String first, String second, String third) {
    if (first != null) {
      return first;
    }
    return second != null ? second : third;
  }

  private static boolean isLiveSecretValue(String value) {
    if (value == null || value.isBlank()) {
      return false;
    }
    String stripped = value.strip();
    return !REDACTED.equals(stripped)
        && !("\"" + REDACTED + "\"").equals(stripped)
        && !("'" + REDACTED + "'").equals(stripped);
  }

  /**
   * 供应商结构化令牌规则定义（参照 Gitleaks 规则模型）。
   *
   * @param pattern 包含词法边界与负载捕获组（group 1）的匹配模式
   * @param minEntropy 令牌负载要求的最低香农熵阈值（bits/codePoint）
   * @param rejectPlainLowercaseIdentifier 是否拒绝纯小写英文词组成的蛇形/短横线标识符
   */
  private record TokenRule(
      Pattern pattern, double minEntropy, boolean rejectPlainLowercaseIdentifier) {}
}
