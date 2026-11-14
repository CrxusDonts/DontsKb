"""Optional private Agent configuration for Java only; never evaluates shell code."""
import json
from pathlib import Path
import shlex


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
            if name.startswith('BACKEND_AGENT_') or name in {'E2B_SANDBOX_API_KEY', 'TAVILY_API_KEY'}:
                values[name] = value
    return values


def load_agent_config(root: Path, source: dict[str, str]) -> dict[str, str]:
    path = root / 'agent-model.env'
    values = read_agent_file(path) if path.exists() or path.is_symlink() else {}
    values.update({name: value for name, value in source.items()
                   if name.startswith('BACKEND_AGENT_') or name in {'E2B_SANDBOX_API_KEY', 'TAVILY_API_KEY'}})
    for alias, target in {'E2B_SANDBOX_API_KEY': 'BACKEND_AGENT_SANDBOX_E2B_API_KEY',
                          'TAVILY_API_KEY': 'BACKEND_AGENT_TAVILY_API_KEY'}.items():
        if alias in values:
            if target not in source and alias in source:
                values[target] = source[alias]
            else:
                values.setdefault(target, values[alias])
            del values[alias]
    sandbox = root / '.local/e2b-sandbox.json'
    if sandbox.is_symlink():
        raise RuntimeError('Sandbox template selection must be a regular file.')
    if sandbox.is_file():
        values.setdefault('BACKEND_AGENT_SANDBOX_TEMPLATE_ID', json.loads(sandbox.read_text())['templateId'])
    state_key = root / '.local/e2b-sandbox-state.key'
    if state_key.is_symlink():
        raise RuntimeError('Sandbox state key must be a regular private file.')
    if state_key.is_file():
        values.setdefault('BACKEND_AGENT_SANDBOX_STATE_MASTER_KEY', state_key.read_text().strip())
    return values


def read_e2b_key(path: Path) -> str:
    values=read_agent_file(path)
    key=values.get('BACKEND_AGENT_SANDBOX_E2B_API_KEY') or values.get('E2B_SANDBOX_API_KEY')
    if not key:
        raise RuntimeError('E2B credential absent from private configuration')
    return key
