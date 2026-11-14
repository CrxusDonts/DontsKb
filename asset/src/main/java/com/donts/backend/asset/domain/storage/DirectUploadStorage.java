package com.donts.backend.asset.domain.storage;

import com.donts.backend.asset.domain.model.Asset;
import com.donts.backend.asset.domain.model.SignedUpload;
import com.donts.backend.asset.domain.model.UploadedObject;
import java.time.Duration;
import java.util.Optional;

/**
 * 生成临时直传签名并检查对象元数据；归属校验和发布判断由调用方负责。
 */
public interface DirectUploadStorage {
  SignedUpload sign(Asset asset, Duration validity);

  Optional<UploadedObject> inspect(String objectKey);
}
