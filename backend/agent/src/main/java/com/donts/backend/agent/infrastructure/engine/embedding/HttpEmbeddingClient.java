package com.donts.backend.agent.infrastructure.engine.embedding;

import com.donts.backend.agent.application.embedding.dto.EmbeddingBatchResult;
import com.donts.backend.agent.application.embedding.dto.EmbeddingCallException;
import com.donts.backend.agent.application.embedding.dto.EmbeddingTaskType;
import com.donts.backend.agent.application.embedding.dto.ResolvedEmbeddingConfig;
import com.donts.backend.agent.application.embedding.port.EmbeddingClient;
import com.donts.backend.agent.application.embedding.port.EmbeddingNetworkPolicy;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.common.net.OutboundProxyConfig;
import com.donts.backend.common.net.OutboundProxyResolver;
import com.donts.backend.common.net.OutboundTargetPolicy;
import com.google.common.cache.Cache;
import com.google.common.cache.CacheBuilder;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InterruptedIOException;
import java.net.InetAddress;
import java.net.Proxy;
import java.net.UnknownHostException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import lombok.extern.slf4j.Slf4j;
import okhttp3.Dns;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;
import org.springframework.stereotype.Component;

/** 基于 OkHttp 的安全 Embedding 客户端，支持 OpenAI 兼容与 Gemini 原生协议及查询短期缓存。 */
@Component
@Slf4j
public class HttpEmbeddingClient implements EmbeddingClient {
  /** 请求体 JSON 媒体类型。 */
  private static final MediaType JSON_MEDIA = MediaType.get("application/json; charset=utf-8");

  /** 查询期向量化超时上限（5 秒，超时自动降级稀疏检索）。 */
  private static final Duration QUERY_TIMEOUT = Duration.ofSeconds(5);

  /** 查询向量缓存容量上限。 */
  private static final long QUERY_CACHE_MAX_SIZE = 512L;

  /** 查询向量缓存过期时长。 */
  private static final Duration QUERY_CACHE_TTL = Duration.ofMinutes(10);

  /** 单次响应体最大允许读取字节数（16 MiB，避免恶意大响应 OOM）。 */
  private static final int MAX_RESPONSE_BYTES = 16 * 1024 * 1024;

  /** OpenAI 协议路径后缀。 */
  private static final String OPENAI_EMBEDDINGS_SUFFIX = "/embeddings";

  /** Gemini API 版本前缀。 */
  private static final String GEMINI_V1BETA_PREFIX = "/v1beta";

  /** Gemini 模型路径前缀。 */
  private static final String GEMINI_MODELS_PREFIX = "models/";

  /** 错误码：目标端点不符合安全策略。 */
  private static final String ERR_INVALID_ENDPOINT = "invalid_endpoint";

  /** 错误码：上游响应结构或向量非法。 */
  private static final String ERR_INVALID_RESPONSE = "invalid_response";

  /** 错误码：上游鉴权失败。 */
  private static final String ERR_AUTH_FAILED = "auth_failed";

  /** 错误码：上游限流。 */
  private static final String ERR_RATE_LIMITED = "rate_limited";

  /** 错误码：请求参数被上游拒绝。 */
  private static final String ERR_INVALID_REQUEST = "invalid_request";

  /** 错误码：上游服务内部异常。 */
  private static final String ERR_UPSTREAM_ERROR = "upstream_error";

  /** 错误码：调用超时。 */
  private static final String ERR_TIMEOUT = "timeout";

  /** 错误码：目标端点不可达。 */
  private static final String ERR_ENDPOINT_UNREACHABLE = "endpoint_unreachable";

  /** 错误码：未启用或缺少账号出站代理。 */
  private static final String ERR_PROXY_UNAVAILABLE = "proxy_unavailable";

  /** 共享底层连接池（禁用系统代理、禁用重定向与隐式重试）。 */
  private static final OkHttpClient SHARED_HTTP =
      new OkHttpClient.Builder()
          .proxy(Proxy.NO_PROXY)
          .followRedirects(false)
          .followSslRedirects(false)
          .retryOnConnectionFailure(false)
          .build();

