import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs, promisify } from 'node:util';
import { POLICY_CASES } from '../../scripts/fixtures/policy-v4-cases.mjs';
import { rougeLF1 } from '../../core/benchmark.mjs';
import { efficiency } from '../../scripts/experiment-premium-v4.mjs';

const { values } = parseArgs({ options:{
  live:{type:'boolean'}, 'classify-only':{type:'boolean'}, region:{type:'string',default:'us-east-2'},
  function:{type:'string',default:'nexo-router-lab'}, alias:{type:'string'}, output:{type:'string'},
} });
const invocation = promisify(execFile);
const loadSize = 12;
const plannedInvocations = POLICY_CASES.length * 2 + loadSize;
const report = {
  region:values.region, function:values.function, alias:values.alias ?? null,
  maxPerGenerationUsd:0.0025, plannedInvocations, maximumInferenceUsd:plannedInvocations * 0.0025,
};
if (!values.live && !values['classify-only']) {
  console.log(JSON.stringify(report, null, 2));
  process.exit(0);
}
if (values.live && values['classify-only']) throw Error('Choose exactly one evaluation mode.');
if (values.live && !values.output) throw Error('Set --output to save the evaluation results.');

const temporary = await mkdtemp(join(tmpdir(), 'nexo-eval-'));
let serial = 0;
async function request(item, strategy = 'adaptive') {
  const filename = join(temporary, 'call-' + (++serial) + '.json');
  const payload = {
    evaluation:'nexo-project4', mode:values.live ? 'live' : 'classify',
    prompt:item.prompt, strategy, expectedTier:item.expectedTier,
  };
  const before = performance.now();
  try {
    const { stdout } = await invocation('aws', [
      'lambda', 'invoke', '--region', values.region, '--function-name', values.function,
      ...(values.alias ? ['--qualifier', values.alias] : []),
      '--no-cli-pager', '--cli-binary-format', 'raw-in-base64-out',
      '--cli-read-timeout', '35', '--payload', JSON.stringify(payload), filename,
    ], { env:{ ...process.env, AWS_MAX_ATTEMPTS:'1' }, timeout:45000 });
    const serviceStatus = JSON.parse(stdout);
    if (serviceStatus.FunctionError) throw Error(serviceStatus.FunctionError);
    const response = JSON.parse(await readFile(filename, 'utf8'));
    const body = JSON.parse(response.body);
    return { id:item.id, strategy, expectedTier:item.expectedTier, queryType:item.type,
      statusCode:response.statusCode, wallMs:performance.now() - before,
      execution:response.execution, body,
      ...(body.answer ? {
        rougeLF1:rougeLF1(body.answer, item.reference),
        controls:item.controls.map(control => ({
          name:control.name, passed:new RegExp(control.pattern, 'iu').test(body.answer),
        })),
      } : {}),
    };
  } catch (error) {
    return { id:item.id, strategy, expectedTier:item.expectedTier, queryType:item.type,
      error:error.killed ? 'CLI_TIMEOUT' : 'AWS_INVOKE_FAILED', wallMs:performance.now() - before };
  }
}

const avg = values => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
function metrics(rows) {
  const successful = rows.filter(row => row.statusCode === 200);
  const costUsd = successful.reduce((sum, row) => sum + (row.body.costUsd ?? 0), 0);
  const correct = successful.filter(row => row.body.tier === row.expectedTier).length;
  const controls = successful.flatMap(row => row.controls ?? []);
  return { completed:successful.length, attempted:rows.length, correct,
    accuracy:correct / rows.length, costUsd,
    usdPer1k:successful.length ? 1000 * costUsd / successful.length : null,
    meanLatencyMs:avg(successful.map(row => row.body.latencyMs)),
    meanLatencyByTypeMs:Object.fromEntries(['simple','generation','reasoning'].map(type => [
      type, avg(successful.filter(row => row.queryType === type).map(row => row.body.latencyMs)),
    ])),
    meanRougeL:avg(successful.map(row => row.rougeLF1).filter(Number.isFinite)),
    controlsPassed:controls.filter(item => item.passed).length, controlCount:controls.length,
    partial:successful.filter(row => row.body.partial).length,
  };
}

try {
  if (values['classify-only']) {
    const rows = [];
    for (const item of POLICY_CASES.slice(0, 3)) rows.push(await request(item));
    console.log(JSON.stringify(rows, null, 2));
    if (rows.some(row => row.statusCode !== 200 || row.body.providerCalls !== 0 || row.body.answer !== null)) {
      process.exitCode = 1;
    }
  } else {
    const paired = [];
    for (const [index, item] of POLICY_CASES.entries()) {
      const order = index % 2 ? ['premium', 'adaptive'] : ['adaptive', 'premium'];
      for (const strategy of order) paired.push(await request(item, strategy));
    }
    const started = performance.now();
    const load = [];
    for (let index = 0; index < loadSize; index += 3) {
      load.push(...await Promise.all(POLICY_CASES.slice(index, index + 3).map(item => request(item))));
    }
    const seconds = (performance.now() - started) / 1000;
    const completePairIds = POLICY_CASES.map(item => item.id).filter(id =>
      paired.filter(row => row.id === id && row.statusCode === 200).length === 2);
    const complete = paired.filter(row => completePairIds.includes(row.id));
    const adaptive = metrics(paired.filter(row => row.strategy === 'adaptive'));
    const premium = metrics(paired.filter(row => row.strategy === 'premium'));
    const pairedAdaptive = complete.filter(row => row.strategy === 'adaptive');
    const pairedPremium = complete.filter(row => row.strategy === 'premium');
    const totalAdaptive = pairedAdaptive.reduce((sum, row) => sum + row.body.costUsd, 0);
    const totalPremium = pairedPremium.reduce((sum, row) => sum + row.body.costUsd, 0);
    const loadMetrics = metrics(load);
    const savingPercent = completePairIds.length === POLICY_CASES.length && totalPremium > 0
      ? 100 * (1 - totalAdaptive / totalPremium) : null;
    const evidence = { ...report, timestamp:new Date().toISOString(), paired, completePairIds, adaptive, premium,
      savingPercent, routingEfficiencyScore:efficiency(adaptive.accuracy * 100, savingPercent),
      load:{ concurrency:3, seconds, throughput:loadMetrics.completed / seconds,
        executionStreams:[...new Set(load.map(row => row.execution?.stream).filter(Boolean))],
        metrics:loadMetrics, rows:load } };
    await writeFile(values.output, JSON.stringify(evidence, null, 2) + '\n', { flag:'wx' });
    console.log(JSON.stringify({ output:values.output, completePairs:completePairIds.length,
      adaptive, premium, savingPercent, routingEfficiencyScore:evidence.routingEfficiencyScore,
      load:{ concurrency:3, throughput:evidence.load.throughput, streams:evidence.load.executionStreams.length } }, null, 2));
    if (completePairIds.length !== POLICY_CASES.length || loadMetrics.completed !== loadSize) process.exitCode = 1;
  }
} finally {
  await rm(temporary, { recursive:true, force:true });
}
