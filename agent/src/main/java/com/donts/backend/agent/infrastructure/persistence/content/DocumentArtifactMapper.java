package com.donts.backend.agent.infrastructure.persistence.content;

import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import java.util.List;
import org.apache.ibatis.annotations.*;

/**
 * 作品版本、范围、预算和正式绑定的持久SQL。
 */
@Mapper
public interface DocumentArtifactMapper {
  @Select(
      "SELECT snapshot::text FROM agent_document_artifacts WHERE owner_id=#{l.ownerId} AND task_id=#{l.taskId} AND goal_revision=#{l.goalRevision} AND id=#{id} ORDER BY version DESC LIMIT 1")
  String find(@Param("l") ExecutionLease lease, @Param("id") String id);

  @Select(
      "SELECT snapshot::text FROM agent_document_artifacts WHERE owner_id=#{l.ownerId} AND task_id=#{l.taskId} AND goal_revision=#{l.goalRevision} AND jsonb_exists(snapshot->'callHashes',#{call})")
  String call(@Param("l") ExecutionLease lease, @Param("call") String call);

  @Select(
      "SELECT DISTINCT ON(id) snapshot::text FROM agent_document_artifacts WHERE owner_id=#{ownerId} AND task_id=#{taskId} AND goal_revision=#{goalRevision} ORDER BY id,version DESC")
  List<String> list(ExecutionLease lease);

  @Select(
      "SELECT EXISTS(SELECT 1 FROM agent_document_artifact_bindings b JOIN agent_proposals p ON p.id=b.proposal_id WHERE b.owner_id=#{l.ownerId} AND p.owner_id=#{l.ownerId} AND p.task_id=#{l.taskId} AND p.goal_revision=#{l.goalRevision} AND b.artifact_id=#{id} AND b.version=#{version} AND p.status IN ('pending','executing','unknown'))")
  boolean unresolvedBinding(
      @Param("l") ExecutionLease lease, @Param("id") String id, @Param("version") int version);

  @Insert(
      "INSERT INTO agent_document_artifacts(id,version,owner_id,task_id,goal_revision,call_id,input_hash,run_id,fencing,state,snapshot) VALUES(#{a.id},#{a.version},#{a.ownerId},#{a.taskId},#{a.goalRevision},#{a.callId},#{a.inputHash},#{a.runId},#{a.fencing},#{a.state},CAST(#{json} AS jsonb)) ON CONFLICT(id,version) DO UPDATE SET run_id=excluded.run_id,fencing=excluded.fencing,state=excluded.state,snapshot=excluded.snapshot WHERE (agent_document_artifacts.state='PREPARING' OR (agent_document_artifacts.state='UNAVAILABLE' AND excluded.state='PREPARING') OR (agent_document_artifacts.state='INVALID' AND excluded.state='STOPPED') OR (agent_document_artifacts.state IN ('INVALID','READY','STOPPED','UNAVAILABLE') AND excluded.state='ABANDONED')) AND agent_document_artifacts.owner_id=excluded.owner_id AND agent_document_artifacts.task_id=excluded.task_id AND agent_document_artifacts.goal_revision=excluded.goal_revision AND agent_document_artifacts.input_hash=excluded.input_hash AND agent_document_artifacts.fencing<=excluded.fencing")
  int save(@Param("a") DocumentArtifact artifact, @Param("json") String json);

  @Insert(
      "INSERT INTO agent_document_artifact_usage(owner_id,task_id,bytes,attempts,repairs) SELECT #{l.ownerId},#{l.taskId},#{bytes},1,#{repair} WHERE #{bytes} BETWEEN 0 AND 52428800 ON CONFLICT(task_id) DO UPDATE SET bytes=agent_document_artifact_usage.bytes+excluded.bytes,attempts=agent_document_artifact_usage.attempts+1,repairs=agent_document_artifact_usage.repairs+excluded.repairs WHERE agent_document_artifact_usage.owner_id=excluded.owner_id AND agent_document_artifact_usage.bytes+excluded.bytes<=52428800 AND agent_document_artifact_usage.attempts<10 AND agent_document_artifact_usage.repairs+excluded.repairs<=6")
  int reserve(
      @Param("l") ExecutionLease lease, @Param("bytes") long bytes, @Param("repair") int repair);

