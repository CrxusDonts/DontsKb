package com.donts.backend.common.json;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.io.InputStream;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.MapperFeature;
import tools.jackson.databind.SerializationFeature;
import tools.jackson.databind.cfg.CoercionAction;
import tools.jackson.databind.cfg.CoercionInputShape;
import tools.jackson.databind.cfg.DateTimeFeature;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.type.LogicalType;

/**
 * 全应用统一的 JSON 读写入口；错误原样抛出，不将解析失败伪装为空值。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class JsonUtils {
  /**
   * Jackson 3 不可变实例，集中定义严格输入、UTC 时间和空值策略，HTTP 复用该实例。
   */
  private static final JsonMapper MAPPER =
      JsonMapper.builder()
          .findAndAddModules()
          .disable(MapperFeature.ALLOW_COERCION_OF_SCALARS)
          .disable(DeserializationFeature.ACCEPT_FLOAT_AS_INT)
          .enable(DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES)
          .enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
          .disable(DateTimeFeature.WRITE_DATES_AS_TIMESTAMPS)
          .changeDefaultPropertyInclusion(
              value -> value.withValueInclusion(JsonInclude.Include.NON_NULL))
          .withCoercionConfig(
              LogicalType.Textual,
              config ->
                  config
                      .setCoercion(CoercionInputShape.Integer, CoercionAction.Fail)
                      .setCoercion(CoercionInputShape.Float, CoercionAction.Fail)
                      .setCoercion(CoercionInputShape.Boolean, CoercionAction.Fail))
          .build();

  public static String toJson(Object value) {
    return MAPPER.writeValueAsString(value);
  }

  /**
   * 稳定编码请求指纹：递归排序对象键，保留数组顺序及原始值，不改变正常 HTTP 输出。
   */
  public static String toCanonicalJson(Object value) {
    return MAPPER
        .writer()
        .with(SerializationFeature.ORDER_MAP_ENTRIES_BY_KEYS)
        .writeValueAsString(value);
  }

  /** 从 UTF-8 字节流读取 JSON，避免为整个请求分配中间字符串。 */
  public static <T> T fromJson(InputStream json, Class<T> type) {
    return MAPPER.readValue(json, type);
  }

  public static <T> T fromJson(String json, Class<T> type) {
    return MAPPER.readValue(json, type);
  }

  /**
   * 仅供启动组装将同一实例提供给 HTTP；业务与存储代码使用统一读写方法。
   */
  public static JsonMapper sharedMapper() {
    return MAPPER;
  }
}
