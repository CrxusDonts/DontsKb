"""No-cost comparisons. Only the A pair drives AgentScope and a model HTTP endpoint."""
import copy
import json
import subprocess
import time
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.request import Request, urlopen
from zipfile import ZipFile

CAPS = (16384, 32768)
SOURCES = [{'id': f'S{index:02}', 'reviewed': index * 2, 'passed': index}
           for index in range(1, 14)]
CAP_GOAL = '根据同一组校对样本写摘要和三张图。资料：' + json.dumps(SOURCES, separators=(',', ':'))
CAP_ANSWER = '13 份资料共审核 182 项，通过 91 项，待复查 91 项。'
TOPICS = ('审核', '通过', '待复查')
INSERT_MARKER = '<!-- insert more bars -->'
STRATEGIES = {
    'direct': '每张图独立整份写入。',
    'skeleton': '先写小骨架，再以唯一标记为边界做精确局部编辑。',
    'scripted': '用紧凑数据和程序循环一次生成三张图。',
}
STRATEGY_CAP = CAPS[0]



def synthetic_usage(cap):
    thinking = cap - 13 if cap == CAPS[0] else 7
    return {
        'promptTokenCount': 41, 'toolUsePromptTokenCount': 0, 'cachedContentTokenCount': 4,
        'candidatesTokenCount': 13, 'thoughtsTokenCount': thinking,
        'totalTokenCount': 41 + 13 + thinking,
    }


def cap_response(model, payload):
    """The fake provider chooses the boundary on purpose. This is not a tokenizer."""
    config = payload.get('generationConfig', {})
    cap = config.get('maxOutputTokens')
    assert len(model.cap_requests) < len(CAPS), 'A pair expected one request per arm'
    assert cap == CAPS[len(model.cap_requests)]
    assert any(CAP_GOAL in part.get('text', '') for entry in payload['contents'] for part in entry['parts'])
    config_without_cap = {key: value for key, value in config.items() if key != 'maxOutputTokens'}
    normalized = copy.deepcopy({**payload, 'generationConfig': config_without_cap})
    task_ids = []
    for entry in normalized['contents']:
        for part in entry['parts']:
            text = part.get('text', '')
            if '"contextKind":"working_set"' not in text:
                continue
            # Each fresh task projects its own UUID and touchedAt into one working-set fact.
            preamble, _, facts = text.partition('\n')
            working_set = json.loads(facts)
            assert working_set['contextKind'] == 'working_set' and len(working_set['data']) == 1
            current = working_set['data'][0]
            assert current['ref']['refType'] == 'task'
            task_id = current['ref']['taskId']
            assert current['sourceTaskId'] == task_id and current['touchedAt']
            task_ids.append(task_id)
            current['ref']['taskId'] = current['sourceTaskId'] = '<current-task-id>'
            current['touchedAt'] = '<current-task-timestamp>'
            part['text'] = preamble + '\n' + json.dumps(working_set, ensure_ascii=False, separators=(',', ':'))
    assert len(task_ids) == 1, 'Expected exactly one current-task reference'
    model.cap_task_ids.append(task_ids[0])
    if model.cap_requests:
        differing = sorted(key for key in normalized.keys() | model.cap_first_payload.keys()
                           if normalized.get(key) != model.cap_first_payload.get(key))
        assert not differing, f'Outbound request unexpectedly differs beyond cap in: {differing}'
    else:
        model.cap_first_payload = normalized
        model.cap_original_payload = copy.deepcopy(payload)
    model.cap_requests.append(cap)
    return cap_candidates(cap)


def cap_candidates(cap):
    if cap == CAPS[0]:
        return [{'content': {'role': 'model', 'parts': [{'text': '夹具故意截断的摘要'}]},
                 'finishReason': 'MAX_TOKENS'}]
    return [{'content': {'role': 'model', 'parts': [{'text': CAP_ANSWER}]}, 'finishReason': 'STOP'}]


def strict_cap_response(model, payload):
    cap = payload.get('generationConfig', {}).get('maxOutputTokens')
    assert len(model.strict_cap_requests) < len(CAPS) and cap == CAPS[len(model.strict_cap_requests)]
    expected = copy.deepcopy(model.cap_original_payload)
    expected['generationConfig']['maxOutputTokens'] = cap
    assert payload == expected, 'Frozen request replay differs beyond maxOutputTokens'
    model.strict_cap_requests.append(cap)
    return cap_candidates(cap)


def replay_frozen_cap_pair(model):
    model.strict_cap_requests = []
    results = []
    for cap in CAPS:
        payload = copy.deepcopy(model.cap_original_payload)
        payload['generationConfig']['maxOutputTokens'] = cap
        body = json.dumps(payload, ensure_ascii=False, separators=(',', ':')).encode()
        request = Request(f'http://127.0.0.1:{model.server_port}/v1beta/models/gemini-test:streamGenerateContent',
                          data=body, headers={'Content-Type': 'application/json'})
        with urlopen(request, timeout=10) as response:
            line = response.readline().decode()
        terminal = json.loads(line.removeprefix('data: '))['candidates'][0]['finishReason']
        assert terminal == ('MAX_TOKENS' if cap == CAPS[0] else 'STOP')
        results.append({'wireCap': cap, 'injectedTerminal': terminal})
    assert model.strict_cap_requests == list(CAPS)
    model.strict_cap_requests = None
    return {'scope': 'exact frozen request replay to the same loopback provider fixture',
            'sameJsonExceptMaxOutputTokens': True, 'samples': results}


