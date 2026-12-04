package com.donts.backend.asset.infrastructure.storage;

import com.donts.backend.asset.domain.model.Asset;
import com.donts.backend.asset.domain.storage.ObjectStorage;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.io.IOException;
import java.util.Objects;
import lombok.RequiredArgsConstructor;
import software.amazon.awssdk.core.ResponseInputStream;
import software.amazon.awssdk.core.exception.SdkException;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.*;

@RequiredArgsConstructor
public class S3ObjectStorage implements ObjectStorage {
  /**
   * 使用显式凭据、固定端点和有限超时的 S3 客户端。
   */
  private final S3Client client;

  /**
   * 运维预先建立的私有存储桶，不允许来自客户端覆盖。
   */
  private final String bucket;

  @Override
  public void putNew(String objectKey, String contentType, byte[] bytes) {
    try {
      // If-None-Match 防止随机键极小概率碰撞时覆盖已有原始字节。
      PutObjectRequest request =
          PutObjectRequest.builder()
              .bucket(bucket)
              .key(objectKey)
              .contentType(contentType)
              .contentLength((long) bytes.length)
              .ifNoneMatch("*")
              .build();
      RequestBody body = RequestBody.fromBytes(bytes);
      client.putObject(request, body);
    } catch (SdkException error) {
      throw storageFailure(error);
    }
  }

  @Override
  public byte[] read(String objectKey, long expectedSize) {
    if (expectedSize < 0 || expectedSize > Asset.MAX_STORED_BYTES) {
      throw new BusinessException(ErrorCode.INTERNAL_ERROR);
    }
    GetObjectRequest request = GetObjectRequest.builder().bucket(bucket).key(objectKey).build();
    try (ResponseInputStream<GetObjectResponse> stream = client.getObject(request)) {
      Long declaredSize = stream.response().contentLength();
      if (declaredSize == null || declaredSize != expectedSize) {
        stream.abort();
        throw new BusinessException(ErrorCode.INTERNAL_ERROR);
      }
      // 多读一个字节检测损坏，绝不因错误对象响应无界读取或分配内存。
      byte[] bytes = stream.readNBytes(Math.toIntExact(expectedSize) + 1);
      if (bytes.length != expectedSize) {
        stream.abort();
        throw new BusinessException(ErrorCode.INTERNAL_ERROR);
      }
      return bytes;
    } catch (NoSuchKeyException error) {
      BusinessException corrupted = new BusinessException(ErrorCode.INTERNAL_ERROR);
      corrupted.initCause(error);
      throw corrupted;
    } catch (SdkException | IOException error) {
      throw storageFailure(error);
    }
  }

  @Override
  public byte[] readRange(String objectKey, long offset, int length, long expectedSize) {
    if (offset < 0
        || length < 1
        || length > 16384
        || offset > expectedSize - length
        || expectedSize > Asset.MAX_STORED_BYTES) {
      throw new BusinessException(ErrorCode.INTERNAL_ERROR);
    }
    long end = offset + length - 1;
    GetObjectRequest request =
        GetObjectRequest.builder()
            .bucket(bucket)
            .key(objectKey)
            .range("bytes=" + offset + "-" + end)
            .build();
    try (ResponseInputStream<GetObjectResponse> stream = client.getObject(request)) {
      if (!Objects.equals(stream.response().contentLength(), (long) length)
          || !Objects.equals(
              stream.response().contentRange(),
              "bytes " + offset + "-" + end + "/" + expectedSize)) {
        stream.abort();
        throw new BusinessException(ErrorCode.INTERNAL_ERROR);
      }
      byte[] bytes = stream.readNBytes(length + 1);
      if (bytes.length != length) {
        throw new BusinessException(ErrorCode.INTERNAL_ERROR);
      }
      return bytes;
    } catch (SdkException | IOException error) {
      throw storageFailure(error);
    }
  }

  @Override
  public void discardNew(String objectKey) {
    try {
      DeleteObjectRequest request =
          DeleteObjectRequest.builder().bucket(bucket).key(objectKey).build();
      client.deleteObject(request);
    } catch (SdkException error) {
      throw storageFailure(error);
    }
  }

  @Override
  public boolean exists(String objectKey) {
    HeadObjectRequest request = HeadObjectRequest.builder().bucket(bucket).key(objectKey).build();
    try {
      client.headObject(request);
      return true;
    } catch (NoSuchKeyException missing) {
      return false;
    } catch (S3Exception failure) {
      if (failure.statusCode() == 404) {
        return false;
      }
      throw storageFailure(failure);
    } catch (SdkException failure) {
      throw storageFailure(failure);
    }
  }

  private BusinessException storageFailure(Exception cause) {
    BusinessException failure = new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    failure.initCause(cause);
    return failure;
  }
}
