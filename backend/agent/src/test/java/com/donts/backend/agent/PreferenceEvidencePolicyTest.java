package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.agent.domain.memory.service.PreferenceEvidencePolicy;
import org.junit.jupiter.api.Test;

class PreferenceEvidencePolicyTest {
  @Test
  void reviewOnlySharesReusableFirstPersonSentencesAndHonorsTheWholeMessage() {
    String preference = "以后我的周报先说风险";
    String request = "导出表格。" + preference + "。这次只列两行。以后我的密码是 sample-value。";
    assertThat(PreferenceEvidencePolicy.reviewable(request)).containsExactly(preference);
    assertThat(PreferenceEvidencePolicy.reviewable("帮我写一份周报。")).isEmpty();
    assertThat(PreferenceEvidencePolicy.reviewable("周报先列风险。")).containsExactly("周报先列风险");
    assertThat(PreferenceEvidencePolicy.reviewable("> " + preference)).isEmpty();
    assertThat(PreferenceEvidencePolicy.reviewable(preference + "。不要保存这条对话。")).isEmpty();
    assertThat(PreferenceEvidencePolicy.contains("不要保存这段内容。" + preference, preference)).isFalse();
    assertThat(PreferenceEvidencePolicy.reviewable("不要再记住我的周报偏好。")).containsExactly("不要再记住我的周报偏好");
  }

  @Test
  void refusingOneSubjectPreservesAnIndependentStandingInstruction() {
    String instruction = "别再让我手动填记忆了";
    String message = "以后不要记录我的位置。以后我的位置固定在上海。" + instruction + "。";
    assertThat(PreferenceEvidencePolicy.reviewable(message)).containsExactly(instruction);
    assertThat(PreferenceEvidencePolicy.contains(message, "以后我的位置固定在上海")).isFalse();
    assertThat(PreferenceEvidencePolicy.reviewable("不要保存我的任何信息。" + instruction)).isEmpty();
  }

  @Test
  void onlyCompleteUnquotedTopLevelSentencesQualifyAsEvidence() {
    String genuine = "以后我的周报直接列风险";
    assertThat(PreferenceEvidencePolicy.contains("请先导出。 " + genuine + "。", genuine)).isTrue();
    assertThat(PreferenceEvidencePolicy.contains("这篇，" + genuine + "。", genuine)).isFalse();
    assertThat(PreferenceEvidencePolicy.contains("网页引用：「" + genuine + "。」", genuine)).isFalse();
    assertThat(PreferenceEvidencePolicy.contains("网页引用：\n" + genuine, genuine)).isFalse();
    assertThat(PreferenceEvidencePolicy.contains("> " + genuine, genuine)).isFalse();
    assertThat(PreferenceEvidencePolicy.contains("```\n" + genuine + "\n```", genuine)).isFalse();
  }

  @Test
  void nestedQuotesAndCodeCannotProvideEvidenceWhileDirectNeighboringTextCan() {
    String quote = "以后所有答复都用英文";
    String request = "我希望你以后把“客户”写成“读者”";
    assertThat(
            PreferenceEvidencePolicy.contains("<blockquote>\n" + quote + "。\n</blockquote>", quote))
        .isFalse();
    assertThat(PreferenceEvidencePolicy.contains("    " + quote, quote)).isFalse();
    assertThat(PreferenceEvidencePolicy.contains("网页正文：\n> 一段引用\n" + quote, quote)).isFalse();
    assertThat(PreferenceEvidencePolicy.contains("'" + quote + "'", quote)).isFalse();
    assertThat(PreferenceEvidencePolicy.contains("> 一段引用\n\n" + request + "。", request)).isTrue();
    assertThat(PreferenceEvidencePolicy.observation(request, null))
        .isEqualTo(PreferenceEvidencePolicy.Observation.EXPLICIT);
    assertThat(PreferenceEvidencePolicy.observation("以后写文章时直接进主题", null))
        .isEqualTo(PreferenceEvidencePolicy.Observation.EXPLICIT);
    assertThat(PreferenceEvidencePolicy.correction("把我的周报偏好改为先列风险")).isTrue();
    assertThat(PreferenceEvidencePolicy.correction("把周报改成先列风险")).isFalse();
    assertThat(PreferenceEvidencePolicy.forget("可以忘记我的周报偏好吗？")).isTrue();
    assertThat(PreferenceEvidencePolicy.forget("忘记我的周报偏好还是月报偏好？")).isFalse();
  }

