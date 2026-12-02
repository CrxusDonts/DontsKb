-- 继承的定时指令是系统事件。原有分支只保存文字，保留已记录的角色。
ALTER TABLE agent_fork_messages
    DROP CONSTRAINT agent_fork_messages_role_check,
    ADD CONSTRAINT agent_fork_messages_role_check CHECK (role IN ('user','assistant','system'));
