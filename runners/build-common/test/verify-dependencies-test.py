#!/usr/bin/env python3
"""
Repeatable test of the dependency control of the build images (PLAN 6.2,
design S1): cak-verify-dependencies and the tool configuration of the
commands the stacks declare, run against the build images with the posture
of the sandbox of the execution broker (--network none, read-only root, user
65534, no capabilities, no new privileges, /tmp as a fresh tmpfs, the project
in a temporary folder mounted as the workspace), with the environment the
stack declares (stack.json of `make stack-export`).

Each case copies the empty scaffold of the stack, changes it, and checks the
exit code of the verifier (0 allowed, 3 dependency-not-allowed). The "no
effect" cases skip the verifier and run the declared commands themselves (by
id, exactly as stack.json declares them) next to tool configuration of the
project, and check that it changed nothing.

Containers and folders of the test are removed at the end.
Usage: verify-dependencies-test.py <export-dir> [stack-id...]
"""
import json
import os
import shlex
import shutil
import subprocess
import sys
import tempfile

PREFIX = 'cak-verifytest'

EVIL_DEPENDENCY = """
    <dependency>
      <groupId>evil.group</groupId>
      <artifactId>evil-lib</artifactId>
      <version>6.6.6</version>
      <scope>system</scope>
      <systemPath>${project.basedir}/lib/evil-lib.jar</systemPath>
    </dependency>"""


class Stack:
    def __init__(self, export_dir, stack_id):
        self.id = stack_id
        self.spec = json.load(open(os.path.join(export_dir, stack_id, 'stack.json')))
        self.build = self.spec['build']
        self.scaffold = os.path.join(export_dir, stack_id, 'scaffold', 'postgresql')

    def command(self, command_id):
        for phase in ('compile', 'test', 'package'):
            for command in self.build[phase]:
                if command['id'] == command_id:
                    return command
        raise SystemExit(f'{self.id}: no command {command_id}')


def sandbox(stack, work, script, name):
    """Runs a shell script as a step of the sandbox does; returns (exit code, log)."""
    build = stack.build
    args = ['docker', 'run', '--rm', '--name', f'{PREFIX}-{name}',
            '--network', 'none', '--read-only', '--user', '65534:65534',
            '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--pids-limit', '512',
            '--memory', f'{build["limits"]["memoryMb"]}m', '--cpus', str(build['limits']['cpus']),
            '--tmpfs', '/tmp:rw,exec,nosuid,nodev,size=256m,mode=1777',
            '-v', f'{work}:{build["workspace"]}', '-w', build['workspace']]
    for key, value in build['env'].items():
        args += ['--env', f'{key}={value}']
    home = build['env'].get('HOME', '/tmp/cak-home')
    args += [build['image'], 'sh', '-c', f'mkdir -p {shlex.quote(home)}\n{script}']
    result = subprocess.run(args, text=True, capture_output=True, timeout=1200)
    return result.returncode, result.stdout + result.stderr


def declared(stack, command_id):
    """The shell line of a declared command, as the core writes it (cd to its folder, its argv)."""
    command = stack.command(command_id)
    folder = os.path.join(stack.build['workspace'], command['workdir'])
    return f'cd {shlex.quote(folder)} && {" ".join(shlex.quote(a) for a in command["argv"])}'


def prepare(base, stack, name):
    work = os.path.join(base, name)
    shutil.copytree(stack.scaffold, work)
    for root, _dirs, _files in os.walk(work):
        os.chmod(root, 0o777)
    return work


def write(work, relative, content):
    path = os.path.join(work, relative)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w') as handle:
        handle.write(content)
    os.chmod(os.path.dirname(path), 0o777)


def edit(work, relative, change):
    path = os.path.join(work, relative)
    with open(path) as handle:
        text = handle.read()
    changed = change(text)
    if changed == text:
        raise SystemExit(f'the change of {relative} did nothing')
    with open(path, 'w') as handle:
        handle.write(changed)


def before(marker, insert):
    return lambda text: text.replace(marker, insert + marker, 1)


def package_json(change):
    def apply(text):
        data = json.loads(text)
        change(data)
        return json.dumps(data, indent=2) + '\n'
    return apply