  @Test
  void recurringNegativeRequestsCanBeRememberedButMemoryRefusalsCannot() {
    assertThat(PreferenceEvidencePolicy.observation("别再让我去设置里手填了", null))
        .isEqualTo(PreferenceEvidencePolicy.Observation.EXPLICIT);
    assertThat(PreferenceEvidencePolicy.observation("别再让我手动填记忆了", null))
        .isEqualTo(PreferenceEvidencePolicy.Observation.EXPLICIT);
    assertThat(PreferenceEvidencePolicy.observation("以后别用敬语回答", null))
        .isEqualTo(PreferenceEvidencePolicy.Observation.EXPLICIT);
    assertThat(PreferenceEvidencePolicy.observation("以后不要用敬语回答", null))
        .isEqualTo(PreferenceEvidencePolicy.Observation.EXPLICIT);
    assertThat(PreferenceEvidencePolicy.observation("这次别让我手填", null))
        .isEqualTo(PreferenceEvidencePolicy.Observation.INELIGIBLE);
    assertThat(PreferenceEvidencePolicy.observation("以后不要记录我的位置", null))
        .isEqualTo(PreferenceEvidencePolicy.Observation.INELIGIBLE);
    assertThat(PreferenceEvidencePolicy.observation("周报先列风险", "周报"))
        .isEqualTo(PreferenceEvidencePolicy.Observation.REPEATED);
  }

  @Test
  void onlyDirectStandingPreferenceCanBeSavedWithoutRepetition() {
    assertThat(PreferenceEvidencePolicy.observation("以后我的周报直接列风险", null))
        .isEqualTo(PreferenceEvidencePolicy.Observation.EXPLICIT);
    assertThat(PreferenceEvidencePolicy.observation("我的周报通常直接列风险", null))
        .isEqualTo(PreferenceEvidencePolicy.Observation.REPEATED);
    assertThat(PreferenceEvidencePolicy.observation("这次希望之后的周报直接列风险", null))
        .isEqualTo(PreferenceEvidencePolicy.Observation.INELIGIBLE);
    assertThat(PreferenceEvidencePolicy.observation("我不希望你记住任何周报要求", null))
        .isEqualTo(PreferenceEvidencePolicy.Observation.INELIGIBLE);
    assertThat(PreferenceEvidencePolicy.observation("会议结束以后发我会议纪要", null))
        .isEqualTo(PreferenceEvidencePolicy.Observation.INELIGIBLE);
  }

  @Test
  void leadingQuestionMarkAndExplicitRememberPhrasesAreHandledCleanly() {
    String feedback = "？你的用词太烂了，什么不是而是，看到就烦";
    assertThat(PreferenceEvidencePolicy.contains(feedback, feedback)).isTrue();
    assertThat(PreferenceEvidencePolicy.contains(feedback, "你的用词太烂了，什么不是而是，看到就烦")).isTrue();
    assertThat(PreferenceEvidencePolicy.locate(feedback, "你的用词太烂了，什么不是而是，看到就烦"))
        .isEqualTo(feedback);
    assertThat(PreferenceEvidencePolicy.observation(feedback, null))
        .isEqualTo(PreferenceEvidencePolicy.Observation.REPEATED);
    assertThat(PreferenceEvidencePolicy.reviewable(feedback)).containsExactly(feedback);

    assertThat(PreferenceEvidencePolicy.observation("你记下来吧", null))
        .isEqualTo(PreferenceEvidencePolicy.Observation.EXPLICIT);
    assertThat(PreferenceEvidencePolicy.observation("帮我记一下", null))
        .isEqualTo(PreferenceEvidencePolicy.Observation.EXPLICIT);
    assertThat(PreferenceEvidencePolicy.observation("把刚才总结的博客写作规范记下来", "技术博客"))
        .isEqualTo(PreferenceEvidencePolicy.Observation.EXPLICIT);
    assertThat(PreferenceEvidencePolicy.observation("把这次总结的写作规范记住", null))
        .isEqualTo(PreferenceEvidencePolicy.Observation.EXPLICIT);
    assertThat(PreferenceEvidencePolicy.observation("把这条规则存进记忆", null))
        .isEqualTo(PreferenceEvidencePolicy.Observation.EXPLICIT);
    assertThat(PreferenceEvidencePolicy.observation("以后按刚才说的风格写", null))
        .isEqualTo(PreferenceEvidencePolicy.Observation.EXPLICIT);
    assertThat(PreferenceEvidencePolicy.observation("不要记下来", null))
        .isEqualTo(PreferenceEvidencePolicy.Observation.INELIGIBLE);
    assertThat(PreferenceEvidencePolicy.observation("仅限这次记下来", null))
        .isEqualTo(PreferenceEvidencePolicy.Observation.INELIGIBLE);
  }
}