  /** 账号出站代理解析器。 */
  private final OutboundProxyResolver proxyResolver;

  /** 回环 HTTP 测试策略。 */
  private final EmbeddingNetworkPolicy networkPolicy;

  /** 检索期查询向量短期缓存。 */
  private final Cache<String, float[]> queryCache =
      CacheBuilder.newBuilder()
          .maximumSize(QUERY_CACHE_MAX_SIZE)
          .expireAfterWrite(QUERY_CACHE_TTL)
          .build();

  /**
   * 构造 Embedding HTTP 客户端。
   *
   * @param proxyResolver 账号出站代理读取器
   * @param networkPolicy 回环 HTTP 放行策略
   */
  public HttpEmbeddingClient(
      OutboundProxyResolver proxyResolver, EmbeddingNetworkPolicy networkPolicy) {
    this.proxyResolver = proxyResolver;
    this.networkPolicy = networkPolicy;
  }

  @Override
  public EmbeddingBatchResult embed(
      ResolvedEmbeddingConfig config,
      List<String> texts,
      EmbeddingTaskType taskType,
      Duration timeout) {
    if (texts == null || texts.isEmpty()) {
      throw new IllegalArgumentException("Embedding texts must not be empty");
    }
    return switch (config.apiStyle()) {
      case OPENAI -> embedOpenAi(config, texts, timeout);
      case GEMINI -> embedGemini(config, texts, taskType, timeout);
    };
  }

  @Override
  public Optional<EmbeddingBatchResult> embedQueriesCached(
      String ownerId, ResolvedEmbeddingConfig config, List<String> queries) {
    if (queries == null || queries.isEmpty()) {
      return Optional.empty();
    }
    float[][] ordered = new float[queries.size()][];
    List<String> misses = new ArrayList<>();
    List<Integer> missIndices = new ArrayList<>();
    String keyPrefix = ownerId + '\0' + config.configKey() + '\0';
    for (int i = 0; i < queries.size(); i++) {
      String query = queries.get(i);
      float[] cached = queryCache.getIfPresent(keyPrefix + query);
      if (cached != null) {
        ordered[i] = cached;
      } else {
        misses.add(query);
        missIndices.add(i);
      }
    }
    if (!misses.isEmpty()) {
      try {
        EmbeddingBatchResult fetched =
            embed(config, misses, EmbeddingTaskType.RETRIEVAL_QUERY, QUERY_TIMEOUT);
        for (int i = 0; i < missIndices.size(); i++) {
          int slot = missIndices.get(i);
          float[] vector = fetched.vectors().get(i);
          ordered[slot] = vector;
          queryCache.put(keyPrefix + misses.get(i), vector);
        }
      } catch (EmbeddingCallException failure) {
        log.warn("Embedding 查询向量化降级，原因={}", failure.errorCode());
        return Optional.empty();
      } catch (RuntimeException failure) {
        log.warn("Embedding 查询向量化异常降级，类别={}", failure.getClass().getSimpleName());
        return Optional.empty();
      }
    }
    List<float[]> vectors = Arrays.asList(ordered);
    int dimension = verifyUniformDimensions(vectors);
    return Optional.of(new EmbeddingBatchResult(vectors, dimension));
  }

