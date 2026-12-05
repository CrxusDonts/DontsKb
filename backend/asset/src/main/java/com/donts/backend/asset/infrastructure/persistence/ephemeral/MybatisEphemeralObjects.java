package com.donts.backend.asset.infrastructure.persistence.ephemeral;

import com.donts.backend.asset.api.TemporaryAssetState;
import com.donts.backend.asset.domain.model.*;
import com.donts.backend.asset.domain.repository.EphemeralObjects;
import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Repository;
import org.springframework.util.CollectionUtils;

@Repository
@RequiredArgsConstructor
public class MybatisEphemeralObjects implements EphemeralObjects {
  /** 临时对象与删除操作行映射。 */
  private final EphemeralMapper mapper;

  @Override
  public Set<String> filterStoredIds(String owner, Collection<String> ids, Instant now) {
    if (StringUtils.isBlank(owner) || CollectionUtils.isEmpty(ids)) {
      return Set.of();
    }
    List<String> distinct = ids.stream().filter(StringUtils::isNotBlank).distinct().toList();
    if (distinct.isEmpty()) {
      return Set.of();
    }
    return Set.copyOf(mapper.filterStoredIds(owner, distinct, now));
  }

  @Override
  public List<EphemeralObject> expiredDue(Instant now, int limit) {
    return mapper.expiredRows(now, limit).stream().map(this::decode).toList();
  }

  @Override
  public Optional<EphemeralObject> find(String owner, String id) {
    EphemeralRow row = mapper.find(owner, id);
    if (row == null) {
      return Optional.empty();
    }
    return Optional.of(decode(row));
  }

  private EphemeralObject decode(EphemeralRow row) {
    Asset asset = JsonUtils.fromJson(row.assetJson(), Asset.class);
    EphemeralObject object =
        EphemeralObject.builder()
            .asset(asset)
            .operationId(row.operationId())
            .state(TemporaryAssetState.fromCode(row.state()))
            .expiresAt(row.expiresAt())
            .expiredOperationId(row.expiredOperationId())
            .expiredAt(row.expiredAt())
            .build();
    return object;
  }

  @Override
  public void publish(EphemeralObject row) {
    mapper.publish(row);
  }

  @Override
  public void reserveExpiration(String owner, String operation, String id) {
    mapper.reserve(owner, operation, id);
    if (!id.equals(mapper.expiration(owner, operation))) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
  }

  @Override
  public void expired(String owner, String id, String operation, Instant now) {
    mapper.expired(owner, id, operation, now);
  }

  @Override
  public void deferExpiration(String owner, String id, Instant retryAt) {
    mapper.deferExpiration(owner, id, retryAt);
  }
}
