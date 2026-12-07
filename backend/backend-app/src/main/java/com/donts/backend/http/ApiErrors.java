package com.donts.backend.http;

import cn.dev33.satoken.exception.NotLoginException;
import cn.dev33.satoken.exception.SaTokenException;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.http.SecurityHttpHeaders;
import jakarta.servlet.http.HttpServletResponse;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.exception.ExceptionUtils;
import org.redisson.client.RedisException;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.HttpMediaTypeNotSupportedException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.request.async.AsyncRequestNotUsableException;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.MultipartException;
import org.springframework.web.multipart.support.MissingServletRequestPartException;
import org.springframework.web.servlet.NoHandlerFoundException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

@RestControllerAdvice
@Slf4j
public class ApiErrors {
  /**
   * 触发限流时通过 Retry-After 返回给客户端的默认退避秒数。
   */
  private static final String RETRY_AFTER_SECONDS = "60";

  @ExceptionHandler(BusinessException.class)
  ApiResponse<Void> business(BusinessException error, HttpServletResponse response) {
    ErrorCode code = error.getCode();
    if (code.getStatus() >= 500) {
      log.warn("业务请求返回服务端错误，code={}, status={}", code.getCode(), code.getStatus());
    }
    return response(code, response);
  }

  @ExceptionHandler(NotLoginException.class)
  ApiResponse<Void> unauthenticated(NotLoginException error, HttpServletResponse response) {
    return response(ErrorCode.UNAUTHENTICATED, response);
  }

  @ExceptionHandler(SaTokenException.class)
  ApiResponse<Void> saToken(SaTokenException error, HttpServletResponse response) {
    RedisException redis = ExceptionUtils.throwableOfType(error, RedisException.class);
    if (redis != null) {
      log.warn("依赖访问失败，异常类别：{}", redis.getClass().getSimpleName());
      return response(ErrorCode.DEPENDENCY_UNAVAILABLE, response);
    }
    return response(ErrorCode.UNAUTHENTICATED, response);
  }

  @ExceptionHandler({
    HttpMessageNotReadableException.class,
    MethodArgumentTypeMismatchException.class,
    MissingServletRequestParameterException.class,
    MissingServletRequestPartException.class
  })
  ApiResponse<Void> malformed(Exception error, HttpServletResponse response) {
    return response(ErrorCode.INVALID_INPUT, response);
  }

  @ExceptionHandler(MaxUploadSizeExceededException.class)
  ApiResponse<Void> oversizedUpload(
      MaxUploadSizeExceededException error, HttpServletResponse response) {
    return response(ErrorCode.PAYLOAD_TOO_LARGE, response);
  }

  @ExceptionHandler(MultipartException.class)
  ApiResponse<Void> malformedUpload(MultipartException error, HttpServletResponse response) {
    return response(ErrorCode.INVALID_INPUT, response);
  }

  @ExceptionHandler({DataAccessResourceFailureException.class, RedisException.class})
  ApiResponse<Void> unavailable(Exception error, HttpServletResponse response) {
    // 只记录类别，避免底层异常文本泄露 SQL 参数、正文或凭据。
    log.warn("依赖访问失败，异常类别：{}", error.getClass().getSimpleName());
    return response(ErrorCode.DEPENDENCY_UNAVAILABLE, response);
  }

  @ExceptionHandler({NoResourceFoundException.class, NoHandlerFoundException.class})
  ApiResponse<Void> missingRoute(Exception error, HttpServletResponse response) {
    return response(ErrorCode.NOT_FOUND, response);
  }

  @ExceptionHandler(HttpRequestMethodNotSupportedException.class)
  ApiResponse<Void> methodNotAllowed(
      HttpRequestMethodNotSupportedException error, HttpServletResponse response) {
    String[] supported = error.getSupportedMethods();
    if (supported != null) {
      response.setHeader(HttpHeaders.ALLOW, String.join(", ", supported));
    }
    return response(ErrorCode.METHOD_NOT_ALLOWED, response);
  }

  @ExceptionHandler(HttpMediaTypeNotSupportedException.class)
  ApiResponse<Void> mediaType(
      HttpMediaTypeNotSupportedException error, HttpServletResponse response) {
    return response(ErrorCode.UNSUPPORTED_MEDIA_TYPE, response);
  }

  @ExceptionHandler(AsyncRequestNotUsableException.class)
  void asyncNotUsable(AsyncRequestNotUsableException error) {
    log.debug("异步响应通道已断开：{}", error.getClass().getSimpleName());
  }

  @ExceptionHandler(Exception.class)
  ApiResponse<Void> unexpected(Exception error, HttpServletResponse response) {
    String contentType = response.getContentType();
    if (response.isCommitted()
        || (contentType != null && contentType.startsWith(MediaType.TEXT_EVENT_STREAM_VALUE))) {
      log.warn("响应已提交或流通道已关闭，异常类别：{}", error.getClass().getSimpleName());
      return null;
    }
    log.error("请求未完成，异常类别：{}", error.getClass().getSimpleName());
    return response(ErrorCode.INTERNAL_ERROR, response);
  }

  private ApiResponse<Void> response(ErrorCode code, HttpServletResponse response) {
    response.setStatus(code.getStatus());
    response.setHeader(HttpHeaders.CACHE_CONTROL, SecurityHttpHeaders.CACHE_CONTROL_NO_STORE);
    if (code == ErrorCode.RATE_LIMITED) {
      response.setHeader(HttpHeaders.RETRY_AFTER, RETRY_AFTER_SECONDS);
    }
    return ApiResponse.failure(code);
  }
}
