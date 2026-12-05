"""Read private Agent configuration without evaluating shell code or loading service credentials."""
from pathlib import Path
import shlex


PRIVATE_TEST_SETTINGS = frozenset({'TEST_E2B_API_KEY', 'TEST_E2B_TEMPLATE_ID', 'TEST_TAVILY_API_KEY',
                                   'TEST_MODEL_BASE_URL', 'TEST_MODEL_API_KEY', 'TEST_MODEL_NAME'})
LANGFUSE_SETTINGS = frozenset({'LANGFUSE_BASE_URL', 'LANGFUSE_PUBLIC_KEY', 'LANGFUSE_SECRET_KEY',
                               'LANGFUSE_TRACING_ENVIRONMENT'})


def retired_provider_setting(name: str) -> bool:
    return name in {'BACKEND_AGENT_MODEL_MASTER_KEY', 'BACKEND_AGENT_BASE_URL', 'BACKEND_AGENT_API_KEY', 'BACKEND_AGENT_MODEL_NAME',
                    'BACKEND_AGENT_REASONING_SUMMARY', 'BACKEND_AGENT_COMPLETION_REASONING_EFFORT'} or name.startswith(('BACKEND_AGENT_TAVILY_', 'BACKEND_AGENT_E2B_',
                            'BACKEND_AGENT_ARTIFACT_E2B_', 'TAVILY_', 'E2B_')) or (
        name.startswith('BACKEND_AGENT_SANDBOX_')
        and name != 'BACKEND_AGENT_SANDBOX_STATE_MASTER_KEY'
    )


def java_agent_environment(source: dict[str, str]) -> dict[str, str]:
    """Exclude retired provider settings and dedicated acceptance inputs from ordinary Java launches."""
    return {name: value for name, value in source.items()
            if not retired_provider_setting(name) and not name.startswith('TEST_')}


def read_agent_file(path: Path) -> dict[str, str]:
    if path.is_symlink():
        raise RuntimeError('Agent configuration must be a regular private file.')
    values = {}
    for line in path.read_text(encoding='utf-8').splitlines():
        tokens = shlex.split(line, comments=True)
        if tokens and tokens[0] == 'export':
            tokens = tokens[1:]
        if len(tokens) == 1 and '=' in tokens[0]:
            name, value = tokens[0].split('=', 1)
            if name in PRIVATE_TEST_SETTINGS or name in LANGFUSE_SETTINGS or (
                name.startswith('BACKEND_AGENT_') and not retired_provider_setting(name)
            ):
                values[name] = value
    return values


def load_agent_config(root: Path, source: dict[str, str]) -> dict[str, str]:
    path = root / 'agent-model.env'
    values = read_agent_file(path) if path.exists() or path.is_symlink() else {}
    values.update({
        name: value for name, value in source.items()
        if name.startswith('BACKEND_AGENT_') or name in LANGFUSE_SETTINGS
    })
    values = java_agent_environment(values)
    state_key = root / '.local/e2b-sandbox-state.key'
    if state_key.is_symlink():
        raise RuntimeError('Sandbox state key must be a regular private file.')
    if state_key.is_file():
        values.setdefault('BACKEND_AGENT_SANDBOX_STATE_MASTER_KEY', state_key.read_text().strip())
    return values


def read_e2b_key(path: Path) -> str:
    key = read_agent_file(path).get('TEST_E2B_API_KEY')
    if not key:
        raise RuntimeError('Explicit TEST_E2B_API_KEY absent from private configuration')
    return key