  @Insert(
      "INSERT INTO agent_document_artifact_usage(owner_id,task_id,bytes,attempts,repairs) SELECT #{l.ownerId},#{l.taskId},#{bytes},1,#{repair} WHERE #{bytes} BETWEEN 0 AND 52428800 ON CONFLICT(task_id) DO UPDATE SET bytes=agent_document_artifact_usage.bytes+excluded.bytes,attempts=agent_document_artifact_usage.attempts+1,repairs=agent_document_artifact_usage.repairs+excluded.repairs WHERE agent_document_artifact_usage.owner_id=excluded.owner_id AND agent_document_artifact_usage.bytes+excluded.bytes<=52428800 AND agent_document_artifact_usage.attempts<#{maximum}+10 AND agent_document_artifact_usage.repairs+excluded.repairs<=#{maximum}")
  int reserveV2(
      @Param("l") ExecutionLease lease,
      @Param("bytes") long bytes,
      @Param("repair") int repair,
      @Param("maximum") int maximum);

  @Update(
      "UPDATE agent_document_artifact_usage SET bytes=bytes-#{bytes} WHERE owner_id=#{l.ownerId} AND task_id=#{l.taskId} AND bytes>=#{bytes} AND #{bytes}>=0")
  int release(@Param("l") ExecutionLease lease, @Param("bytes") long bytes);

  @Insert(
      "INSERT INTO agent_document_artifact_bindings(proposal_id,artifact_id,version,owner_id) SELECT p.id,a.id,a.version,a.owner_id FROM agent_proposals p JOIN agent_document_artifacts a ON a.task_id=p.task_id AND a.owner_id=p.owner_id AND a.goal_revision=p.goal_revision WHERE p.id=#{proposal} AND p.owner_id=#{l.ownerId} AND p.task_id=#{l.taskId} AND p.goal_revision=#{l.goalRevision} AND a.id=#{id} AND a.state='READY' ORDER BY a.version DESC LIMIT 1 ON CONFLICT DO NOTHING")
  int link(
      @Param("l") ExecutionLease lease, @Param("proposal") String proposal, @Param("id") String id);

  @Select(
      "SELECT a.snapshot::text FROM agent_document_artifact_bindings b JOIN agent_document_artifacts a ON a.id=b.artifact_id AND a.version=b.version WHERE b.owner_id=#{owner} AND b.proposal_id=#{proposal} ORDER BY a.id")
  List<String> proposal(String owner, String proposal);

  @Update(
      "UPDATE agent_document_artifacts a SET state='BOUND',snapshot=jsonb_set(a.snapshot,'{state}','\"BOUND\"'::jsonb) FROM agent_document_artifact_bindings b WHERE b.artifact_id=a.id AND b.version=a.version AND b.owner_id=#{owner} AND b.proposal_id=#{proposal} AND a.state='READY'")
  int bind(String owner, String proposal);

  @Update(
      "UPDATE agent_document_artifacts SET snapshot=jsonb_set(snapshot,ARRAY['callHashes',#{call}],to_jsonb(CAST(#{hash} AS text)),true) WHERE id=#{id} AND version=#{version} AND owner_id=#{l.ownerId} AND task_id=#{l.taskId} AND goal_revision=#{l.goalRevision} AND (snapshot->'callHashes'->>#{call} IS NULL OR snapshot->'callHashes'->>#{call}=#{hash})")
  int alias(
      @Param("l") ExecutionLease lease,
      @Param("id") String id,
      @Param("version") int version,
      @Param("call") String call,
      @Param("hash") String hash);
}
