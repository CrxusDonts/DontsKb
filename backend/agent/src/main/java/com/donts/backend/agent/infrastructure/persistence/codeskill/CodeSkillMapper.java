package com.donts.backend.agent.infrastructure.persistence.codeskill;

import java.util.*;
import org.apache.ibatis.annotations.*;

/**
 * 私人技能的owner约束SQL，命名锁只保护短事务。
 */
@Mapper
public interface CodeSkillMapper {
  @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
  @Select("SELECT pg_advisory_xact_lock(hashtextextended(#{owner}, 43001))::text")
  String lock(String owner);

  @Select("SELECT payload::text FROM agent_code_skills WHERE owner_id=#{owner} AND id=#{id}")
  String find(String owner, String id);

  @Select("SELECT payload::text FROM agent_code_skills WHERE owner_id=#{owner} AND name=#{name}")
  String named(String owner, String name);

  @Select(
      "SELECT payload::text FROM agent_code_skills WHERE owner_id=#{owner} AND status='active' ORDER BY name LIMIT 20")
  List<String> active(String owner);

  @Insert(
      "INSERT INTO agent_code_skills(id,owner_id,name,status,revision,payload) VALUES(#{id},#{owner},#{name},#{status},#{revision},#{json}::jsonb) ON CONFLICT(id) DO UPDATE SET status=excluded.status,revision=excluded.revision,payload=excluded.payload WHERE agent_code_skills.owner_id=excluded.owner_id")
  void save(String owner, String id, String name, String status, long revision, String json);

  @Select(
      "SELECT input_hash FROM agent_code_skill_operations WHERE owner_id=#{owner} AND operation_id=#{op}")
  String hash(String owner, String op);

  @Select(
      "SELECT result::text FROM agent_code_skill_operations WHERE owner_id=#{owner} AND operation_id=#{op}")
  String replay(String owner, String op);

  @Insert(
      "INSERT INTO agent_code_skill_operations(owner_id,operation_id,input_hash,result) VALUES(#{owner},#{op},#{hash},#{json}::jsonb)")
  void operation(String owner, String op, String hash, String json);

  @Insert(
      "INSERT INTO agent_code_skill_bindings(owner_id,sandbox_run_id,skill_id,skill_revision) VALUES(#{owner},#{run},#{skill},#{revision}) ON CONFLICT(sandbox_run_id,skill_id) DO NOTHING")
  void bind(String owner, String run, String skill, long revision);

  @Select(
      "SELECT skill_id AS id,skill_revision AS revision FROM agent_code_skill_bindings WHERE owner_id=#{owner} AND sandbox_run_id=#{run}")
  List<Map<String, Object>> bindings(String owner, String run);

  @Select(
      "SELECT b.sandbox_run_id FROM agent_code_skill_bindings b JOIN agent_sandbox_runs r ON r.id=b.sandbox_run_id AND r.owner_id=b.owner_id WHERE b.owner_id=#{owner} AND b.skill_id=#{skill} AND r.status IN ('creating','running','unknown','closing')")
  List<String> runs(String owner, String skill);
}
