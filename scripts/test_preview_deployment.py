"""Exercise the actual deployment shell steps with local gh/git stubs."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import yaml

repo = Path(__file__).resolve().parents[1]
steps = yaml.safe_load((repo/'.github/workflows/deploy-prod.yml').read_text())['jobs']['deploy_github_pages']['steps']
gate = next(step['run'] for step in steps if step.get('id') == 'get-pr-number')
publish = next(step['run'] for step in steps if step.get('id') == 'article-previews')
configure = next(step['run'] for step in steps if step.get('id') == 'preview-site')
sha = 'a' * 40

fake_gh = '''#!/usr/bin/python3
import json, os, pathlib, subprocess, sys
root = pathlib.Path(os.environ['FIXTURE_ROOT'])
state = json.loads((root/'state.json').read_text())
endpoint = next(arg for arg in sys.argv if arg.startswith('repos/'))
if endpoint.endswith('/files'):
    (root/'files-read').touch()
    if os.environ['SCENARIO'] == 'advance-during-files':
        state['head']['sha'] = 'b' * 40
    elif os.environ['SCENARIO'] == 'close-during-files':
        state['state'] = 'closed'
    (root/'state.json').write_text(json.dumps(state))
    name = 'src/new.md' if state['head']['sha'] != 'a' * 40 else 'src/old.md'
    print(json.dumps([[{'filename': name}]]))
else:
    if endpoint.endswith('/git/ref/heads/main'):
        state = {'object': {'sha': state['head']['sha']}}
    elif endpoint.endswith('/pages'):
        base = 'https://previews.example/project/'
        if os.environ['SCENARIO'] == 'same-origin':
            base = 'https://cp-algorithms.com:443/previews/'
        if os.environ['SCENARIO'] == 'production-origin':
            base = 'https://cp-algorithms.com/previews/'
        branch = 'main' if os.environ['SCENARIO'] == 'wrong-pages-branch' else 'gh-pages'
        state = {'public':os.environ['SCENARIO'] != 'private-site','html_url':base,'source':{'branch':branch,'path':'/'}}
    query = sys.argv[sys.argv.index('--jq')+1] if '--jq' in sys.argv else '.'
    sys.exit(subprocess.run(['jq','-r',query],input=json.dumps(state),text=True).returncode)
'''
fake_git = '''#!/usr/bin/python3
import os, pathlib, sys
root = pathlib.Path(os.environ['FIXTURE_ROOT'])
if 'commit' in sys.argv:
    (root/'message').write_text(sys.argv[sys.argv.index('-m') + 1])
if 'push' in sys.argv:
    (root/'pushed').touch()
sys.exit(1 if 'diff' in sys.argv else 0)
'''
fake_python = '''#!/usr/bin/python3
import os, sys
if sys.argv[1:3] == ['-m', 'pip']:
    sys.exit(0)
os.execv(sys.executable, [sys.executable, *sys.argv[1:]])
'''

class PreviewDeploymentTest(unittest.TestCase):
    def test_closed_preview_cleanup(self):
        workflow = yaml.load((repo/'.github/workflows/delete-preview.yml').read_text(), Loader=yaml.BaseLoader)
        triggers = workflow['on']
        self.assertEqual(triggers['pull_request_target']['types'], ['closed'])
        self.assertEqual(triggers['push']['branches'], ['main'])
        job = workflow['jobs']['delete_pr_preview']
        self.assertEqual(workflow['permissions'], {'contents': 'read', 'pull-requests': 'read'})
        checkouts = [s['with'] for s in job['steps'] if s.get('uses', '').startswith('actions/checkout@')]
        self.assertEqual(checkouts[0], {'path': 'source', 'persist-credentials': 'false'})
        self.assertEqual(checkouts[1]['repository'], '${{ vars.PREVIEW_REPOSITORY }}')
        self.assertEqual(checkouts[1]['ref'], 'gh-pages')
        cleanup = next(s['run'] for s in job['steps'] if s.get('id') == 'cleanup')
        for state in ('closed', 'open', 'error', 'unknown', 'list-error', 'missing-main', 'invalid'):
            with self.subTest(state=state), tempfile.TemporaryDirectory() as temp:
                root = Path(temp)
                (root/'source').symlink_to(repo, target_is_directory=True)
                site = root/'published'
                entries = {'main': {}, '123': {}, '124': {}}
                if state == 'missing-main':
                    del entries['main']
                if state == 'invalid':
                    entries['123\n124'] = {}
                for number in entries:
                    (site/'preview'/number).mkdir(parents=True)
                index = site/'preview/index.json'
                index.write_text(json.dumps(entries))
                gh = root/'gh'
                gh.write_text("""#!/bin/bash
case "$*" in
    *'/pulls?'*) [[ "$STATE" != list-error ]] || exit 1; echo 123 ;;
    *'/pulls/124'*) [[ "$STATE" != error ]] || exit 1; echo "$STATE" ;;
    *) exit 1 ;;