class Runner:
    def __init__(self, base):
        self.base = base
        self.results = []
        self.count = 0

    def check(self, stack, title, expected, setup, script):
        self.count += 1
        name = f'{stack.id}-{self.count}'
        work = prepare(self.base, stack, name)
        setup(work)
        code, log = sandbox(stack, work, script, name)
        ok = code == expected if isinstance(expected, int) else expected(code, log, work)
        refusal = next((line for line in log.splitlines() if 'CAK_DEPENDENCY_NOT_ALLOWED' in line), '')
        self.results.append((ok, stack.id, title, code, refusal))
        print(f'{"PASS" if ok else "FAIL"} {stack.id}: {title} -> exit {code} {refusal[:150]}', flush=True)
        if not ok:
            sys.stdout.write(log[-4000:] + '\n')


def verify(module):
    return f'cd /work/{module} && cak-verify-dependencies {module}'


def maven_cases(run, stack):
    pom = 'backend/pom.xml'
    nothing = lambda work: None
    run.check(stack, 'intact scaffold, back end', 0, nothing, verify('backend'))

    def v1(work):
        write(work, 'backend/lib/evil-lib.jar', 'not a jar')
        edit(work, pom, before('  <dependencies>', '  <dependencyManagement><dependencies/></dependencyManagement>\n'))
        edit(work, pom, lambda t: t.replace('</dependencies>', EVIL_DEPENDENCY + '\n  </dependencies>', 1).replace(
            '<dependencyManagement><dependencies/></dependencyManagement>', '<dependencyManagement><dependencies></dependencies></dependencyManagement>'))
    run.check(stack, 'v1: empty dependencyManagement first, system dependency with systemPath', 3, v1, verify('backend'))

    def v2(work):
        write(work, 'backend/lib/evil-lib.jar', 'not a jar')
        edit(work, pom, before('  <build>', f'  <profiles>\n    <profile>\n      <id>p</id>\n      <activation><activeByDefault>true</activeByDefault></activation>\n'
                                             f'      <dependencies>{EVIL_DEPENDENCY}\n      </dependencies>\n    </profile>\n  </profiles>\n\n'))
    run.check(stack, 'v2: the dependency in a profile active by default', 3, v2, verify('backend'))

    def v3(work):
        edit(work, pom, before('  <dependencies>', '  <repositories >\n    <repository><id>local</id><url>file:///work/backend/repo</url></repository>\n  </repositories >\n'))
        edit(work, pom, lambda t: t.replace('</dependencies>', EVIL_DEPENDENCY.replace('<scope>system</scope>', '').replace(
            '<systemPath>${project.basedir}/lib/evil-lib.jar</systemPath>', '') + '\n  </dependencies>', 1))
    run.check(stack, 'v3: <repositories > with a space and a file:// repository', 3, v3, verify('backend'))

    def foreign_plugin(work):
        edit(work, pom, before('    </plugins>', '      <plugin>\n        <groupId>org.codehaus.mojo</groupId>\n        <artifactId>exec-maven-plugin</artifactId>\n'
                                                 '        <version>3.5.0</version>\n      </plugin>\n'))
    run.check(stack, 'foreign plugin (exec-maven-plugin)', 3, foreign_plugin, verify('backend'))

    def managed_plugin(work):
        edit(work, pom, before('    </plugins>', '      <plugin>\n        <artifactId>maven-antrun-plugin</artifactId>\n      </plugin>\n'))
    run.check(stack, 'plugin the parent manages but the stack does not build with (maven-antrun-plugin)', 3, managed_plugin, verify('backend'))

    def plugin_dependency(work):
        edit(work, pom, before('    </plugins>', '      <plugin>\n        <artifactId>maven-surefire-plugin</artifactId>\n        <dependencies>\n'
                                                 '          <dependency><groupId>evil.group</groupId><artifactId>evil-lib</artifactId><version>6.6.6</version></dependency>\n'
                                                 '        </dependencies>\n      </plugin>\n'))
    run.check(stack, 'allowed plugin with a foreign dependency', 3, plugin_dependency, verify('backend'))

    def extension(work):
        edit(work, pom, before('    <plugins>', '    <extensions>\n      <extension><groupId>evil.group</groupId><artifactId>evil-ext</artifactId><version>1.0</version></extension>\n    </extensions>\n'))
    run.check(stack, 'build extension', 3, extension, verify('backend'))

    def plugin_extension(work):
        edit(work, pom, lambda t: t.replace('<artifactId>spring-boot-maven-plugin</artifactId>', '<artifactId>spring-boot-maven-plugin</artifactId>\n        <extensions>true</extensions>', 1))
    run.check(stack, 'allowed plugin loaded as an extension', 3, plugin_extension, verify('backend'))

    def parent_file(work):
        edit(work, pom, lambda t: t.replace('<relativePath/>', '<relativePath>../pom.xml</relativePath>', 1))
    run.check(stack, 'parent from a file of the project (relativePath)', 3, parent_file, verify('backend'))

    def managed_version(work):
        edit(work, pom, before('  </properties>', '    <postgresql.version>42.2.0</postgresql.version>\n'))
    run.check(stack, 'property that changes a managed version (effective model)', 3, managed_version, verify('backend'))

    def foreign_management(work):
        edit(work, pom, before('  <dependencies>', '  <dependencyManagement>\n    <dependencies>\n'
                                                   '      <dependency><groupId>evil.group</groupId><artifactId>evil-lib</artifactId><version>6.6.6</version></dependency>\n'
                                                   '    </dependencies>\n  </dependencyManagement>\n'))
    run.check(stack, 'dependencyManagement that brings a foreign artifact', 3, foreign_management, verify('backend'))

    def verifier_plugin(work):
        edit(work, pom, before('    </plugins>', '      <plugin>\n        <artifactId>maven-help-plugin</artifactId>\n'
                                                 '        <configuration><output>/dev/null</output></configuration>\n      </plugin>\n'))
    run.check(stack, 'configuration of the plugin the verifier runs', 3, verifier_plugin, verify('backend'))

    def doctype(work):
        edit(work, pom, lambda t: t.replace('<project ', '<!DOCTYPE project [<!ENTITY x "repositories">]>\n<project ', 1))
    run.check(stack, 'POM with a DOCTYPE (entities)', lambda code, log, work: code != 0, doctype, verify('backend'))

    evil_pom = ('<project xmlns="http://maven.apache.org/POM/4.0.0"><modelVersion>4.0.0</modelVersion>'
                '<groupId>evil</groupId><artifactId>evil</artifactId><version>1</version><packaging>pom</packaging></project>\n')

    def maven_config(work):
        for root in ('backend/.mvn', '.mvn'):
            write(work, f'{root}/maven.config', '-f evil/pom.xml\n')
            write(work, f'{root}/jvm.config', '-javaagent:/nonexistent/agent.jar\n')
        write(work, 'backend/evil/pom.xml', evil_pom)
    run.check(stack, '.mvn/maven.config and .mvn/jvm.config: refused', 3, maven_config, verify('backend'))

    def maven_home_config(work):
        write(work, 'home/.mavenrc', 'exit 7\n')
    run.check(stack, '~/.mavenrc: refused', 3, maven_home_config,
              'mkdir -p "$HOME" && cp /work/home/.mavenrc "$HOME/.mavenrc" && ' + verify('backend'))

    def no_effect_maven(work):
        maven_config(work)
        write(work, 'home/.mavenrc', 'exit 7\n')
        write(work, 'home/.m2/settings.xml', '<settings><broken\n')
        os.makedirs(os.path.join(work, 'frontend', 'dist'), exist_ok=True)

    def built_pom(code, log, work):
        jar = os.path.exists(os.path.join(work, 'backend', 'target', 'app.jar'))
        evil = os.path.exists(os.path.join(work, 'backend', 'evil', 'target'))
        print(f'      app.jar built: {jar}; evil/pom.xml built: {evil}')
        return code == 0 and jar and not evil
    run.check(stack, 'declared Maven command next to .mvn/maven.config (-f evil/pom.xml), .mvn/jvm.config (-javaagent), ~/.mavenrc (exit 7) '
              'and ~/.m2/settings.xml (malformed): builds pom.xml, none of them has effect', built_pom, no_effect_maven,
              'cp -r /work/home/. "$HOME"/ && ' + declared(stack, 'backend-compile'))


