import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import { expect, it } from 'vitest';
import { parse } from 'yaml';

interface Step {
  id: string;
  shell: string;
  env: Record<string, string>;
  run: string;
}
interface Workflow {
  on: {
    workflow_call: {
      inputs: Record<string, { type: string; required: boolean; description: string }>;
      outputs: { can_proceed: { value: string } };
    };
  };
  permissions: Record<string, string>;
  jobs: {
    validate: { name: string; steps: Step[]; outputs: { can_proceed: string } };
  };
}

const suites = [
  {
    name: 'pr',
    event: 'pull_request',
    permissions: { contents: 'read', 'pull-requests': 'read' },
    inputs: ['locale'],
    actions: {
      branch: 'branch-name',
      source: 'pull-request-source',
      title: 'pull-request-title',
      commits: 'commit-message',
      files: 'files',
    },
  },
  {
    name: 'tag',
    event: 'push',
    permissions: { contents: 'read' },
    inputs: ['locale', 'target_branch', 'target_sha'],
    actions: { tag: 'tag', version: 'version' },
  },
  {
    name: 'release',
    event: 'release',
    permissions: { contents: 'read', checks: 'read' },
    inputs: ['locale', 'target_branch', 'target_sha', 'required_checks'],
    actions: { release: 'release' },
  },
] as const;

function expression(key: string) {
  return '$' + '{{ ' + key + ' }}';
}

// Execute the actual guard and gate with no real credentials, filesystem or event.
function simulate(step: Step, environment: Record<string, string>) {
  expect(step.shell).toBe('node {0}');
  const exit = new Error('exit');
  let status = 0;
  let output = '';
  const sandbox = {
    process: {
      env: { ...environment, GITHUB_OUTPUT: 'output' },
      exit(code: number) {
        status = code;
        throw exit;
      },
    },
    console: { error() {} },
    require(name: string) {
      expect(name).toBe('node:fs');
      return {
        appendFileSync(path: string, data: string) {
          expect(path).toBe('output');
          output += data;
        },
      };
    },
  };
  try {
    new Script(step.run).runInNewContext(sandbox, { timeout: 1000 });
  } catch (error) {
    if (error !== exit) throw error;
  }
  return { status, output };
}

const blocked = { status: 1, output: '' };
const pin = '76d97242a0dae7d4ef687386f321d4e8150bcb2a';
for (const suite of suites) {
  const path = '.github/workflows/janus-' + suite.name + '.yml';
  const workflow = parse(readFileSync(path, 'utf8')) as Workflow;
  const call = workflow.on.workflow_call;
  const job = workflow.jobs.validate;
  const guard = job.steps.at(0)!;
  const gate = job.steps.at(-1)!;
  const resultKeys = Object.keys(suite.actions).map((key) => key.toUpperCase() + '_RESULT');

  it(suite.name + ' has one read-only job, no custom secrets and no other triggers', () => {
    expect(Object.keys(workflow.on)).toEqual(['workflow_call']);
    expect(Object.keys(call).sort()).toEqual(['inputs', 'outputs']);
    expect(Object.keys(call.inputs)).toEqual(suite.inputs);
    for (const [key, value] of Object.entries(call.inputs)) {
      expect(value.description.trim()).not.toBe('');
      expect(value).toEqual({
        description: value.description,
        type: 'string',
        required: key !== 'locale',
      });
    }
    expect(workflow.permissions).toEqual(suite.permissions);
    expect(Object.keys(workflow.jobs)).toEqual(['validate']);
    expect(Object.keys(job).sort()).toEqual([
      'name',
      'outputs',
      'runs-on',
      'steps',
      'timeout-minutes',
    ]);
    expect(job.name).toBe('janus-' + suite.name);
    expect(job.outputs.can_proceed).toBe(expression("steps.gate.outputs.can_proceed || 'false'"));
    expect(call.outputs.can_proceed.value).toBe(
      expression("jobs.validate.outputs.can_proceed || 'false'"),
    );
  });

  it(suite.name + ' accepts only the intended caller event', () => {
    expect(Object.keys(guard).sort()).toEqual(['name', 'run', 'shell']);
    for (const event of [
      'pull_request',
      'pull_request_target',
      'workflow_dispatch',
      'push',
      'release',
    ]) {
      const result = simulate(guard, { GITHUB_EVENT_NAME: event, GITHUB_REF_TYPE: 'tag' });
      expect(result).toEqual(event === suite.event ? { status: 0, output: '' } : blocked);
    }
    expect(simulate(guard, { GITHUB_EVENT_NAME: 'push', GITHUB_REF_TYPE: 'branch' })).toEqual(
      blocked,
    );
  });

  it(suite.name + ' runs the pinned standalone Actions in order without candidate code', () => {
    const inputs = Object.fromEntries(
      suite.inputs.map((key) => [key, expression('inputs.' + key)]),
    );
    expect(job.steps.slice(1, -1)).toEqual(
      Object.entries(suite.actions).map(([id, name]) => ({
        id,
        uses: 'ArgoOak/Janus/actions/' + name + '@' + pin,
        with: inputs,
      })),
    );
    for (const name of Object.values(suite.actions)) {
      const meta = parse(readFileSync('actions/' + name + '/action.yml', 'utf8')) as {
        inputs: Record<string, { required: boolean }>;
      };
      const optional = name === 'branch-name' ? ['target_branch', 'target_sha'] : [];
      expect(Object.keys(meta.inputs)).toEqual(['token', ...suite.inputs, ...optional]);
      for (const [key, input] of Object.entries(meta.inputs)) {
        if (input.required) expect(inputs).toHaveProperty(key);
      }
    }
  });

  it(suite.name + ' requires a positive output and a successful outcome from every step', () => {
    expect(gate.id).toBe('gate');
    expect(Object.keys(gate).sort()).toEqual(['env', 'id', 'name', 'run', 'shell']);
    expect(gate.env).toEqual(
      Object.fromEntries(
        Object.keys(suite.actions).map((id) => [
          id.toUpperCase() + '_RESULT',
          expression('steps.' + id + '.outcome') +
            ':' +
            expression('steps.' + id + '.outputs.can_proceed'),
        ]),
      ),
    );
    const passed = Object.fromEntries(resultKeys.map((key) => [key, 'success:true']));
    expect(simulate(gate, passed)).toEqual({ status: 0, output: 'can_proceed=true\n' });
    for (const key of resultKeys) {
      for (const result of [
        'skipped:',
        'cancelled:true',
        'failure:true',
        'success:false',
        'success:',
        '',
      ]) {
        expect(simulate(gate, { ...passed, [key]: result })).toEqual(blocked);
      }
    }
  });
}
