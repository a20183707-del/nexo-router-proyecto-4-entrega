import { benchmarkCsv, runBenchmark } from '../core/benchmark.mjs';

try {
  const args = process.argv.slice(2);
  let csv = false;
  let repetitions = 1;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--csv') csv = true;
    else if (args[i] === '--repetitions') repetitions = Number(args[++i]);
    else throw new Error('Uso: node scripts/benchmark.mjs [--csv] [--repetitions N]');
  }
  const report = runBenchmark({ repetitions });
  process.stdout.write(csv ? benchmarkCsv(report) : JSON.stringify(report, null, 2) + '\n');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
