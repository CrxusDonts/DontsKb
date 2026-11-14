ALTER TABLE agent_model_configuration_versions
    ADD COLUMN reasoning_summary boolean NOT NULL DEFAULT false;
