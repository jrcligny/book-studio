/** @type {import('dependency-cruiser').IConfiguration} */
const FRAMEWORK = ['^node:', '^(fs|path|crypto|os|util|child_process|http|https|net|tls)$', '^pg$', '^astro$', '(^|/)node_modules/(pg|astro)(/|$)'];

module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'No cycles.',
      from: { path: '^src/' },
      to: { circular: true },
    },
    {
      name: 'anchoring-no-framework',
      severity: 'error',
      comment: 'src/shared/anchoring is a pure library: no pg, astro, or node:*.',
      from: { path: '^src/shared/anchoring/' },
      to: { path: FRAMEWORK },
    },
    {
      name: 'shared-no-modules',
      severity: 'error',
      comment: 'Shared kernels never import a module.',
      from: { path: '^src/shared/' },
      to: { path: '^src/modules/' },
    },
    {
      name: 'domain-pure',
      severity: 'error',
      comment: 'annotation domain/ stays pure: no I/O, no reading module, no outer layer.',
      from: { path: '^src/modules/annotation/domain/' },
      to: {
        path: [
          ...FRAMEWORK,
          '^src/modules/reading/',
          '^src/modules/annotation/(application|infrastructure|interface)/',
          '^src/(config|compose)/',
          '^src/compose\\.ts$',
        ],
      },
    },
    {
      name: 'application-no-framework',
      severity: 'error',
      comment: 'annotation application/ depends on domain/, ports, and pure shared code only.',
      from: { path: '^src/modules/annotation/application/' },
      to: {
        path: [
          ...FRAMEWORK,
          '^src/modules/reading/',
          '^src/modules/annotation/(infrastructure|interface)/',
          '^src/(config|compose)/',
          '^src/compose\\.ts$',
        ],
      },
    },
    {
      name: 'interface-no-infrastructure',
      severity: 'error',
      comment: 'interface/ must not import infrastructure/. src/compose.ts is the only bridge.',
      from: { path: '^src/modules/annotation/interface/' },
      to: { path: '^src/modules/annotation/infrastructure/' },
    },
    {
      name: 'infrastructure-only-from-composition',
      severity: 'error',
      comment: 'Outside infrastructure/, only the composition root may import it.',
      from: {
        path: '^src/',
        pathNot: '^src/(modules/annotation/infrastructure/|compose\\.ts$|compose/)',
      },
      to: { path: '^src/modules/annotation/infrastructure/' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^|/)(node_modules|dist|coverage)(/|$)' },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: {
      extensions: ['.ts', '.tsx', '.mjs', '.js', '.json', '.node'],
      conditionNames: ['import', 'node', 'default'],
    },
    skipAnalysisNotInRules: true,
  },
};
