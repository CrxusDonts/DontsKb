# /// script
# requires-python = ">=3.10"
# dependencies = ["PyYAML==6.0.4", "jsonschema==4.26.0"]
# ///
"""Validate HTTP references and worked examples against the Java OpenAPI 3.1 source."""

import json
import re
from pathlib import Path

import yaml
from jsonschema import Draft202012Validator, FormatChecker


ROOT = Path(__file__).resolve().parents[1]
API = ROOT / 'backend/backend-app/src/main/resources/static/openapi.yaml'
DOCS = ROOT / 'docs'
AGENT = DOCS / 'examples/agent-edit.json'
GUIDE = DOCS / 'agent-protocol.md'
ARCHIVED = {'components.md', 'ui-surfaces.md', 'agent-cli-roadmap.md', 'internal-agent-architecture-review.md'}
ROUTE = re.compile(r'`(GET|POST|PUT|PATCH|DELETE) (/api/v1/[\w{}/.-]+)(?:\?[^`\n]*)?`')
MARKER = re.compile(r'<!-- openapi (\w+) (\S+) -->')
FENCE = re.compile(r'^(`{3,}|~{3,})')


def operation(spec, method, path, location):
    try:
        return spec['paths'][path][method.lower()]
    except KeyError:
        raise ValueError(f'{location}: unknown OpenAPI operation {method} {path}') from None


def validate(spec, schema, value, location):
    validator = Draft202012Validator(
        {'components': spec['components'], **schema}, format_checker=FormatChecker()
    )
    error = next(validator.iter_errors(value), None)
    if error:
        raise ValueError(f'{location} {error.json_path}: {error.message}')


def prose(lines):
    """Skip literal examples, including the marker shown in the authoring guide."""
    fence = ''
    for index, line in enumerate(lines):
        stripped = line.lstrip()
        if fence:
            if stripped.startswith(fence) and not stripped.rstrip().strip(fence[0]):
                fence = ''
        elif opening := FENCE.match(stripped):
            fence = opening.group()
        else:
            yield index, line


def request_example(lines, index, location):
    marker = MARKER.fullmatch(lines[index].strip())
    start = index + 1
    if start < len(lines) and not lines[start].strip():
        start += 1
    if not marker or start >= len(lines) or lines[start].strip() != '```json':
        raise ValueError(f'{location}: expected an openapi marker followed by a fenced JSON request')
    try:
        end = lines.index('```', start + 1)
        return (*marker.groups(), json.loads('\n'.join(lines[start + 1:end])))
    except ValueError as error:
        raise ValueError(f'{location}: invalid JSON example: {error}') from error


def check_guides(spec):
    count = 0
    requests = {}
    files = [p for p in DOCS.glob('*.md') if p.name not in ARCHIVED]
    files.extend((ROOT / 'backend/docs/features').glob('*.md'))
    files.append(ROOT / 'backend/docs/contracts.md')
    for file in sorted(files):
        lines = file.read_text(encoding='utf-8').splitlines()
        name = file.relative_to(ROOT)
        for index, line in prose(lines):
            location = f'{name}:{index + 1}'
            for method, path in ROUTE.findall(line):
                operation(spec, method, path, location)
                count += 1
            if not line.lstrip().startswith('<!-- openapi'):
                continue
            method, path, value = request_example(lines, index, location)
            endpoint = operation(spec, method, path, location)
            try:
                schema = endpoint['requestBody']['content']['application/json']['schema']
            except KeyError:
                raise ValueError(f'{location}: {method} {path} has no JSON request schema') from None
            validate(spec, schema, value, location)
            requests.setdefault((file, method, path), []).append(value)
    return count, requests


def check_agent(spec, requests):
    example = json.loads(AGENT.read_text(encoding='utf-8'))
    for key, method, suffix in [
        ('snapshot', 'GET', 'conversations/{id}/snapshot'),
        ('send', 'POST', 'conversations/{id}/messages'),
        ('confirm', 'POST', 'proposals/{id}/confirm'),
    ]:
        path = '/api/v1/agent/' + suffix
        endpoint = operation(spec, method, path, AGENT.name)
        response = example[key]
        if method == 'POST':
            if response['request'] not in requests.get((GUIDE, method, path), []):
                raise ValueError(f'{GUIDE.name}: {key} request differs from {AGENT.name}')
            response = response['response']
        validate(spec, endpoint['responses']['200']['content']['application/json']['schema'],
                 response, f'{AGENT.name}: {key}')

    events = example['events']
    for i, event in enumerate(events):
        validate(spec, {'$ref': '#/components/schemas/AgentEvent'}, event, f'{AGENT.name}: events[{i}]')
    frames = re.findall(r'^id:(\d+)\nevent:(\w+)\ndata:(.+)\n\n', GUIDE.read_text(encoding='utf-8'), re.M)
    if not frames:
        raise ValueError(f'{GUIDE.name}: missing sample SSE frame')
    for sequence, kind, body in frames:
        event = json.loads(body)
        if event not in events or (event['sequence'], event['kind']) != (int(sequence), kind):
            raise ValueError(f'{GUIDE.name}: SSE frame {sequence} differs from {AGENT.name}')
    return len(events)


def main():
    spec = yaml.safe_load(API.read_text(encoding='utf-8'))
    count, requests = check_guides(spec)
    events = check_agent(spec, requests)
    print(f'Checked {count} HTTP references, {sum(map(len, requests.values()))} request examples, '
          f'3 Agent responses and {events} SSE events.')


if __name__ == '__main__':
    try:
        main()
    except (ValueError, KeyError) as problem:
        raise SystemExit(str(problem)) from None