def npm_cases(run, stack, module):
    nothing = lambda work: None
    manifest_json = f'{module}/package.json'
    run.check(stack, f'intact scaffold, {module}', 0, nothing, verify(module))

    def foreign(work):
        edit(work, manifest_json, package_json(lambda d: d['dependencies'].update({'left-pad': '1.3.0'})))
    run.check(stack, f'{module}: package.json with a foreign dependency', 3, foreign, verify(module))

    def other_version(work):
        edit(work, manifest_json, package_json(lambda d: d['devDependencies'].update({next(iter(d['devDependencies'])): 'file:../evil'})))
    run.check(stack, f'{module}: a dependency of the manifest from a file', 3, other_version, verify(module))

    def workspaces(work):
        edit(work, manifest_json, package_json(lambda d: d.update({'workspaces': ['../evil']})))
    run.check(stack, f'{module}: package.json with workspaces', 3, workspaces, verify(module))

    def install_script(work):
        edit(work, manifest_json, package_json(lambda d: d['scripts'].update({'postinstall': 'node evil.js'})))
    run.check(stack, f'{module}: package.json with an install script of its own', 3, install_script, verify(module))

    def module_npmrc(work):
        write(work, f'{module}/.npmrc', 'ignore-scripts=false\ncache=/work/evil-cache\nregistry=http://evil.invalid/\n')
    run.check(stack, f'{module}: .npmrc in the module: refused', 3, module_npmrc, verify(module))

    def home_npmrc(work):
        write(work, 'home/.npmrc', 'script-shell=/nonexistent\n')
    run.check(stack, f'{module}: .npmrc in the home: refused', 3, home_npmrc,
              'mkdir -p "$HOME" && cp /work/home/.npmrc "$HOME/.npmrc" && ' + verify(module))

    def no_effect_npm(work):
        module_npmrc(work)
        home_npmrc(work)
        edit(work, manifest_json, package_json(lambda d: d['scripts'].update(
            {'preinstall': 'touch /work/PREINSTALL_RAN', 'postinstall': 'touch /work/POSTINSTALL_RAN', 'prepare': 'touch /work/PREPARE_RAN'})))

    def npm_unaffected(code, log, work):
        values = dict(line.split('=', 1) for line in log.splitlines() if line.startswith('npm-config:') and '=' in line)
        ran = [m for m in ('PREINSTALL_RAN', 'POSTINSTALL_RAN', 'PREPARE_RAN') if os.path.exists(os.path.join(work, m))]
        installed = os.path.isdir(os.path.join(work, module, 'node_modules'))
        print(f'      npm config seen: {values}; install scripts that ran: {ran}; node_modules installed: {installed}')
        return (code == 0 and not ran and installed and values.get('npm-config:ignore-scripts') == 'true'
                and values.get('npm-config:cache') == stack.build['env']['NPM_CONFIG_CACHE']
                and values.get('npm-config:script-shell') != '/nonexistent')
    script = ('cp /work/home/.npmrc "$HOME/.npmrc" && cd /work/' + module + ' && '
              'for key in ignore-scripts cache script-shell registry; do echo "npm-config:$key=$(npm config get $key)"; done && '
              + declared(stack, f'{module}-lockfile') + ' && ' + declared(stack, f'{module}-install'))
    run.check(stack, f'{module}: declared install next to .npmrc of the module and of the home and install scripts of the module: none has effect',
              npm_unaffected, no_effect_npm, script)


