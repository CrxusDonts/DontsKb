-- 幂等调用绑定规范输入；旧调用没有可核实的输入时禁止按新参数重放。
ALTER TABLE agent_mcp_calls ADD COLUMN input_hash varchar(64) NOT NULL DEFAULT repeat('0',64);
