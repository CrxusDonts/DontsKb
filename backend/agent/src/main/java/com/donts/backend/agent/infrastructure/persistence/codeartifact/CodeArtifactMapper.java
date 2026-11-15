package com.donts.backend.agent.infrastructure.persistence.codeartifact;

import java.util.List;
import org.apache.ibatis.annotations.*;

/**
 * 独立作品、版本CAS、不可变文件绑定和操作回放。
 */
@Mapper
public interface CodeArtifactMapper {
  /**
   * 仅内部反序列化用的持久化投影。
   */
  String HEADER =
      "SELECT jsonb_build_object('id',id,'ownerId',owner_id,'title',title,'latestVersion',latest_version,'nextVersion',next_version)::text FROM agent_code_artifacts ";

  @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
  @Select(HEADER + "WHERE owner_id=#{owner} AND id=#{id}")
  String header(String owner, String id);

  @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
  @Select(HEADER + "WHERE owner_id=#{owner} AND id=#{id} FOR UPDATE")
  String lockHeader(String owner, String id);

  @Insert("INSERT INTO agent_code_artifacts(id,owner_id,title) VALUES(#{id},#{owner},#{title})")
  void create(String owner, String id, String title);

  @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
  @Select(
      "UPDATE agent_code_artifacts SET next_version=next_version+1 WHERE owner_id=#{owner} AND id=#{id} RETURNING next_version")
  Integer allocate(String owner, String id);

  @Select("SELECT payload::text FROM agent_code_versions WHERE owner_id=#{owner} AND id=#{id}")
  String find(String owner, String id);

  @Select(
      "SELECT payload::text FROM agent_code_versions WHERE owner_id=#{owner} AND artifact_id=#{artifact} AND version=#{version}")
  String version(String owner, String artifact, int version);

  @Select(
      "SELECT payload::text FROM agent_code_versions WHERE owner_id=#{owner} AND task_id=#{task} AND goal_revision=#{revision} AND state='preparing' LIMIT 1")
  String active(String owner, String task, long revision);

  @Select(
      "SELECT v.payload::text FROM agent_code_operations o JOIN agent_code_versions v ON v.id=o.draft_id AND v.owner_id=o.owner_id WHERE o.owner_id=#{owner} AND o.task_id=#{task} AND o.operation_id=#{operation}")
  String operation(String owner, String task, String operation);

  @Select(
      "SELECT input_hash FROM agent_code_operations WHERE owner_id=#{owner} AND task_id=#{task} AND operation_id=#{operation}")
  String operationHash(String owner, String task, String operation);

  @Insert(
      "INSERT INTO agent_code_operations(owner_id,task_id,operation_id,input_hash,draft_id) VALUES(#{owner},#{task},#{operation},#{hash},#{draft})")
  void bindOperation(String owner, String task, String operation, String hash, String draft);

  @Insert(
      "INSERT INTO agent_code_versions(id,owner_id,task_id,artifact_id,version,goal_revision,state,payload) VALUES(#{id},#{owner},#{task},#{artifact},#{version},#{revision},#{state},CAST(#{payload} AS jsonb))")
  void insert(
      String id,
      String owner,
      String task,
      String artifact,
      int version,
      long revision,
      String state,
      String payload);

  @Update(
      "UPDATE agent_code_versions SET state=#{state},payload=CAST(#{payload} AS jsonb) WHERE owner_id=#{owner} AND id=#{id}")
  void save(String owner, String id, String state, String payload);

  @Update(
      "UPDATE agent_code_artifacts SET latest_version=#{version},title=#{title},updated_at=now() WHERE owner_id=#{owner} AND id=#{artifact} AND latest_version=#{base}")
  int advance(String owner, String artifact, int base, int version, String title);

  @Insert(
      "INSERT INTO agent_code_files(draft_id,owner_id,path,asset_id) VALUES(#{draft},#{owner},#{path},#{asset}) ON CONFLICT DO NOTHING")
  void file(String owner, String draft, String path, String asset);

  @Select(
      "SELECT v.payload::text FROM agent_code_artifacts a JOIN agent_code_versions v ON v.artifact_id=a.id AND v.owner_id=a.owner_id AND v.version=a.latest_version WHERE a.owner_id=#{owner} AND a.id>#{after} AND position(lower(#{query}) in lower(a.title))>0 AND v.state='published' ORDER BY a.id LIMIT #{limit}")
  List<String> list(String owner, String query, String after, int limit);

  @Select(
      "SELECT payload::text FROM agent_code_versions WHERE owner_id=#{owner} AND artifact_id=#{artifact} AND state='published' AND version>#{after} ORDER BY version LIMIT #{limit}")
  List<String> versions(String owner, String artifact, int after, int limit);

  @Select(
      "SELECT payload::text FROM agent_code_versions WHERE owner_id=#{owner} AND task_id=#{task} ORDER BY created_at,id")
  List<String> task(String owner, String task);
}
