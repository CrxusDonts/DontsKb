package com.donts.backend.capture.infrastructure.web;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;

/**
 * 基于 Readability 启发式规则的 DOM 噪音剥离与主文容器打分选择器。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class ReadabilityContentSelector {
  /**
   * 非正文噪音标签选择器。
   */
  private static final String NOISE_SELECTOR =
      "script,style,noscript,iframe,object,embed,form,input,button,select,textarea,"
          + "nav,footer,aside,dialog,template,svg,canvas";

  /**
   * 常见正文字段/类名权重模式。
   */
  private static final Pattern POSITIVE_PATTERN =
      Pattern.compile(
          "article|content|entry|post|story|main|markdown|prose|body|text",
          Pattern.CASE_INSENSITIVE);

  /**
   * 常见导航/评论/推荐/横幅等噪音类名模式。
   */
  private static final Pattern NEGATIVE_PATTERN =
      Pattern.compile(
          "nav|sidebar|footer|comment|share|promo|related|breadcrumb|cookie|banner|popup|menu|toc|ad-",
          Pattern.CASE_INSENSITIVE);

  /**
   * 文章正文容器标签名。
   */
  private static final String TAG_ARTICLE = "article";

  /**
   * 主内容区域标签名。
   */
  private static final String TAG_MAIN = "main";

  /**
   * 超链接标签名。
   */
  private static final String TAG_A = "a";

  /**
   * 需要作为候选评估的正文容器标签。
   */
  private static final Set<String> CANDIDATE_TAGS = Set.of(TAG_ARTICLE, TAG_MAIN, "section", "div");

  static Element selectMainContainer(Document document) {
    Element body = document.body();
    if (body == null) {
      return null;
    }
    Element workingBody = body.clone();
    workingBody.select(NOISE_SELECTOR).remove();
    stripLikelyNoiseContainers(workingBody);
    return pickBestContainer(workingBody);
  }

  private static void stripLikelyNoiseContainers(Element root) {
    List<Element> toRemove = new ArrayList<>();
    for (Element element : root.select("div,section")) {
      String marker = element.id() + " " + element.className();
      if (!NEGATIVE_PATTERN.matcher(marker).find() || POSITIVE_PATTERN.matcher(marker).find()) {
        continue;
      }
      if (element.selectFirst(TAG_ARTICLE) != null) {
        continue;
      }
      int textLen = element.text().strip().length();
      int linkLen = element.select(TAG_A).text().strip().length();
      if (textLen < 300 || linkLen * 2 >= textLen) {
        toRemove.add(element);
      }
    }
    for (Element element : toRemove) {
      element.remove();
    }
  }

  private static Element pickBestContainer(Element root) {
    Element best = root;
    double bestScore = scoreElement(root) * 0.6;
    for (Element candidate : root.getAllElements()) {
      if (!CANDIDATE_TAGS.contains(candidate.normalName())) {
        continue;
      }
      double score = scoreElement(candidate);
      if (score > bestScore) {
        bestScore = score;
        best = candidate;
      }
    }
    return best;
  }

  private static double scoreElement(Element element) {
    String tag = element.normalName();
    double score =
        switch (tag) {
          case TAG_ARTICLE -> 40.0;
          case TAG_MAIN -> 30.0;
          case "section" -> 8.0;
          default -> 0.0;
        };
    if (TAG_MAIN.equalsIgnoreCase(element.attr("role"))) {
      score += 25.0;
    }
    String marker = element.id() + " " + element.className();
    if (POSITIVE_PATTERN.matcher(marker).find()) {
      score += 18.0;
    }
    if (NEGATIVE_PATTERN.matcher(marker).find()) {
      score -= 25.0;
    }

    int paragraphText = 0;
    int punctuationCount = 0;
    for (Element paragraph : element.select("p,li,blockquote,pre")) {
      String text = paragraph.text().strip();
      if (text.length() >= 20) {
        paragraphText += text.length();
        punctuationCount += countPunctuation(text);
      }
    }
    int totalText = element.text().strip().length();
    int linkText = element.select(TAG_A).text().strip().length();
    double linkRatio = totalText == 0 ? 1.0 : (double) linkText / (double) totalText;

    score += Math.min(200.0, paragraphText / 25.0);
    score += Math.min(60.0, punctuationCount * 2.0);
    score -= linkRatio * 60.0;
    return score;
  }

  private static int countPunctuation(String text) {
    int count = 0;
    for (int i = 0; i < text.length(); i++) {
      char c = text.charAt(i);
      if (c == ',' || c == '.' || c == '，' || c == '。' || c == '；') {
        count++;
      }
    }
    return count;
  }
}