  private EmbeddingBatchResult embedOpenAi(
      ResolvedEmbeddingConfig config, List<String> texts, Duration timeout) {
    OutboundProxyConfig proxy = resolveProxyIfEnabled(config);
    String base = stripTrailingSlashes(config.baseUrl());
    String targetUrl =
        base.endsWith(OPENAI_EMBEDDINGS_SUFFIX) ? base : base + OPENAI_EMBEDDINGS_SUFFIX;
    if (proxy != null && !OutboundProxyConfig.isOfficialOpenAiEndpoint(targetUrl)) {
      throw new EmbeddingCallException(ERR_INVALID_ENDPOINT);
    }
    Map<String, Object> payload = new LinkedHashMap<>();
    payload.put("model", config.modelName());
    payload.put("input", texts);
    payload.put("encoding_format", "float");
    if (config.requestedDimensions() != null) {
      payload.put("dimensions", config.requestedDimensions());
    }
    Map<?, ?> root =
        executeJsonPost(
            targetUrl,
            JsonUtils.toJson(payload),
            Map.of("Authorization", "Bearer " + config.apiKey()),
            proxy,
            timeout);
    return parseOpenAiResponse(root, texts.size());
  }

  private EmbeddingBatchResult embedGemini(
      ResolvedEmbeddingConfig config,
      List<String> texts,
      EmbeddingTaskType taskType,
      Duration timeout) {
    OutboundProxyConfig proxy = resolveProxyIfEnabled(config);
    String base = stripGeminiV1Beta(stripTrailingSlashes(config.baseUrl()));
    String modelPath = normalizeGeminiModelPath(config.modelName());
    boolean single = texts.size() == 1;
    String method = single ? ":embedContent" : ":batchEmbedContents";
    String targetUrl = base + GEMINI_V1BETA_PREFIX + "/" + modelPath + method;
    Map<String, Object> payload =
        single
            ? buildGeminiEntry(modelPath, texts.getFirst(), taskType, config.requestedDimensions())
            : buildGeminiBatchPayload(modelPath, texts, taskType, config.requestedDimensions());
    Map<?, ?> root =
        executeJsonPost(
            targetUrl,
            JsonUtils.toJson(payload),
            Map.of("x-goog-api-key", config.apiKey()),
            proxy,
            timeout);
    return single ? parseGeminiSingleResponse(root) : parseGeminiBatchResponse(root, texts.size());
  }

  private OutboundProxyConfig resolveProxyIfEnabled(ResolvedEmbeddingConfig config) {
    if (!config.useProxy()) {
      return null;
    }
    return proxyResolver
        .resolve(config.ownerId())
        .orElseThrow(() -> new EmbeddingCallException(ERR_PROXY_UNAVAILABLE));
  }

  private Map<?, ?> executeJsonPost(
      String targetUrl,
      String bodyJson,
      Map<String, String> headers,
      OutboundProxyConfig proxy,
      Duration timeout) {
    boolean allowLoopback = networkPolicy.allowLoopbackHttp();
    validateEndpointOrThrow(targetUrl, allowLoopback);
    String requestUrl = targetUrl;
    String pinnedEndpoint = targetUrl;
    Map<String, String> allHeaders = new LinkedHashMap<>(headers);
    if (proxy != null) {
      if (!targetUrl.toLowerCase(Locale.ROOT).startsWith("https://")) {
        throw new EmbeddingCallException(ERR_INVALID_ENDPOINT);
      }
      requestUrl = proxy.proxyUri(targetUrl).toString();
      pinnedEndpoint = proxy.endpointUrl();
      allHeaders.put(OutboundProxyConfig.PROXY_AUTH_HEADER, proxy.bearerHeaderValue());
    }
    OkHttpClient client = buildPinnedClient(pinnedEndpoint, allowLoopback, timeout);
    Request.Builder reqBuilder =
        new Request.Builder().url(requestUrl).post(RequestBody.create(bodyJson, JSON_MEDIA));
    for (Map.Entry<String, String> entry : allHeaders.entrySet()) {
      reqBuilder.header(entry.getKey(), entry.getValue());
    }
    Request request = reqBuilder.build();
    try (Response response = client.newCall(request).execute()) {
      if (!response.isSuccessful()) {
        throw new EmbeddingCallException(classifyHttpError(response.code()));
      }
      ResponseBody body = response.body();
      if (body == null) {
        throw new EmbeddingCallException(ERR_INVALID_RESPONSE);
      }
      byte[] bytes = body.bytes();
      if (bytes.length == 0 || bytes.length > MAX_RESPONSE_BYTES) {
        throw new EmbeddingCallException(ERR_INVALID_RESPONSE);
      }
      Object parsed = JsonUtils.fromJson(new ByteArrayInputStream(bytes), Object.class);
      if (!(parsed instanceof Map<?, ?> map)) {
        throw new EmbeddingCallException(ERR_INVALID_RESPONSE);
      }
      return map;
    } catch (EmbeddingCallException known) {
      throw known;
    } catch (InterruptedIOException timeoutEx) {
      throw new EmbeddingCallException(ERR_TIMEOUT, timeoutEx);
    } catch (IllegalArgumentException ssrfBlocked) {
      throw new EmbeddingCallException(ERR_INVALID_ENDPOINT, ssrfBlocked);
    } catch (IOException networkEx) {
      throw new EmbeddingCallException(ERR_ENDPOINT_UNREACHABLE, networkEx);
    } catch (RuntimeException parseEx) {
      throw new EmbeddingCallException(ERR_INVALID_RESPONSE, parseEx);
    }
  }

