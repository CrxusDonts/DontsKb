package com.donts.backend.agent.infrastructure.persistence.content;

import com.donts.backend.agent.application.content.dto.ModelReference;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;

@Mapper
public interface ModelReferenceMapper {
  @Insert(
      "INSERT INTO agent_model_references(ref,kind,owner_id,task_id,goal_revision,object_id,version,digest) VALUES(#{ref},#{kind},#{ownerId},#{taskId},#{goalRevision},#{objectId},#{version},#{digest}) ON CONFLICT(owner_id,task_id,goal_revision,kind,object_id,version) DO NOTHING")
  void insert(ModelReference reference);

  @Select(
      "SELECT ref,kind,owner_id,task_id,goal_revision,object_id,version,digest FROM agent_model_references WHERE owner_id=#{ownerId} AND task_id=#{taskId} AND goal_revision=#{goalRevision} AND kind=#{kind} AND object_id=#{objectId} AND version=#{version}")
  ModelReference findExact(ModelReference reference);

  @Select(
      "SELECT ref,kind,owner_id,task_id,goal_revision,object_id,version,digest FROM agent_model_references WHERE ref=#{ref}")
  ModelReference find(String ref);
}