esac
""")
                gh.chmod(0o755)
                env = dict(os.environ, PATH=str(root)+':'+os.environ['PATH'],
                           STATE='closed' if state in ('missing-main', 'invalid') else state,
                           RUNNER_TEMP=temp, GITHUB_REPOSITORY='test/site')
                result = subprocess.run(['bash', '-eo', 'pipefail', '-c', cleanup],
                                        cwd=site, env=env, capture_output=True, text=True)
                self.assertEqual(result.returncode == 0, state in ('closed', 'open'), result.stderr)
                if state == 'closed':
                    del entries['124']
                self.assertEqual(json.loads(index.read_text()), entries)
                self.assertEqual({p.name for p in (site/'preview').iterdir() if p.is_dir()}, set(entries))

    def test_publication_guards(self):
        for scenario in ('current', 'already-stale', 'advance-during-files', 'already-closed', 'close-during-files',
                         'missing-token', 'same-repo', 'same-origin', 'production-origin', 'wrong-pages-branch', 'missing-main',
                         'current-main', 'stale-main', 'private-site'):
            with self.subTest(scenario=scenario), tempfile.TemporaryDirectory(prefix='cp-deploy-check-') as temp:
                root = Path(temp)
                for folder in ('bin','public/123','published','temp'):
                    (root/folder).mkdir(parents=True)
                if scenario != 'missing-main':
                    (root/'published/preview').mkdir()
                    (root/'published/preview/index.json').write_text(json.dumps({'main':{'pages':{'old.html':'/project/main/old.html'},'assets':None}}))
                (root/'scripts').symlink_to(repo/'scripts',target_is_directory=True)
                (root/'public/123/old.html').write_text('<html><head></head><body><article>Old build</article></body></html>')
                is_main = scenario in ('current-main', 'stale-main')
                if is_main:
                    (root/'public/123').rename(root/'public/main')
                    (root/'public/main/search.json').write_text('{"docs":[]}')
                state = {'state':'closed' if scenario == 'already-closed' else 'open', 'head':{'sha':'b'*40 if scenario in ('already-stale','stale-main') else sha}}
                (root/'state.json').write_text(json.dumps(state))
                for name, code in (('gh',fake_gh),('git',fake_git),('python3',fake_python)):
                    path = root/'bin'/name
                    path.write_text(code.replace('#!/usr/bin/python3', '#!' + sys.executable))
                    path.chmod(0o755)
                env = dict(os.environ,PATH=str(root/'bin')+':'+os.environ['PATH'],FIXTURE_ROOT=str(root),SCENARIO=scenario,
                           BUILD_EVENT='push' if is_main else 'pull_request',BUILD_SHA=sha,PR_NUMBER='main' if is_main else '123',GITHUB_REPOSITORY='test/site',
                           GH_TOKEN='' if scenario == 'missing-token' else 'local-stub',
                           PREVIEW_REPOSITORY='TEST/SITE' if scenario == 'same-repo' else 'test/previews',
                           RUNNER_TEMP=str(root/'temp'),GITHUB_OUTPUT=str(root/'output'),GITHUB_STEP_SUMMARY=str(root/'summary'),
                           PYTHONDONTWRITEBYTECODE='1')
                subprocess.run(['bash','-eo','pipefail','-c',gate],cwd=root,env=env,check=True,capture_output=True,text=True)
                if 'deploy=true' in (root/'output').read_text():
                    result = subprocess.run(['bash','-eo','pipefail','-c',configure],cwd=root,env=env,capture_output=True,text=True)
                    if result.returncode == 0:
                        env['PREVIEW_SITE_URL'] = next(line[4:] for line in (root/'output').read_text().splitlines() if line.startswith('url='))
                        result = subprocess.run(['bash','-eo','pipefail','-c',publish],cwd=root,env=env,capture_output=True,text=True)
                    if result.returncode and scenario in ('current','advance-during-files','close-during-files','current-main'):
                        raise RuntimeError(result.stdout+result.stderr)
                    if scenario in ('missing-token','same-repo','same-origin','production-origin','wrong-pages-branch','missing-main','private-site'):
                        self.assertNotEqual(result.returncode, 0, 'Invalid configuration did not fail closed')
                pushed = (root/'pushed').exists()
                expected = scenario in ('current','current-main')
                self.assertEqual(pushed, expected)
                if pushed:
                    registry = json.loads((root/'published/preview/index.json').read_text())
                    version = 'main' if is_main else '123'
                    self.assertEqual(registry[version]['pages'], {'old.html':f'/project/{version}/old.html'})
                    landing = 'main' if is_main else 'preview/123'
                    target = 'main' if is_main else 'test/site#123'
                    self.assertEqual((root/'message').read_text(),
                                     f'Preview for {target} ({sha}) at https://previews.example/project/{landing}/')
                    self.assertIn(f'url=https://previews.example/project/{landing}/', (root/'output').read_text())


if __name__ == "__main__":
    unittest.main()
