import { createCheckResult, createFinding, createSkippedCheck } from '../core/finding.js';
import type { Scanner } from '../types/findings.js';
import type { ScanContext } from '../types/context.js';
import { parseTscOutput } from '../analyzers/typescript.js';

export interface BuildCommand {
  command: string;
  args: string[];
  display: string;
  script: string;
}

const PACKAGE_MANAGER_BINARY: Record<string, string> = {
  npm: 'npm',
  pnpm: 'pnpm',
  yarn: 'yarn',
  bun: 'bun',
};

/**
 * Decide which build command to run. Never guesses beyond a declared package
 * script: VibeCheck only executes commands the project itself defines.
 */
export function resolveBuildCommand(ctx: ScanContext): BuildCommand | null {
  if (ctx.config.build.command) {
    const [command, ...args] = ctx.config.build.command.split(/\s+/).filter(Boolean);
    if (!command) return null;
    return { command, args, display: ctx.config.build.command, script: 'custom' };
  }

  const scriptName = ['build', 'compile'].find((name) => {
    const script = ctx.manifest.scripts[name];
    return typeof script === 'string' && script.trim() !== '';
  });
  if (!scriptName) return null;

  const preferred = ctx.project.packageManagers[0]?.id ?? 'npm';
  const binary = PACKAGE_MANAGER_BINARY[preferred] ?? 'npm';
  const available = ctx.exec.has(binary) ? binary : 'npm';
  return {
    command: available,
    args: ['run', scriptName],
    display: `${available} run ${scriptName}`,
    script: scriptName,
  };
}

const ERROR_HINTS: Array<{ pattern: RegExp; explanation: string }> = [
  {
    pattern: /Module not found|Cannot find module|Could not resolve|ERR_MODULE_NOT_FOUND/i,
    explanation:
      'A module could not be resolved. Check the import path, run your package manager install, and confirm the file was committed to git.',
  },
  {
    pattern: /is not exported from|does not provide an export named/i,
    explanation:
      'A named export is missing. The installed version of the package may differ from the one the code was written against.',
  },
  {
    pattern: /Type error:|error TS\d+/i,
    explanation:
      'TypeScript reported type errors. Fix those first; the bundler output is usually a consequence.',
  },
  {
    pattern: /Unexpected token|SyntaxError|Expected corresponding JSX/i,
    explanation:
      'A syntax error stopped the build. Check the file and line printed above the message.',
  },
  {
    pattern: /EADDRINUSE|listen EADDRINUSE/i,
    explanation: 'Something is already listening on the configured port.',
  },
  {
    pattern: /Missing script|Missing script: "?build"?/i,
    explanation: 'The build script is not defined in package.json.',
  },
  {
    pattern: /ERR_PNPM|ENOENT: no such file or directory/i,
    explanation: 'A file or executable the build expects is missing. Dependencies may be stale.',
  },
  {
    pattern: /Environment variable not found|is not defined.*env|Missing environment variable/i,
    explanation:
      'The build expects an environment variable that is not set. Add it to your environment or .env file (never commit the value).',
  },
  {
    pattern: /out of memory|JavaScript heap out of memory/i,
    explanation:
      'The build ran out of memory. Increase the Node.js heap size (NODE_OPTIONS=--max-old-space-size).',
  },
];

function summariseFailure(output: string): { explanation: string; excerpt: string } {
  const lines = output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');

  const hint = ERROR_HINTS.find((candidate) => candidate.pattern.test(output));
  const errorLines = lines.filter((line) =>
    /error|failed|exception|cannot|not found|expected/i.test(line),
  );
  const excerpt = (errorLines.length > 0 ? errorLines : lines).slice(-8).join('\n').slice(0, 1200);

  return {
    explanation:
      hint?.explanation ??
      'The build command exited with a non-zero status. See the excerpt above.',
    excerpt,
  };
}