  private static void validateEndpointOrThrow(String url, boolean allowLoopback) {
    try {
      OutboundTargetPolicy.validateEndpointWithoutDns(url, allowLoopback);
    } catch (IllegalArgumentException invalid) {
      throw new EmbeddingCallException(ERR_INVALID_ENDPOINT, invalid);
    }
  }

  private static OkHttpClient buildPinnedClient(
      String endpointUrl, boolean allowLoopback, Duration timeout) {
    Dns pinnedDns =
        hostname -> {
          try {
            InetAddress[] addresses =
                OutboundTargetPolicy.resolveEndpointAddresses(endpointUrl, allowLoopback);
            return Arrays.asList(addresses);
          } catch (IllegalArgumentException blocked) {
            throw new UnknownHostException(ERR_INVALID_ENDPOINT);
          }
        };
    OkHttpClient.Builder builder =
        SHARED_HTTP
            .newBuilder()
            .dns(pinnedDns)
            .callTimeout(timeout)
            .connectTimeout(timeout)
            .readTimeout(timeout)
            .writeTimeout(timeout);
    return builder.build();
  }

  private static String classifyHttpError(int status) {
    if (status == 401 || status == 403) {
      return ERR_AUTH_FAILED;
    }
    if (status == 429) {
      return ERR_RATE_LIMITED;
    }
    if (status >= 500) {
      return ERR_UPSTREAM_ERROR;
    }
    return ERR_INVALID_REQUEST;
  }

  private static EmbeddingBatchResult parseOpenAiResponse(Map<?, ?> root, int expectedCount) {
    Object dataObj = root.get("data");
    if (!(dataObj instanceof List<?> data) || data.size() != expectedCount) {
      throw new EmbeddingCallException(ERR_INVALID_RESPONSE);
    }
    List<IndexedVector> items = new ArrayList<>(expectedCount);
    for (int i = 0; i < data.size(); i++) {
      Object entry = data.get(i);
      if (!(entry instanceof Map<?, ?> node)) {
        throw new EmbeddingCallException(ERR_INVALID_RESPONSE);
      }
      Object idxObj = node.get("index");
      int index = parseIntegralIndex(idxObj, i);
      float[] vector = parseFloatArray(node.get("embedding"));
      items.add(new IndexedVector(index, EmbeddingVectors.normalizeL2(vector)));
    }
    items.sort(Comparator.comparingInt(IndexedVector::index));
    List<float[]> vectors = new ArrayList<>(expectedCount);
    for (IndexedVector item : items) {
      vectors.add(item.vector());
    }
    return new EmbeddingBatchResult(vectors, verifyUniformDimensions(vectors));
  }

  private static int parseIntegralIndex(Object idxObj, int fallback) {
    if (idxObj instanceof Integer value) {
      return value;
    }
    if (idxObj instanceof Long value) {
      return Math.toIntExact(value);
    }
    return fallback;
  }

