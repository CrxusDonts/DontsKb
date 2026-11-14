package com.donts.backend.agent.infrastructure.engine.model;

import com.donts.backend.common.json.JsonUtils;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import okhttp3.Interceptor;
import okhttp3.MediaType;
import okhttp3.Response;
import okhttp3.ResponseBody;
import okio.Buffer;
import okio.BufferedSource;
import okio.Okio;
import okio.Source;
import okio.Timeout;

/**
 * 固定版官方适配器要求完整usage细项；兼容服务缺少计数时省略可选usage，不捏造零值。
 * 仅处理SSE数据行的usage，工具、文本与终止状态仍由官方SDK和AgentScope解析。
 */
final class ResponsesUsageCompatibility implements Interceptor {
  /**
   * 单个SSE事件上限，避免兼容处理引入无界缓冲。
   */
  private static final long MAX_EVENT_BYTES = 1024 * 1024;

  private static String normalize(List<String> lines) {
    String data =
        lines.stream()
            .filter(ResponsesUsageCompatibility::dataLine)
            .map(line -> line.equals("data") ? "" : line.substring(5).replaceFirst("^ ", ""))
            .collect(Collectors.joining("\n"));
    String replacement = null;
    if (data.stripLeading().startsWith("{")) {
      Map<?, ?> event = JsonUtils.fromJson(data, Map.class);
      if (event.get("response") instanceof Map<?, ?> response
          && response.get("usage") instanceof Map<?, ?> usage
          && (!(usage.get("input_tokens_details") instanceof Map<?, ?> details)
              || details.get("cache_write_tokens") == null)) {
        response.remove("usage");
        replacement = "data: " + JsonUtils.toJson(event);
      }
    }
    StringBuilder result = new StringBuilder();
    for (String line : lines) {
      if (replacement != null && dataLine(line)) {
        if (!replacement.isEmpty()) {
          result.append(replacement).append('\n');
          replacement = "";
        }
      } else {
        result.append(line).append('\n');
      }
    }
    return result.append('\n').toString();
  }

  private static boolean dataLine(String line) {
    return line.equals("data") || line.startsWith("data:");
  }

  @Override
  public Response intercept(Chain chain) throws IOException {
    Response response = chain.proceed(chain.request());
    ResponseBody body = response.body();
    if (body == null
        || body.contentType() == null
        || !body.contentType().toString().startsWith("text/event-stream")) {
      return response;
    }
    BufferedSource original = body.source();
    Source source =
        new Source() {
          private final Buffer pending = new Buffer();

          @Override
          public long read(Buffer sink, long byteCount) throws IOException {
            if (byteCount == 0) {
              return 0;
            }
            if (pending.exhausted()) {
              if (original.exhausted()) {
                return -1;
              }
              List<String> lines = new ArrayList<>();
              long bytes = 0;
              while (true) {
                String line = original.readUtf8LineStrict(MAX_EVENT_BYTES - bytes);
                bytes += line.getBytes(StandardCharsets.UTF_8).length + 1L;
                if (bytes > MAX_EVENT_BYTES) {
                  throw new IOException("Model event exceeds byte limit");
                }
                if (line.isEmpty()) {
                  break;
                }
                lines.add(line);
              }
              pending.writeUtf8(normalize(lines));
            }
            return pending.read(sink, byteCount);
          }

          @Override
          public Timeout timeout() {
            return original.timeout();
          }

          @Override
          public void close() throws IOException {
            original.close();
          }
        };
    BufferedSource compatible = Okio.buffer(source);
    ResponseBody adapted =
        new ResponseBody() {
          @Override
          public MediaType contentType() {
            return body.contentType();
          }

          @Override
          public long contentLength() {
            return -1;
          }

          @Override
          public BufferedSource source() {
            return compatible;
          }
        };
    return response.newBuilder().body(adapted).build();
  }
}