export const buildValidator: Scanner = {
  id: 'build',
  title: 'Build',
  category: 'build',
  async run(ctx) {
    const started = Date.now();
    const plan = resolveBuildCommand(ctx);

    if (!ctx.config.build.enabled) {
      const available = Object.keys(ctx.manifest.scripts).filter((name) =>
        /^(build|compile|bundle|package)$/.test(name),
      );
      return createSkippedCheck(
        'build',
        'Build',
        available.length > 0
          ? `Not executed. Available build scripts: ${available.join(', ')}.`
          : 'Not executed (no build script declared).',
        Date.now() - started,
        [
          plan
            ? `VibeCheck would run \`${plan.display}\` with --build.`
            : 'Add a `build` script to package.json to let VibeCheck validate builds.',
          'Build scripts execute project code, so they only run with explicit consent (--build).',
        ],
      );
    }

    if (!plan) {
      return createSkippedCheck(
        'build',
        'Build',
        'No build script found. Add one to package.json (e.g. `"build": "tsc"`).',
        Date.now() - started,
      );
    }

    if (!ctx.manifest.scripts.build && plan.script !== 'custom') {
      return createSkippedCheck('build', 'Build', 'No build script defined.', Date.now() - started);
    }

    ctx.progress(`Running build: ${plan.display}`);
    const result = await ctx.exec.run(plan.command, plan.args, {
      timeoutMs: ctx.config.build.timeoutMs,
      maxOutputChars: 400_000,
    });

    const notes = [
      `Executed: ${plan.display} (exit code ${result.exitCode ?? 'n/a'}, ${Math.round(result.durationMs)}ms).`,
      'Only the declared build script was executed; no install or publish commands were run.',
    ];

    if (result.aborted) {
      return createSkippedCheck(
        'build',
        'Build',
        'The build was cancelled.',
        Date.now() - started,
        notes,
      );
    }

    if (result.timedOut) {
      return createCheckResult(
        'build',
        'Build',
        [
          createFinding({
            rule: 'build/timeout',
            message: `\`${plan.display}\` did not finish within ${Math.round(ctx.config.build.timeoutMs / 1000)}s and was terminated.`,
            suggestion:
              'Increase the timeout with `--build-timeout <seconds>`, or investigate why the build hangs (a watch mode script is a common cause).',
          }),
        ],
        Date.now() - started,
        { notes },
      );
    }

    const output = `${result.stdout}\n${result.stderr}`;
    if (result.spawnError) {
      return createCheckResult(
        'build',
        'Build',
        [
          createFinding({
            rule: 'build/failed',
            message: `Build command could not start: ${result.spawnError}`,
            suggestion: 'Ensure the package manager is installed and the command exists on PATH.',
          }),
        ],
        Date.now() - started,
        { notes },
      );
    }

    if (result.exitCode === 0) {
      return createCheckResult('build', 'Build', [], Date.now() - started, {
        summary: 'Build succeeded',
        notes,
      });
    }

    const { explanation, excerpt } = summariseFailure(output);
    const tsErrors = parseTscOutput(output).slice(0, 5);
    const findings = [
      createFinding({
        rule: 'build/failed',
        message: `\`${plan.display}\` failed with exit code ${result.exitCode ?? 'unknown'}. ${explanation}`,
        suggestion:
          'Read the first error in the excerpt (later errors are often consequences), fix it, then re-run the build. A project that does not build cannot be deployed.',
        evidence: excerpt,
      }),
    ];

    for (const error of tsErrors) {
      findings.push(
        createFinding({
          rule: 'typescript/type-error',
          message: `${error.code}: ${error.message}`,
          file: error.file,
          line: error.line,
          column: error.column,
          suggestion: 'Fix the type error reported by the build.',
        }),
      );
    }

    notes.push(`Output excerpt captured (${excerpt.split('\n').length} lines).`);

    return createCheckResult('build', 'Build', findings, Date.now() - started, {
      summary: `Build failed (exit code ${result.exitCode ?? 'unknown'})`,
      notes,
    });
  },
};

export { summariseFailure };
