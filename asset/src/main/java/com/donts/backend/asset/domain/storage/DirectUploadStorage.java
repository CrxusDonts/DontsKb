package com.donts.backend.asset.domain.storage;

import com.donts.backend.asset.domain.model.Asset;
import com.donts.backend.asset.domain.model.SignedUpload;
import com.donts.backend.asset.domain.model.UploadedObject;
import java.time.Duration;
import java.util.Optional;

/**
 * 未发布附件的短时直传能力与对象元数据检查，不承担业务归属及发布判断。
 */
public interface DirectUploadStorage {
  SignedUpload sign(Asset asset, Duration validity);

  Optional<UploadedObject> inspect(String objectKey);
}
