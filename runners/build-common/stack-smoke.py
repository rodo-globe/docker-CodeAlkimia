#!/usr/bin/env python3
"""
Evidence of a destination stack (PLAN 6.2, design S1/S2): the EMPTY scaffold of
a project of the stack (no generated artifact), rendered by the core from the
stack declarations (`make stack-export`), is

  1. compiled, tested and packaged with the BUILD image of the stack WITHOUT
     network, with the isolation posture of the sandbox of the execution broker
     (--network none, read-only root, user 65534, no capabilities, no new
     privileges, pids/memory/cpu limits, scratch only in the workspace and the
     writable folders the stack declares), running exactly the commands the
     stack declares (stack.json);
  2. started with the RUNTIME image of the stack, the bundle of the build placed
     under its mount, against a PostgreSQL of test in a network of test, with
     the environment the stack declares by role and a public base path; the
     readiness probe of the stack must answer, the front end must be served
     with its base, and the error contract must answer as a problem detail.

Containers, network and folders of the test are removed at the end. Prints a
summary with times and sizes. Usage: stack-smoke.py <export-dir> <stack-id> [dbms]
"""
import json
import os
import secrets
import shlex
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

PREFIX = 'cak-stacksmoke'
PIDS_LIMIT = os.environ.get('CAK_SMOKE_PIDS_LIMIT', '256')


def run(args, check=True, capture=False):
    result = subprocess.run(args, check=False, text=True, capture_output=capture)
    if check and result.returncode != 0:
        if capture:
            sys.stderr.write(result.stdout + result.stderr)
        raise SystemExit(f'command failed ({result.returncode}): {" ".join(args[:6])}…')
    return result


def du(path):
    return int(run(['du', '-sb', path], capture=True).stdout.split()[0])


def mb(n):
    return f'{n / 1024 / 1024:.1f} MB'


def image_size(image):
    return int(run(['docker', 'image', 'inspect', image, '--format', '{{.Size}}'], capture=True).stdout.strip())


def phase_script(build, commands):
    # As the core writes a phase (assembly/build-plan.ts): the declared home is created, then the commands run in order.
    lines = ['set -eu']
    if build['env'].get('HOME'):
        lines.append(f'mkdir -p {shlex.quote(build["env"]["HOME"])}')
    for command in commands:
        workdir = os.path.join(build['workspace'], command['workdir'])
        lines.append(f'echo "== {command["id"]}: {" ".join(command["argv"])}"')
        lines.append(f'cd {shlex.quote(workdir)} && {" ".join(shlex.quote(a) for a in command["argv"])}')
    return '\n'.join(lines) + '\n'


def sandbox_build(build, work, scripts, name):
    """One sandboxed container per phase, as the broker runs a build job."""
    args = [
        'docker', 'run', '--rm', '--name', f'{PREFIX}-{name}',
        '--network', 'none', '--read-only', '--user', '65534:65534',
        '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
        '--pids-limit', PIDS_LIMIT,
        '--memory', f'{build["limits"]["memoryMb"]}m', '--memory-swap', f'{build["limits"]["memoryMb"]}m', '--cpus', str(build['limits']['cpus']),
        '-v', f'{work}:{build["workspace"]}', '-v', f'{scripts}:/cak-smoke:ro',
        '-w', build['workspace'],
    ]
    # The scratch folders as the broker mounts /tmp (buildOfflineBuildStepArgs): fresh per step, 256 MB.
    for directory in build['writableDirs']:
        args += ['--tmpfs', f'{directory}:rw,exec,nosuid,nodev,size=256m,mode=1777']
    for key, value in build['env'].items():
        args += ['--env', f'{key}={value}']
    args += [build['image'], 'sh', f'/cak-smoke/{name}.sh']
    started = time.time()
    result = subprocess.run(args, text=True, capture_output=True, timeout=build['limits']['timeoutSeconds'])
    elapsed = time.time() - started
    log = result.stdout + result.stderr
    with open(os.path.join(scripts, f'{name}.log'), 'w') as handle:
        handle.write(log)
    if result.returncode != 0:
        sys.stderr.write(log[-6000:])
        raise SystemExit(f'phase {name} failed with exit code {result.returncode}')
    return elapsed


