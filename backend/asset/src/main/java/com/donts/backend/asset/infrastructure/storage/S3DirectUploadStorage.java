package com.donts.backend.asset.infrastructure.storage;

import com.donts.backend.asset.domain.model.Asset;
import com.donts.backend.asset.domain.model.SignedUpload;
import com.donts.backend.asset.domain.model.UploadedObject;
import com.donts.backend.asset.domain.storage.DirectUploadStorage;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.time.Duration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import software.amazon.awssdk.core.exception.SdkException;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.*;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;
import software.amazon.awssdk.services.s3.presigner.model.PresignedPutObjectRequest;

@RequiredArgsConstructor
public class S3DirectUploadStorage implements DirectUploadStorage {
  /** 预签名头中应由客户端主机自动推导的 Host 头名。 */
  private static final String SIGNED_HOST_HEADER = "host";

  /** 预签名头中应由请求体长度自动发送的 Content-Length 头名。 */
  private static final String SIGNED_CONTENT_LENGTH_HEADER = "content-length";

  /**
   * 使用内部服务端点的有界 S3 客户端，仅负责检查对象。
   */
  private final S3Client client;

  /**
   * 使用浏览器可达端点的 SDK 签名器，生命周期由应用容器管理。
   */
  private final S3Presigner presigner;

  /**
   * 运维预先建立的私有桶，客户端不能自行指定。
   */
  private final String bucket;

  @Override
  public SignedUpload sign(Asset asset, Duration validity) {
    try {
      // 只签服务端保存的随机键和预期元数据；条件头约束重放不能覆盖原始字节。
      PresignedPutObjectRequest signed =
          presigner.presignPutObject(
              builder -> {
                builder.signatureDuration(validity);
                PutObjectRequest request =
                    PutObjectRequest.builder()
                        .bucket(bucket)
                        .key(asset.objectKey())
                        .contentType(asset.contentType())
                        .contentLength(asset.size())
                        .ifNoneMatch("*")
                        .build();
                builder.putObjectRequest(request);
              });

      // Host 与 Content-Length 已参与签名，由浏览器按 URL 和 Blob 自动发送。
      Map<String, String> headers = new HashMap<>();
      for (Map.Entry<String, List<String>> header : signed.signedHeaders().entrySet()) {
        if (!header.getKey().equalsIgnoreCase(SIGNED_HOST_HEADER)
            && !header.getKey().equalsIgnoreCase(SIGNED_CONTENT_LENGTH_HEADER)) {
          headers.put(header.getKey(), String.join(",", header.getValue()));
        }
      }
      return new SignedUpload(signed.httpRequest().getUri(), headers);
    } catch (SdkException error) {
      throw storageFailure(error);
    }
  }

  @Override
  public Optional<UploadedObject> inspect(String objectKey) {
    try {
      HeadObjectRequest request = HeadObjectRequest.builder().bucket(bucket).key(objectKey).build();
      HeadObjectResponse response = client.headObject(request);
      Long size = response.contentLength();
      if (size == null || size < 0) {
        throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
      }
      return Optional.of(new UploadedObject(size, response.contentType()));
    } catch (S3Exception error) {
      if (error.statusCode() == 404) {
        return Optional.empty();
      }
      throw storageFailure(error);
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