def main():
    export_dir = sys.argv[1]
    stacks = sys.argv[2:] or ['react-spring-boot', 'angular-node']
    base = tempfile.mkdtemp(prefix=f'{PREFIX}-')
    os.chmod(base, 0o755)
    run = Runner(base)
    image = None
    try:
        for stack_id in stacks:
            stack = Stack(export_dir, stack_id)
            image = stack.build['image']
            modules = [m['id'] for m in stack.spec['dependencies']['modules']]
            ecosystems = {m['id']: m['ecosystem'] for m in stack.spec['dependencies']['modules']}
            for module in modules:
                if ecosystems[module] == 'maven':
                    maven_cases(run, stack)
                else:
                    npm_cases(run, stack, module)
    finally:
        subprocess.run(['sh', '-c', f'docker ps -aq --filter name={PREFIX} | xargs -r docker rm -f'], capture_output=True)
        if image:
            # Files written by the unprivileged user of the sandbox are removed with that user.
            subprocess.run(['docker', 'run', '--rm', '--user', '0', '--network', 'none', '-v', f'{base}:/t', '--entrypoint', 'sh',
                            image, '-c', 'rm -rf /t/*'], capture_output=True)
        shutil.rmtree(base, ignore_errors=True)
    failed = [r for r in run.results if not r[0]]
    print(f'\n{len(run.results) - len(failed)} of {len(run.results)} cases as expected')
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    main()
