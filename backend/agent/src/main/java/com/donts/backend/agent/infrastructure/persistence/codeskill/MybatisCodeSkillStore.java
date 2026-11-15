package com.donts.backend.agent.infrastructure.persistence.codeskill;

import com.donts.backend.agent.application.codeskill.dto.CodeSkillView;
import com.donts.backend.agent.application.codeskill.port.CodeSkillStore;
import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import java.util.*;
import java.util.function.Supplier;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/**
 * 纯CRUD及短事务锁，不持有远端资源。
 */
@Repository
@RequiredArgsConstructor
public class MybatisCodeSkillStore implements CodeSkillStore {
  /**
   * owner过滤SQL。
   */
  private final CodeSkillMapper mapper;

  @Transactional
  public <T> T locked(String owner, Supplier<T> work) {
    mapper.lock(owner);
    return work.get();
  }

  public Optional<CodeSkillView> replay(String owner, String op, String hash) {
    String original = mapper.hash(owner, op);
    if (original != null && !original.equals(hash)) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    return decode(mapper.replay(owner, op));
  }

  public void operation(String owner, String op, String hash, CodeSkillView result) {
    mapper.operation(owner, op, hash, JsonUtils.toJson(result));
  }

  public Optional<CodeSkillView> find(String owner, String id) {
    return decode(mapper.find(owner, id));
  }

  public Optional<CodeSkillView> named(String owner, String name) {
    return decode(mapper.named(owner, name));
  }

  public List<CodeSkillView> active(String owner) {
    return mapper.active(owner).stream()
        .map(s -> JsonUtils.fromJson(s, CodeSkillView.class))
        .toList();
  }

  public void save(String owner, CodeSkillView skill) {
    mapper.save(
        owner, skill.id(), skill.name(), skill.status(), skill.revision(), JsonUtils.toJson(skill));
  }

  public void bind(String owner, String run, String skill, long revision) {
    mapper.bind(owner, run, skill, revision);
  }

  public Map<String, Long> bindings(String owner, String run) {
    Map<String, Long> result = new HashMap<>();
    for (Map<String, Object> row : mapper.bindings(owner, run)) {
      result.put((String) row.get("id"), ((Number) row.get("revision")).longValue());
    }
    return Map.copyOf(result);
  }

  public List<String> runs(String owner, String skill) {
    return mapper.runs(owner, skill);
  }

  private Optional<CodeSkillView> decode(String value) {
    return Optional.ofNullable(value).map(s -> JsonUtils.fromJson(s, CodeSkillView.class));
  }
}
