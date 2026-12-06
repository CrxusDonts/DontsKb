package com.donts.backend.agent.infrastructure.persistence.memory;

import com.donts.backend.agent.application.memory.dto.PersonalMemory;
import com.donts.backend.agent.application.memory.dto.PreferenceEvidence;
import com.donts.backend.agent.application.memory.dto.PreferenceReceipt;
import com.donts.backend.agent.domain.memory.service.PersonalMemoryPolicy;
import com.donts.backend.agent.domain.memory.service.PreferenceEvidencePolicy;
import com.donts.backend.common.error.BusinessException;
import java.util.regex.Pattern;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import org.apache.commons.lang3.StringUtils;

/** 个人记忆输入校验与拒绝诊断辅助：负责校验原话归属、凭据拦截、范围要求及目标定位，不要求主题或范围逐字出现在原话中。 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class PreferenceValidator {
  /** 主题最大 Unicode 码点数。 */
  static final int TOPIC_LIMIT = 80;

  /** 适用范围最大 Unicode 码点数。 */
  static final int SCOPE_LIMIT = 100;

  /** 规则断言最大 Unicode 码点数。 */
  static final int ASSERTION_LIMIT = 500;

  /** 拆分组合主题词（如“表达与用词”）的分隔模式。 */
  private static final Pattern TERM_SPLIT = Pattern.compile("[、/／,，;；与和及\\s]+");

  /** 校验保存或更正所需的完整偏好证据；失败时返回带明确原因的拒绝回执。 */
  static Preparation prepare(MemoryEvidenceSource source, PreferenceEvidence evidence) {
    if (evidence == null) {
      return Preparation.rejected("缺少偏好证据参数。", "请提供 topic、assertion 与本轮用户原话 quote。");
    }
    QuoteCheck quoteCheck = verifyQuote(source, evidence.quote());
    if (quoteCheck.rejection() != null) {
      return Preparation.ofRejection(quoteCheck.rejection());
    }
    String topic = safeText(evidence.topic(), TOPIC_LIMIT);
    if (topic == null || topic.codePointCount(0, topic.length()) < 2) {
      return Preparation.rejected(
          "topic 长度需在 2–80 字符之间且不得包含凭据或非法字符。", "请提供一个简洁明确的主题词（如“写作风格”“周报格式”）。");
    }
    String scope = null;
    if (evidence.scope() != null && !evidence.scope().isBlank()) {
      scope = safeText(evidence.scope(), SCOPE_LIMIT);
      if (scope == null) {
        return Preparation.rejected("scope 超出 100 字符上限或包含敏感凭据。", "请使用简短范围词（如“周报”），全局偏好直接省略 scope。");
      }
    }
    if (scope == null && PreferenceEvidencePolicy.needsScope(quoteCheck.quote())) {
      return Preparation.rejected("用户原话限定了具体适用场景，不能作为全局偏好保存。", "请补充对应的简短 scope（如“周报”“月报”）后重试。");
    }
    String assertion = safeText(evidence.assertion(), ASSERTION_LIMIT);
    if (assertion == null) {
      return Preparation.rejected(
          "assertion 缺失、超出 500 字符或包含敏感凭据。", "请用 1–500 字符清晰概括可复用的长期规则，且不得包含密钥或密码。");
    }
    String normalizedTopic = PreferenceEvidencePolicy.normalize(topic);
    String normalizedScope = scope == null ? null : PreferenceEvidencePolicy.normalize(scope);
    String normalizedAssertion = PreferenceEvidencePolicy.normalize(assertion);
    return Preparation.ok(
        new PreparedPreference(
            topic,
            normalizedTopic,
            scope,
            normalizedScope,
            assertion,
            normalizedAssertion,
            quoteCheck.quote()));
  }

  /** 核对 quote 属于本轮用户亲自发送的消息且通过安全策略，返回命中的原文句段。 */
  static QuoteCheck verifyQuote(MemoryEvidenceSource source, String rawQuote) {
    if (source == null || !source.userAuthored()) {
      return QuoteCheck.rejected("当前任务并非用户直接发出的消息，禁止写入或变更个人记忆。", "仅在用户直接对话请求时操作个人记忆。");
    }
    if (StringUtils.isBlank(rawQuote)) {
      return QuoteCheck.rejected("缺少本轮用户原话 quote。", "请从本轮用户消息中原文摘取触发记忆的句子填入 quote。");
    }
    String cleaned;
    try {
      cleaned = PersonalMemoryPolicy.content(rawQuote);
    } catch (BusinessException rejected) {
      return QuoteCheck.rejected(
          "quote 超出 1024 字符或包含敏感凭据/签名链接，禁止写入记忆。", "请勿将密钥、密码、令牌或签名 URL 写入个人记忆。");
    }
    String located = PreferenceEvidencePolicy.locate(source.content(), cleaned);
    if (located == null) {
      return QuoteCheck.rejected(
          "quote 未能匹配本轮用户直接发送的原话（引用块、代码块、转述内容或用户拒绝保存的消息不作为依据）。",
          "请直接复制本轮用户消息中的完整原句填入 quote，切勿改写或引用历史轮次消息。");
    }
    return QuoteCheck.ok(located);
  }

  /** 校验更正/撤回原话的前半句确实指向目标记忆，防止误改仅作为比较对象的其他记忆。 */
  static boolean addresses(String quote, PersonalMemory memory, String topic) {
    String target = PreferenceEvidencePolicy.targetPhrase(quote);
    if (PreferenceEvidencePolicy.mentions(target, memory.id())) {
      return true;
    }
    boolean scopeOk =
        memory.scope() == null
            ? !PreferenceEvidencePolicy.needsScope(target)
            : matchesTermOrSubterm(target, memory.scope());
    if (!scopeOk) {
      return false;
    }
    if (topic != null && matchesTermOrSubterm(target, topic)) {
      return true;
    }
    return memory.scope() != null && matchesTermOrSubterm(target, memory.scope());
  }

  private static boolean matchesTermOrSubterm(String text, String phrase) {
    if (PreferenceEvidencePolicy.mentions(text, phrase)) {
      return true;
    }
    String[] terms = TERM_SPLIT.split(phrase.strip());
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

  static String safeText(String value, int limit) {
    if (StringUtils.isBlank(value)) {
      return null;
    }
    try {
      String text = PersonalMemoryPolicy.content(value);
      return text.codePointCount(0, text.length()) <= limit ? text : null;
    } catch (BusinessException ignored) {
      return null;
    }
  }

  /**
   * 原话归属与安全核验结果。
   *
   * @param quote 匹配到的本轮用户原始句段
   * @param rejection 核验失败时的结构化拒绝回执
   */
  record QuoteCheck(String quote, PreferenceReceipt rejection) {
    static QuoteCheck ok(String quote) {
      return new QuoteCheck(quote, null);
    }

    static QuoteCheck rejected(String reason, String hint) {
      return new QuoteCheck(null, PreferenceReceipt.rejected(reason, hint));
    }
  }

  /**
   * 完整偏好证据预处理结果。
   *
   * @param preference 通过核验的偏好数据
   * @param rejection 核验失败时的结构化拒绝回执
   */
  record Preparation(PreparedPreference preference, PreferenceReceipt rejection) {
    static Preparation ok(PreparedPreference preference) {
      return new Preparation(preference, null);
    }

    static Preparation ofRejection(PreferenceReceipt rejection) {
      return new Preparation(null, rejection);
    }

    static Preparation rejected(String reason, String hint) {
      return new Preparation(null, PreferenceReceipt.rejected(reason, hint));
    }
  }
}