def http_get(url):
    try:
        with urllib.request.urlopen(url, timeout=5) as response:
            return response.status, dict(response.headers), response.read().decode('utf-8', 'replace')
    except urllib.error.HTTPError as error:
        return error.code, dict(error.headers), error.read().decode('utf-8', 'replace')
    except (urllib.error.URLError, ConnectionError, TimeoutError, OSError):
        return None, {}, ''


def main():
    export_dir, stack_id = sys.argv[1], sys.argv[2]
    dbms = sys.argv[3] if len(sys.argv) > 3 else 'postgresql'
    if dbms != 'postgresql':
        raise SystemExit('the runtime check uses a PostgreSQL of test; other engines are compiled by the build image')
    stack = json.load(open(os.path.join(export_dir, stack_id, 'stack.json')))
    build, runtime = stack['build'], stack['runtime']
    scaffold = os.path.join(export_dir, stack_id, 'scaffold', dbms)
    base = tempfile.mkdtemp(prefix=f'{PREFIX}-{stack_id}-')
    work, scripts, bundle = os.path.join(base, 'work'), os.path.join(base, 'scripts'), os.path.join(base, 'bundle')
    network, db, app = f'{PREFIX}-net', f'{PREFIX}-db', f'{PREFIX}-app'
    summary = {'stack': stack_id, 'database': dbms, 'buildImage': build['image'], 'runtimeImage': runtime['image']}
    try:
        shutil.copytree(scaffold, work)
        os.makedirs(scripts)
        os.chmod(base, 0o755)
        for root, dirs, _files in os.walk(work):
            os.chmod(root, 0o777)
        summary['buildImageSize'] = mb(image_size(build['image']))
        summary['runtimeImageSize'] = mb(image_size(runtime['image']))
        summary['scaffoldFiles'] = sum(len(f) for _r, _d, f in os.walk(scaffold))

        # 1. Offline build in the sandbox, one container per declared phase.
        for phase in ('compile', 'test', 'package'):
            commands = build[phase]
            if not commands:
                continue
            with open(os.path.join(scripts, f'{phase}.sh'), 'w') as handle:
                handle.write(phase_script(build, commands))
            summary[f'{phase}Seconds'] = round(sandbox_build(build, work, scripts, phase), 1)
            print(f'{stack_id}: {phase} OK in {summary[f"{phase}Seconds"]} s (network none)', flush=True)
        reports = []
        for report in build['output']['reports']:
            matches = run(['sh', '-c', f'ls {os.path.join(work, report["path"])} 2>/dev/null || true'], capture=True).stdout.split()
            if not matches:
                raise SystemExit(f'missing test report {report["path"]}')
            for match in matches:
                text = open(match).read()
                tests = text.count('<testcase ')
                failures = text.count('<failure') + text.count('<error')
                reports.append(f'{os.path.relpath(match, work)}: {tests} tests, {failures} failures')
                if failures:
                    raise SystemExit(f'failures in {match}')
        summary['reports'] = reports
        for path in build['output']['bundle']:
            source, target = os.path.join(work, path), os.path.join(bundle, path)
            if not os.path.exists(source):
                raise SystemExit(f'missing bundle path {path}')
            os.makedirs(os.path.dirname(target), exist_ok=True)
            (shutil.copytree if os.path.isdir(source) else shutil.copy2)(source, target)
        for root, _dirs, files in os.walk(bundle):
            os.chmod(root, 0o755)
            for file in files:
                os.chmod(os.path.join(root, file), 0o644)
        summary['bundleSize'] = mb(du(bundle))

        # 2. Runtime against a PostgreSQL of test, under a public base path.
        password = secrets.token_hex(16)
        run(['docker', 'network', 'create', network], capture=True)
        run(['docker', 'run', '-d', '--name', db, '--network', network, '-e', 'POSTGRES_DB=app', '-e', 'POSTGRES_USER=app',
             '-e', f'POSTGRES_PASSWORD={password}', 'postgres:16'], capture=True)
        base_path = '/p/smoke/app'
        values = {'public-base-path': base_path, 'http-port': str(runtime['internalPort']), 'database-host': db, 'database-port': '5432',
                  'database-name': 'app', 'database-user': 'app', 'database-password': password, 'database-migrate': 'true'}
        args = ['docker', 'run', '-d', '--name', app, '--network', network, '--read-only', '--user', '65534:65534', '--cap-drop', 'ALL',
                '--security-opt', 'no-new-privileges', '--tmpfs', '/tmp:rw,nosuid,nodev,size=128m,mode=1777',
                '--memory', f'{runtime["limits"]["memoryMb"]}m', '--cpus', str(runtime['limits']['cpus']),
                '-p', f'127.0.0.1::{runtime["internalPort"]}', '-v', f'{bundle}:{runtime["bundleMount"]}:ro', '-w', runtime['workdir']]
        for variable in runtime['env']:
            args += ['--env', f'{variable["name"]}={values[variable["role"]]}']
        args += [runtime['image'], *runtime['command']]
        started = time.time()
        run(args, capture=True)
        port = run(['docker', 'port', app, str(runtime['internalPort'])], capture=True).stdout.strip().splitlines()[0].rsplit(':', 1)[1]
        probe = runtime['readiness']
        url = f'http://127.0.0.1:{port}{base_path if probe["underBasePath"] else ""}{probe["path"]}'
        status = None
        while time.time() - started < probe['timeoutSeconds']:
            status, _h, body = http_get(url)
            if status == probe['expectStatus']:
                break
            if run(['docker', 'inspect', '-f', '{{.State.Running}}', app], capture=True).stdout.strip() != 'true':
                break
            time.sleep(probe['intervalSeconds'])
        if status != probe['expectStatus']:
            sys.stderr.write(run(['docker', 'logs', app], check=False, capture=True).stdout[-6000:])
            sys.stderr.write(run(['docker', 'logs', app], check=False, capture=True).stderr[-6000:])
            raise SystemExit(f'readiness {url} answered {status}')
        summary['readySeconds'] = round(time.time() - started, 1)
        summary['readiness'] = f'GET {base_path}{probe["path"]} → {status} {body.strip()[:120]}'
        page_status, _h, page = http_get(f'http://127.0.0.1:{port}{base_path}/')
        deep_status, _h, deep = http_get(f'http://127.0.0.1:{port}{base_path}/some/screen')
        if page_status != 200 or f'<base href="{base_path}/"' not in page or deep_status != 200 or f'<base href="{base_path}/"' not in deep:
            raise SystemExit(f'front end not served under the base path: {page_status} {deep_status} {page[:300]}')
        summary['frontEnd'] = f'GET {base_path}/ and {base_path}/some/screen → 200 with <base href="{base_path}/">'
        api_status, headers, api = http_get(f'http://127.0.0.1:{port}{base_path}/api/nothing')
        content_type = next((v for k, v in headers.items() if k.lower() == 'content-type'), '')
        if api_status != 404 or 'problem+json' not in content_type or json.loads(api).get('code') != 'not-found':
            raise SystemExit(f'error contract: {api_status} {content_type} {api[:200]}')
        summary['errorContract'] = f'GET {base_path}/api/nothing → 404 {content_type} {api.strip()[:160]}'
        history = run(['docker', 'exec', db, 'psql', '-U', 'app', '-d', 'app', '-tAc', "SELECT count(*) FROM cak_schema_history"], capture=True).stdout.strip()
        summary['schemaHistory'] = f'cak_schema_history exists, {history} changes applied'
        print(json.dumps(summary, indent=2, ensure_ascii=False))
    finally:
        for container in (app, db):
            subprocess.run(['docker', 'rm', '-f', container], capture_output=True)
        for phase in ('compile', 'test', 'package'):
            subprocess.run(['docker', 'rm', '-f', f'{PREFIX}-{phase}'], capture_output=True)
        subprocess.run(['docker', 'network', 'rm', network], capture_output=True)
        # Files written by the unprivileged user of the sandbox are removed with that user.
        if os.path.isdir(base):
            subprocess.run(['docker', 'run', '--rm', '--user', '0', '--network', 'none', '-v', f'{base}:/smoke', '--entrypoint', 'sh',
                            build['image'], '-c', 'rm -rf /smoke/work /smoke/bundle'], capture_output=True)
            shutil.rmtree(base, ignore_errors=True)


if __name__ == '__main__':
    main()
