package com.donts.backend.agent.application.tavily.dto;

import java.net.InetAddress;
import java.net.URI;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.apache.commons.lang3.StringUtils;

/**
 * 已验证的 Tavily 输入；仅包含 {@code web_search} 与 {@code web_fetch} 允许的有界参数。
 *
 * @param operation 固定能力
 * @param parameters 不可变供应商参数
 */
public record TavilyRequest(TavilyOperation operation, Map<String, Object> parameters) {
  /** 搜索关键词参数名。 */
  private static final String QUERY = "query";

  /** 搜索时间窗口过滤参数名。 */
  private static final String TIME_RANGE = "timeRange";

  /** 网页提取目标链接列表参数名。 */
  private static final String URLS = "urls";

  /** 固定低成本基础抓取或搜索深度取值。 */
  private static final String BASIC = "basic";

  /** 供应商请求中禁止附带图片的布尔开关字段。 */
  private static final String INCLUDE_IMAGES = "include_images";

  /** 拒绝内网或本地非公开目标地址时的校验异常提示。 */
  private static final String PRIVATE_URL_DENIED = "Private URL denied";

  public TavilyRequest {
    parameters = Map.copyOf(parameters);
  }

  /**
   * 校验并构造不可变 Tavily 请求。
   *
   * @param operation 目标联网能力
   * @param input 模型传入的原始参数表
   * @return 校验后的不可变请求
   */
  public static TavilyRequest parse(TavilyOperation operation, Map<String, Object> input) {
    Map<String, Object> safeInput = input == null ? Map.of() : input;
    Set<String> allowed =
        switch (operation) {
          case SEARCH -> Set.of(QUERY, "maxResults", TIME_RANGE);
          case EXTRACT -> Set.of(URLS);
        };
    if (!allowed.containsAll(safeInput.keySet())) {
      throw new IllegalArgumentException("Unexpected Tavily parameter");
    }
    Map<String, Object> values = new LinkedHashMap<>();
    values.put("include_usage", true);
    switch (operation) {
      case SEARCH -> search(safeInput, values);
      case EXTRACT -> extract(safeInput, values);
    }
    return new TavilyRequest(operation, values);
  }

  private static void search(Map<String, Object> input, Map<String, Object> values) {
    values.put(QUERY, text(input, QUERY, 400));
    values.put("max_results", integer(input, "maxResults", 5, 5));
    values.put("search_depth", BASIC);
    values.put("topic", "general");
    values.put("auto_parameters", false);
    values.put("include_answer", false);
    values.put("include_raw_content", false);
    values.put(INCLUDE_IMAGES, false);
    if (input.containsKey(TIME_RANGE)) {
      String range = text(input, TIME_RANGE, 5);
      TavilyTimeRange parsed = TavilyTimeRange.fromCode(range);
      values.put("time_range", parsed.getCode());
    }
  }

  private static void extract(Map<String, Object> input, Map<String, Object> values) {
    if (!(input.get(URLS) instanceof List<?> urls) || urls.isEmpty() || urls.size() > 3) {
      throw new IllegalArgumentException("Expected one to three URLs");
    }
    List<String> validated =
        urls.stream().map(value -> publicUrl(value instanceof String s ? s : "")).toList();
    values.put(URLS, validated);
    values.put("extract_depth", BASIC);
    values.put("format", "markdown");
    values.put(INCLUDE_IMAGES, false);
    values.put("timeout", 20);
  }

  private static String text(Map<String, Object> input, String key, int max) {
    if (!(input.get(key) instanceof String value)
        || StringUtils.isBlank(value)
        || value.codePointCount(0, value.length()) > max
        || value.indexOf('\0') >= 0) {
      throw new IllegalArgumentException("Invalid Tavily text parameter");
    }
    return value.strip();
  }

  private static int integer(Map<String, Object> input, String key, int fallback, int max) {
    Object raw = input.getOrDefault(key, fallback);
    if (!(raw instanceof Number n)
        || !Double.isFinite(n.doubleValue())
        || n.doubleValue() != n.intValue()
        || n.intValue() < 1
        || n.intValue() > max) {
      throw new IllegalArgumentException("Invalid Tavily count");
    }
    return n.intValue();
  }

  /**
   * 校验目标链接必须为公开 HTTP(S) URL，拒绝本地/内网地址及携带凭据查询参数。
   *
   * @param value 待校验链接
   * @return 规范化后的 ASCII 公开链接
   */
  public static String publicUrl(String value) {
    URI uri = URI.create(value);
    validateOrigin(uri, value);
    String host = uri.getHost().toLowerCase(Locale.ROOT).replace("[", "").replace("]", "");
    validateHost(host);
    String query = uri.getRawQuery();
    if (query != null
        && query
            .toLowerCase(Locale.ROOT)
            .matches(".*(?:^|&)(?:api[_-]?key|token|access_token|password|secret)=.*")) {
      throw new IllegalArgumentException("Credential URL denied");
    }
    return uri.toASCIIString();
  }

  private static void validateOrigin(URI uri, String value) {
    if (value.length() > 2048
        || uri.getHost() == null
        || uri.getRawUserInfo() != null
        || uri.getFragment() != null
        || !Set.of("https", "http").contains(uri.getScheme())
        || (uri.getPort() != -1 && uri.getPort() != 80 && uri.getPort() != 443)) {
      throw new IllegalArgumentException("Expected public HTTP(S) URL");
    }
  }

  private static void validateHost(String host) {
    if (host.equals("localhost")
        || host.endsWith(".localhost")
        || host.endsWith(".local")
        || host.endsWith(".internal")
        || host.endsWith(".")
        || (!host.contains(".") && !host.contains(":"))) {
      throw new IllegalArgumentException(PRIVATE_URL_DENIED);
    }
    if ((host.matches("[0-9.]+") || host.contains(":"))
        && privateAddress(InetAddress.ofLiteral(host))) {
      throw new IllegalArgumentException(PRIVATE_URL_DENIED);
    }
  }

  private static boolean privateAddress(InetAddress address) {
    byte[] bytes = address.getAddress();
    return address.isAnyLocalAddress()
        || address.isLoopbackAddress()
        || address.isLinkLocalAddress()
        || address.isSiteLocalAddress()
        || address.isMulticastAddress()
        || (bytes.length == 16 && (bytes[0] & 0xfe) == 0xfc)
        || (bytes.length == 4 && privateIpv4(bytes));
  }

  private static boolean privateIpv4(byte[] bytes) {
    int first = bytes[0] & 255;
    int second = bytes[1] & 255;
    return first == 0 || first >= 224 || (first == 100 && second >= 64 && second <= 127);
  }
}
