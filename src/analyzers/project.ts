import { makeFinding } from '../finding.js';
import type { Analyzer } from '../types/index.js';

export const projectAnalyzer: Analyzer = {
  id: 'project',
  name: 'Project Analyzer',
  description: 'Summarizes discovered project structure; reports empty or unrecognizable projects.',
  run(ctx) {
    const findings = [];
    if (ctx.files.length === 0) {
      findings.push(
        makeFinding({
          ruleId: 'project/empty',
          analyzer: 'project',
          severity: 'high',
          title: 'No source files found',
          message:
            'No JavaScript/TypeScript/JSON source files were found under the project root (node_modules and build outputs are excluded).',
          suggestion: 'Point vibecheck at the directory containing your source code.',
          confidence: 'high',
        }),
      );
    }
    if (!ctx.project.packageJson && ctx.files.length > 0) {
      findings.push(
        makeFinding({
          ruleId: 'project/no-manifest',
          analyzer: 'project',
          severity: 'info',
          title: 'No package.json at root',
          message: 'No package.json was found; dependency-related checks have reduced coverage.',
          suggestion: 'If this is intentional (a bare source tree), you can ignore this finding.',
          confidence: 'medium',
        }),
      );
    }
    return { findings };
  },
};
