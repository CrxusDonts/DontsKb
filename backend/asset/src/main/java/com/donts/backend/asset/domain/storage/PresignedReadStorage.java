package com.donts.backend.asset.domain.storage;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.net.URI;
import java.time.Duration;

/**
 * 为已校验归属的私有对象签发短时只读预签名地址；归属与生命周期校验由应用服务负责。
 */
public interface PresignedReadStorage {
  /**
   * 短时预签名最小有效时长，1 秒。
   */
  Duration MIN_VALIDITY = Duration.ofSeconds(1);

  /**
   * 短时预签名最大有效时长，120 秒。
   */
  Duration MAX_VALIDITY = Duration.ofSeconds(120);

  /**
   * 校验短时只读签名有效时长是否处于 1..120 秒允许区间。
   *
   * @param validity 待校验的签名有效时长
   */
  static void requireValidity(Duration validity) {
    if (validity == null
        || validity.compareTo(MIN_VALIDITY) < 0
        || validity.compareTo(MAX_VALIDITY) > 0) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  /**
   * 为指定服务端对象键生成短时预签名 GET 地址，不得将结果写入日志。
   *
   * @param objectKey 服务端内部对象键，不允许为空白
   * @param validity 签名有效时长，必须处于 1..120 秒区间
   * @return 短时有效的只读预签名地址
   */
  URI presignGet(String objectKey, Duration validity);
}