# Script input contains data and a reusable loop, with no prebuilt answers or files.
RENDERER = """from pathlib import Path

for name, values in [('审核', [r for _, r, p in rows]), ('通过', [p for _, r, p in rows]),
                     ('待复查', [r-p for _, r, p in rows])]:
    bars = ''.join(f'<rect x="{i * 30}" y="{30 - n}" width="20" height="{n}" '
                   f'aria-label="{source}: {n}"/>' for i, ((source, _, _), n) in enumerate(zip(rows, values)))
    body = (f'<!doctype html><html lang="zh"><meta charset="utf-8"><title>{name}</title>'
            f'<h1>{name}</h1><p>合计 {sum(values)} 项</p>'
            f'<svg role="img" aria-label="{name}" viewBox="0 0 400 30">{bars}</svg></html>')
    Path(name + '.html').write_text(body, encoding='utf-8')
"""


def local_strategy_pair(directory):
    """Compare three repository-owned write strategies without E2B or a paid model."""

    def args_bytes(args):
        return len(json.dumps(args, ensure_ascii=False, separators=(',', ':')).encode())

    def summarize(calls, started):
        sizes = list(map(args_bytes, calls))
        return {'completeFiles': 3, 'fixtureCalls': len(calls),
                'argumentUtf8Bytes': sum(sizes), 'maxArgumentUtf8Bytes': max(sizes),
                'localMs': round(1000 * (time.monotonic() - started), 2)}

    direct = directory / 'direct'
    skeleton = directory / 'skeleton'
    scripted = directory / 'scripted'
    for folder in (direct, skeleton, scripted):
        folder.mkdir()
    rows = [(source['id'], source['reviewed'], source['passed']) for source in SOURCES]
    code = f'rows = {rows!r}\n' + RENDERER
    command = "python3 -I - <<'PY'\n" + code + "PY"
    started = time.monotonic()
    subprocess.run(['/bin/sh', '-c', command], cwd=scripted, check=True, timeout=10)
    scripted_metrics = summarize([{'command': command}], started)
    originals = [(topic + '.html', (scripted / (topic + '.html')).read_text(encoding='utf-8'))
                 for topic in TOPICS]

    started = time.monotonic()
    direct_calls = []
    for path, content in originals:
        direct_calls.append({'path': path, 'content': content})
        (direct / path).write_text(content, encoding='utf-8')
    direct_metrics = summarize(direct_calls, started)

    started = time.monotonic()
    skeleton_calls = []
    for path, content in originals:
        prefix, chart = content.split('<rect ', 1)
        bars, suffix = chart.rsplit('/>', 1)
        bars = ['<rect ' + bar + '/>' for bar in bars.split('/><rect ')]
        assert len(bars) == len(SOURCES)
        target = skeleton / path
        initial = prefix + INSERT_MARKER + suffix
        skeleton_calls.append({'path': path, 'content': initial})
        target.write_text(initial, encoding='utf-8')
        # One unique marker per edit, like AgentScope edit_file. Each edit adds up to five bars.
        for index in range(0, len(bars), 5):
            replacement = ''.join(bars[index:index + 5])
            if index + 5 < len(bars):
                replacement += INSERT_MARKER
            current = target.read_text(encoding='utf-8')
            assert current.count(INSERT_MARKER) == 1
            skeleton_calls.append({'path': path, 'old_string': INSERT_MARKER, 'new_string': replacement})
            target.write_text(current.replace(INSERT_MARKER, replacement, 1), encoding='utf-8')
    skeleton_metrics = summarize(skeleton_calls, started)

    for topic, total in zip(TOPICS, (182, 91, 91)):
        path = scripted / f'{topic}.html'
        contents = path.read_text(encoding='utf-8')
        assert f'合计 {total} 项' in contents
        assert contents.count('<rect ') == len(SOURCES)
        assert all(source['id'] + ':' in contents for source in SOURCES)
        for folder in (direct, skeleton):
            assert (folder / path.name).read_bytes() == path.read_bytes()
    assert scripted_metrics['argumentUtf8Bytes'] < direct_metrics['argumentUtf8Bytes']
    assert skeleton_metrics['maxArgumentUtf8Bytes'] < direct_metrics['maxArgumentUtf8Bytes']
    metrics = {
        'scope': 'one local mechanically generated comparison, no provider or sandbox',
        'sources': len(SOURCES),
        'identicalFiles': len(TOPICS),
        'direct': direct_metrics,
        'skeleton': skeleton_metrics,
        'scripted': scripted_metrics,
        'fixedModelCap': None,
        'truncationRate': None,
        'providerCost': None,
        'externalCost': 0,
    }

    plans = {
        'direct': [{'name': 'write_file', 'args': args} for args in direct_calls],
        'skeleton': [{'name': 'edit_file' if 'old_string' in args else 'write_file', 'args': args}
                     for args in skeleton_calls],
        'scripted': [{'name': 'execute', 'args': {'command': command}}],
    }
    return metrics, plans


