package com.donts.backend.agent.application.codeskill.port;

import com.donts.backend.agent.application.codeskill.dto.CodeSkillView;
import java.util.*;
import java.util.function.Supplier;

/**
 * 本人技能及精确操作结果，锁事务不跨远端I/O。
 */
public interface CodeSkillStore {
  <T> T locked(String owner, Supplier<T> work);

  Optional<CodeSkillView> replay(String owner, String operation, String hash);

  void operation(String owner, String operation, String hash, CodeSkillView result);

  Optional<CodeSkillView> find(String owner, String id);

  Optional<CodeSkillView> named(String owner, String name);

  List<CodeSkillView> active(String owner);

  void save(String owner, CodeSkillView skill);

  void bind(String owner, String sandboxRun, String skill, long revision);

  Map<String, Long> bindings(String owner, String sandboxRun);

  List<String> runs(String owner, String skill);
}
