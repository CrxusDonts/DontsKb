package com.donts.backend.agent.application.tavily.dto;

import java.net.InetAddress;
import java.net.URI;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * 已验证的Tavily输入；只包含各能力允许的有界参数。
 * @param operation 固定能力
 * @param parameters 不可变供应商参数
 */
public record TavilyRequest(TavilyOperation operation, Map<String, Object> parameters) {
  /** 固定输入或供应商协议字段：query。 */
  private static final String QUERY = "query";

  /** 固定输入或供应商协议字段：timeRange。 */
  private static final String TIME_RANGE = "timeRange";

  /** 固定输入或供应商协议字段：urls。 */
  private static final String URLS = "urls";

  /** 固定输入或供应商协议字段：url。 */
  private static final String URL = "url";

  /** 固定输入或供应商协议字段：instructions。 */
  private static final String INSTRUCTIONS = "instructions";

  /** 固定输入或供应商协议字段：limit。 */
  private static final String LIMIT = "limit";

  /** 固定输入或供应商协议字段：input。 */
  private static final String INPUT = "input";

  /** 固定输入或供应商协议字段：researchId。 */
  private static final String RESEARCH_ID = "researchId";

  /** 固定输入或供应商协议字段：basic。 */
  private static final String BASIC = "basic";

  /** 固定输入或供应商协议字段：include_images。 */
  private static final String INCLUDE_IMAGES = "include_images";

  public TavilyRequest {
    parameters = Map.copyOf(parameters);
  }

  public static TavilyRequest parse(TavilyOperation operation, Map<String, Object> input) {
    Set<String> allowed =
        switch (operation) {
          case SEARCH -> Set.of(QUERY, "maxResults", TIME_RANGE);
          case EXTRACT -> Set.of(URLS, QUERY);
          case CRAWL -> Set.of(URL, INSTRUCTIONS, LIMIT);
          case RESEARCH -> Set.of(INPUT);
          case RESULT -> Set.of(RESEARCH_ID);
        };
    if (!allowed.containsAll(input.keySet())) {
      throw new IllegalArgumentException("Unexpected Tavily parameter");
    }
    Map<String, Object> values = new LinkedHashMap<>();
    values.put("include_usage", true);
    switch (operation) {
      case SEARCH -> search(input, values);
      case EXTRACT -> extract(input, values);
      case CRAWL -> crawl(input, values);
      case RESEARCH -> {
        values.put(INPUT, text(input, INPUT, 3000));
        values.put("model", "mini");
        values.put("stream", false);
        values.put("output_length", "short");
        values.put("citation_format", "numbered");
        values.remove("include_usage");
      }
      case RESULT -> {
        values.clear();
        values.put(RESEARCH_ID, UUID.fromString(text(input, RESEARCH_ID, 36)).toString());
      }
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
      if (!Set.of("day", "week", "month", "year").contains(range)) {
        throw new IllegalArgumentException("Invalid time range");
      }
      values.put("time_range", range);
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
    if (input.containsKey(QUERY)) {
      values.put(QUERY, text(input, QUERY, 400));
    }
  }

  private static void crawl(Map<String, Object> input, Map<String, Object> values) {
    values.put(URL, publicUrl(text(input, URL, 2048)));
    values.put(LIMIT, integer(input, LIMIT, 3, 5));
    values.put("max_depth", 1);
    values.put("max_breadth", 5);
    values.put("allow_external", false);
    values.put("extract_depth", BASIC);
    values.put("format", "markdown");
    values.put(INCLUDE_IMAGES, false);
    values.put("timeout", 45);
    if (input.containsKey(INSTRUCTIONS)) {
      values.put(INSTRUCTIONS, text(input, INSTRUCTIONS, 500));
    }
  }

  private static String text(Map<String, Object> input, String key, int max) {
    if (!(input.get(key) instanceof String value)
        || value.isBlank()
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
      throw new IllegalArgumentException("Private URL denied");
    }
    if ((host.matches("[0-9.]+") || host.contains(":"))
        && privateAddress(InetAddress.ofLiteral(host))) {
      throw new IllegalArgumentException("Private URL denied");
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