  private static EmbeddingBatchResult parseGeminiSingleResponse(Map<?, ?> root) {
    Object embeddingObj = root.get("embedding");
    if (!(embeddingObj instanceof Map<?, ?> embeddingNode)) {
      throw new EmbeddingCallException(ERR_INVALID_RESPONSE);
    }
    float[] normalized = EmbeddingVectors.normalizeL2(parseFloatArray(embeddingNode.get("values")));
    return new EmbeddingBatchResult(List.of(normalized), normalized.length);
  }

  private static EmbeddingBatchResult parseGeminiBatchResponse(Map<?, ?> root, int expectedCount) {
    Object embeddingsObj = root.get("embeddings");
    if (!(embeddingsObj instanceof List<?> embeddings) || embeddings.size() != expectedCount) {
      throw new EmbeddingCallException(ERR_INVALID_RESPONSE);
    }
    List<float[]> vectors = new ArrayList<>(expectedCount);
    for (Object item : embeddings) {
      if (!(item instanceof Map<?, ?> entry)) {
        throw new EmbeddingCallException(ERR_INVALID_RESPONSE);
      }
      vectors.add(EmbeddingVectors.normalizeL2(parseFloatArray(entry.get("values"))));
    }
    return new EmbeddingBatchResult(vectors, verifyUniformDimensions(vectors));
  }

  private static float[] parseFloatArray(Object node) {
    if (!(node instanceof List<?> list) || list.isEmpty()) {
      throw new EmbeddingCallException(ERR_INVALID_RESPONSE);
    }
    float[] values = new float[list.size()];
    for (int i = 0; i < list.size(); i++) {
      Object element = list.get(i);
      if (!(element instanceof Number number)) {
        throw new EmbeddingCallException(ERR_INVALID_RESPONSE);
      }
      values[i] = (float) number.doubleValue();
    }
    return values;
  }

  private static int verifyUniformDimensions(List<float[]> vectors) {
    int expected = vectors.getFirst().length;
    for (float[] vector : vectors) {
      if (vector.length != expected) {
        throw new EmbeddingCallException(ERR_INVALID_RESPONSE);
      }
    }
    return expected;
  }

  private static Map<String, Object> buildGeminiBatchPayload(
      String modelPath, List<String> texts, EmbeddingTaskType taskType, Integer dimensions) {
    List<Map<String, Object>> requests = new ArrayList<>(texts.size());
    for (String text : texts) {
      requests.add(buildGeminiEntry(modelPath, text, taskType, dimensions));
    }
    return Map.of("requests", requests);
  }

  private static Map<String, Object> buildGeminiEntry(
      String modelPath, String text, EmbeddingTaskType taskType, Integer dimensions) {
    Map<String, Object> entry = new LinkedHashMap<>();
    entry.put("model", modelPath);
    entry.put("content", Map.of("parts", List.of(Map.of("text", text))));
    entry.put("taskType", taskType.name());
    if (dimensions != null) {
      entry.put("outputDimensionality", dimensions);
    }
    return entry;
  }

  private static String normalizeGeminiModelPath(String modelName) {
    return modelName.startsWith(GEMINI_MODELS_PREFIX)
        ? modelName
        : GEMINI_MODELS_PREFIX + modelName;
  }

  private static String stripGeminiV1Beta(String baseUrl) {
    if (baseUrl.endsWith(GEMINI_V1BETA_PREFIX)) {
      return baseUrl.substring(0, baseUrl.length() - GEMINI_V1BETA_PREFIX.length());
    }
    return baseUrl;
  }

  private static String stripTrailingSlashes(String url) {
    String clean = url.strip();
    while (clean.endsWith("/")) {
      clean = clean.substring(0, clean.length() - 1);
    }
    return clean;
  }

  /**
   * OpenAI 响应中带索引位的向量条目。
   *
   * @param index 响应声明的输入序号
   * @param vector L2 归一化向量
   */
  private record IndexedVector(int index, float[] vector) {}
}
