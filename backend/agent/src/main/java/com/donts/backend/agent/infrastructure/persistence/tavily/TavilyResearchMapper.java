package com.donts.backend.agent.infrastructure.persistence.tavily;

import com.donts.backend.agent.application.tavily.dto.TavilyResearchJob;
import org.apache.ibatis.annotations.*;

/**
 * 研究作业唯一键与不可逆状态转移的SQL入口。
 */
@Mapper
public interface TavilyResearchMapper {
  @Select(
      "SELECT id,owner_id,task_id,goal_revision,input_hash,credential_version,state,request_id,reason FROM agent_tavily_research WHERE owner_id=#{owner} AND task_id=#{task} AND goal_revision=#{revision}")
  TavilyResearchJob find(String owner, String task, long revision);

  @Insert(
      "INSERT INTO agent_tavily_research(id,owner_id,task_id,goal_revision,input_hash,credential_version,state) VALUES(#{id},#{ownerId},#{taskId},#{goalRevision},#{inputHash},#{credentialVersion},'PREPARED') ON CONFLICT(task_id,goal_revision) DO NOTHING")
  int reserve(TavilyResearchJob candidate);

  @Update(
      "UPDATE agent_tavily_research SET request_id=#{request},state='SUBMITTED',reason=NULL,updated_at=now() WHERE id=#{id} AND state='PREPARED'")
  int submitted(String id, String request);

  @Update(
      "UPDATE agent_tavily_research SET state=#{state},reason=#{reason},updated_at=now() WHERE id=#{id} AND state IN ('PREPARED','SUBMITTED') AND (#{state}='FAILED' OR request_id IS NULL)")
  int failed(String id, String reason, String state);

  @Update(
      "UPDATE agent_tavily_research SET state='COMPLETED',reason=NULL,updated_at=now() WHERE id=#{id} AND state='SUBMITTED' AND request_id IS NOT NULL")
  int completed(String id);
}