def strategy_response(model, payload):
    config = payload.get('generationConfig', {})
    cap = config.get('maxOutputTokens')
    assert cap == STRATEGY_CAP, f'B fixture needed a fixed cap, got {cap}'
    normalized = copy.deepcopy(payload)
    strategies_by_text = {text: name for name, text in STRATEGIES.items()}
    instructions = []
    # GeminiChatFormatter serializes the system message as a user-role Content.
    for entry in normalized['contents']:
        for part in entry['parts']:
            instruction = strategies_by_text.get(part.get('text'))
            if instruction:
                instructions.append(instruction)
                part['text'] = '<registered strategy instruction>'
    assert len(instructions) == 1, 'Expected exactly one strategy instruction'
    strategy = instructions[0]
    assert strategy not in model.strategy_requests, 'Unexpected repeated B strategy'
    if model.strategy_requests:
        assert normalized == model.strategy_first_payload, 'B request differs beyond the strategy instruction'
    else:
        model.strategy_first_payload = normalized
    assert any(CAP_GOAL in part.get('text', '') for entry in payload['contents'] for part in entry['parts'])
    tool_schemas = {decl['name']: decl.get('parametersJsonSchema', decl.get('parameters'))
                    for tool in payload.get('tools', []) for decl in tool.get('functionDeclarations', [])}
    assert set(tool_schemas) == {'write_file', 'edit_file', 'execute'}
    model.strategy_requests[strategy] = cap
    parts = []
    for call in model.strategy_plans[strategy]:
        schema = tool_schemas[call['name']]
        assert set(schema['required']) <= call['args'].keys() <= schema['properties'].keys()
        parts.append({'functionCall': call, 'thoughtSignature': 'c3ludGhldGlj'})
    return [{'content': {'role': 'model', 'parts': parts}, 'finishReason': 'STOP'}]


def run_strategy_probe(runtime, model, plans):
    model.strategy_requests = {}
    model.strategy_plans = plans
    frozen_jar = runtime.directory / 'donts-backend.jar'
    source = Path(__file__).with_name('GeminiStrategyProbe.java')
    java_home = runtime.environment.get('JAVA_HOME')
    java = str(Path(java_home) / 'bin/java') if java_home else 'java'
    with TemporaryDirectory(prefix='strategy-sdk-', dir=runtime.directory) as temporary:
        folder = Path(temporary)
        with ZipFile(frozen_jar) as backend:
            backend.extractall(folder, [name for name in backend.namelist()
                                        if name.startswith('BOOT-INF/lib/') and name.endswith('.jar')])
        (folder / 'goal.txt').write_text(CAP_GOAL, encoding='utf-8')
        for strategy, instruction in STRATEGIES.items():
            (folder / f'{strategy}.txt').write_text(instruction, encoding='utf-8')
        started = time.monotonic()
        runtime.run([java, '-cp', str(folder / 'BOOT-INF/lib/*'), str(source),
                     f'http://127.0.0.1:{model.server_port}', str(folder), str(STRATEGY_CAP)],
                    runtime.environment, folder, 'strategy-sdk', 60)
        protocol_ms = round(1000 * (time.monotonic() - started), 2)
        assert model.strategy_requests == dict.fromkeys(STRATEGIES, STRATEGY_CAP)
        for strategy in STRATEGIES:
            calls = json.loads((folder / f'{strategy}-returned.json').read_text(encoding='utf-8'))
            # Execute only the exact repository-owned fixtures; never execute untrusted model output.
            assert calls == plans[strategy], f'SDK changed the tool arguments for {strategy}'
            replay = runtime.directory / f'{strategy}-sdk-replay'
            replay.mkdir()
            for call in calls:
                args = call['args']
                if call['name'] == 'execute':
                    subprocess.run(['/bin/sh', '-c', args['command']], cwd=replay, check=True, timeout=10)
                    continue
                path = replay / args['path']
                if call['name'] == 'write_file':
                    path.write_text(args['content'], encoding='utf-8')
                    continue
                before = path.read_text(encoding='utf-8')
                assert before.count(args['old_string']) == 1
                path.write_text(before.replace(args['old_string'], args['new_string'], 1), encoding='utf-8')
            for topic in TOPICS:
                name = f'{topic}.html'
                assert (replay / name).read_bytes() == (runtime.directory / strategy / name).read_bytes()
    return {
        'scope': 'pinned AgentScope Gemini SDK and SDK tool schemas, local replay without E2B',
        'fixedModelCap': STRATEGY_CAP, 'wireCaps': model.strategy_requests,
        'samePayloadExceptSystemInstruction': True, 'samplesPerArm': 1,
        'verifiedReplayedFilesPerArm': len(TOPICS), 'protocolAndJvmStartupMs': protocol_ms,
        'providerCost': None, 'externalCost': 0,
    }
