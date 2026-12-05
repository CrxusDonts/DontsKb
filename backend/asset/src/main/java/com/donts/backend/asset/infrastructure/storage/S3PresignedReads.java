package com.donts.backend.asset.infrastructure.storage;

import com.donts.backend.asset.domain.storage.PresignedReadStorage;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.net.URI;
import java.time.Duration;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import software.amazon.awssdk.core.exception.SdkException;
import software.amazon.awssdk.services.s3.model.GetObjectRequest;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;
import software.amazon.awssdk.services.s3.presigner.model.PresignedGetObjectRequest;

/**
 * 基于 AWS SDK {@link S3Presigner} 的短时只读预签名实现，仅限内部受控调用，不得记录签名地址。
 */
@RequiredArgsConstructor
public class S3PresignedReads implements PresignedReadStorage {
  /**
   * 使用独立签名端点的 SDK 签名器，生命周期由应用容器管理。
   */
  private final S3Presigner presigner;

  /**
   * 运维预先建立的私有存储桶，不允许由调用方或客户端指定。
   */
  private final String bucket;

  @Override
  public URI presignGet(String objectKey, Duration validity) {
    // 1. 先校验对象键与短时有效窗口，在构造请求或访问签名器前拒绝无效输入。
    if (StringUtils.isBlank(objectKey)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    PresignedReadStorage.requireValidity(validity);

    // 2. 分步构造只读 GET 请求并完成 SigV4 预签名，SDK 异常统一映射为依赖不可用。
    try {
      GetObjectRequest request = GetObjectRequest.builder().bucket(bucket).key(objectKey).build();
      PresignedGetObjectRequest signed =
          presigner.presignGetObject(
              builder -> {
                builder.signatureDuration(validity);
                builder.getObjectRequest(request);
              });
      return signed.httpRequest().getUri();
    } catch (SdkException error) {
      throw storageFailure(error);
    }
  }

  private BusinessException storageFailure(SdkException cause) {
    BusinessException failure = new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    failure.initCause(cause);
    return failure;
  }
}
