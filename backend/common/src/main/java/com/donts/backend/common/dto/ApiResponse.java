package com.donts.backend.common.dto;

import com.donts.backend.common.error.ErrorCode;
import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * 业务 HTTP 接口的统一响应，不参与健康检查或静态资源处理。
 *
 * @param code 稳定业务编码，成功固定为 success
 * @param desc 当前结果的中文说明，成功固定为成功
 * @param data 成功返回的业务数据；无数据或失败时显式输出 null
 * @param <T>  当前接口的数据类型
 */
public record ApiResponse<T>(
    String code, String desc, @JsonInclude(JsonInclude.Include.ALWAYS) T data) {
  public static <T> ApiResponse<T> success(T data) {
    return new ApiResponse<>("success", "成功", data);
  }

  public static ApiResponse<Void> failure(ErrorCode error) {
    return new ApiResponse<>(error.getCode(), error.getDesc(), null);
  }
}
