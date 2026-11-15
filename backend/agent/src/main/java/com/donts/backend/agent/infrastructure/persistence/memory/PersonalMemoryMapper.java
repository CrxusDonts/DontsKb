package com.donts.backend.agent.infrastructure.persistence.memory;

import com.donts.backend.agent.application.memory.dto.MemorySettings;
import com.donts.backend.agent.application.memory.dto.PersonalMemory;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

@Mapper
public interface PersonalMemoryMapper {
  @Select(
      "SELECT id,content,source_conversation_id,revision,created_at,updated_at,revoked_at FROM agent_memories WHERE owner_id=#{owner} AND revoked_at IS NULL ORDER BY updated_at,id LIMIT 51")
  List<PersonalMemory> list(String owner);

  @Select(
      "SELECT id,content,source_conversation_id,revision,created_at,updated_at,revoked_at FROM agent_memories WHERE owner_id=#{owner} AND id=#{id}")
  PersonalMemory get(String owner, String id);

  @Select("SELECT id FROM identity_accounts WHERE id=#{owner} FOR UPDATE")
  String lock(String owner);

  @Insert(
      "INSERT INTO agent_memories(id,owner_id,content,source_conversation_id) VALUES(#{id},#{owner},#{content},#{source})")
  void insert(String owner, String id, String content, String source);

  @Update(
      "UPDATE agent_memories SET content=#{content},revision=revision+1,updated_at=clock_timestamp() WHERE owner_id=#{owner} AND id=#{id} AND revision=#{revision} AND revoked_at IS NULL")
  int update(String owner, String id, long revision, String content);

  @Update(
      "UPDATE agent_memories SET content='',revoked_at=clock_timestamp(),revision=revision+1,updated_at=clock_timestamp() WHERE owner_id=#{owner} AND id=#{id} AND revision=#{revision} AND revoked_at IS NULL")
  int revoke(String owner, String id, long revision);

  @Select(
      "SELECT result::text FROM agent_memory_operations WHERE owner_id=#{owner} AND operation_id=#{operation} AND fingerprint=#{fingerprint}")
  String result(String owner, String operation, String fingerprint);

  @Select(
      "SELECT count(*) FROM agent_memory_operations WHERE owner_id=#{owner} AND operation_id=#{operation}")
  int used(String owner, String operation);

  @Insert(
      "INSERT INTO agent_memory_operations(owner_id,operation_id,fingerprint,result) VALUES(#{owner},#{operation},#{fingerprint},CAST(#{result} AS jsonb))")
  void record(String owner, String operation, String fingerprint, String result);

  @Select("SELECT enabled,revision FROM agent_memory_settings WHERE owner_id=#{owner}")
  MemorySettings settings(String owner);

  @Insert("INSERT INTO agent_memory_settings(owner_id) VALUES(#{owner}) ON CONFLICT DO NOTHING")
  void initialize(String owner);

  @Update(
      "UPDATE agent_memory_settings SET enabled=#{enabled},revision=revision+1,updated_at=clock_timestamp() WHERE owner_id=#{owner} AND revision=#{revision}")
  int updateSettings(String owner, long revision, boolean enabled);

  @Update(
      "UPDATE agent_memory_operations SET result=CAST(#{result} AS jsonb) WHERE owner_id=#{owner} AND result->>'id'=#{id}")
  void redact(String owner, String id, String result);
}
