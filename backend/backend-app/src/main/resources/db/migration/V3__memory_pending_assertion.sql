-- 后台待印证偏好观察直接持久化提炼后的规则断言，不再依赖原句精确子串位置。
ALTER TABLE public.agent_preference_observations
    ADD COLUMN IF NOT EXISTS assertion text;

ALTER TABLE public.agent_preference_observations
    DROP CONSTRAINT IF EXISTS agent_preference_observations_assertion_check;

ALTER TABLE public.agent_preference_observations
    ADD CONSTRAINT agent_preference_observations_assertion_check
    CHECK (assertion IS NULL OR char_length(assertion) <= 1024);
