package com.donts.backend.asset.application;

import com.donts.backend.asset.domain.model.Asset;
import com.donts.backend.asset.domain.model.ManagedUploadState;
import com.donts.backend.asset.domain.repository.AssetUploadRequests;
import com.donts.backend.asset.domain.storage.ObjectStorage;
import com.donts.backend.common.error.*;

/** 不可变PUT丢响应时核实原键，已确认的字节损坏与暂时无法核实分别处理。 */
final class VerifiedAssetWrites {
  private VerifiedAssetWrites() {}

  static void put(
      ObjectStorage storage,
      AssetUploadRequests requests,
      Asset prepared,
      String operation,
      byte[] bytes) {
    try {
      storage.putNew(prepared.objectKey(), prepared.contentType(), bytes);
    } catch (RuntimeException unknown) {
      byte[] found;
      try {
        found = storage.read(prepared.objectKey(), prepared.size());
      } catch (RuntimeException verification) {
        if (confirmedCorruption(storage, prepared, verification)) {
          requests.settle(prepared.ownerId(), operation, ManagedUploadState.CONFLICT);
          throw verification;
        }
        unknown.addSuppressed(verification);
        throw unknown;
      }
      if (found.length != prepared.size() || !Asset.sha256(found).equals(prepared.sha256())) {
        requests.settle(prepared.ownerId(), operation, ManagedUploadState.CONFLICT);
        throw new BusinessException(ErrorCode.INTERNAL_ERROR);
      }
    }
  }

  private static boolean confirmedCorruption(
      ObjectStorage storage, Asset prepared, RuntimeException failure) {
    if (!(failure instanceof BusinessException business)
        || business.getCode() != ErrorCode.INTERNAL_ERROR) {
      return false;
    }
    try {
      return storage.exists(prepared.objectKey());
    } catch (RuntimeException unverified) {
      failure.addSuppressed(unverified);
      return false;
    }
  }
}
