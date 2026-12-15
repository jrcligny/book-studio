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
    {
      name: 'modules-public-api',
      severity: 'error',
      comment: 'Outside the reading module, import it only through index.ts, server.ts, or browser.ts.',
      from: { path: '^src/', pathNot: '^src/modules/reading/' },
      to: { path: '^src/modules/reading/(domain|infrastructure)/' },
    },
    {
      name: 'shared-public-api',
      severity: 'error',
      comment: 'Outside a shared kernel, import it only through its index.ts.',
      from: { path: '^src/', pathNot: '^src/shared/(anchoring|git)/' },
      to: { path: '^src/shared/(anchoring|git)/', pathNot: '^src/shared/(anchoring|git)/index\\.ts$' },
    },
    {
      name: 'reading-domain-pure',
      severity: 'error',
      comment: 'reading domain/ has no file access and no outer layer.',
      from: { path: '^src/modules/reading/domain/' },
      to: {
        path: [
          ...FRAMEWORK,
          '^yaml$',
          '^src/modules/reading/(infrastructure/|server\\.ts$)',
          '^src/modules/annotation/',
          '^src/shared/git/',
          '^src/(config|compose)/',
          '^src/compose\\.ts$',
        ],
      },
    },
    {
      name: 'reading-entries-pure',
      severity: 'error',
      comment: 'reading index.ts and browser.ts never reach the file loaders; server.ts is the only entry that does.',
      from: { path: '^src/modules/reading/(index|browser)\\.ts$' },
      to: { path: '^src/modules/reading/(infrastructure/|server\\.ts$)' },
    },
    {
      name: 'annotation-interface-no-files',
      severity: 'error',
      comment: 'The annotation interface never reads files: no fs, no reading loaders. Books come through the BookCatalog port.',
      from: { path: '^src/modules/annotation/interface/' },
      to: { path: ['^(node:)?fs(/promises)?$', '^src/modules/reading/(server\\.ts$|infrastructure/)'] },
    },
    {
      name: 'browser-scripts-browser-entry',
      severity: 'error',
      comment: 'Page scripts import only other page scripts and #modules/reading/browser.',
      from: { path: '^src/modules/annotation/interface/scripts/' },
      to: {
        path: ['^src/', ...FRAMEWORK],
        pathNot: '^src/modules/(reading/browser\\.ts$|annotation/interface/scripts/)',
      },
    },
    {
      name: 'no-unresolvable',
      severity: 'error',
      comment: 'Every import resolves.',
      from: { path: '^src/' },
      to: { couldNotResolve: true, pathNot: '^astro(:|/client$)' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^|/)(node_modules|dist|coverage)(/|$)' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.json' },
    enhancedResolveOptions: {
      extensions: ['.ts', '.tsx', '.mjs', '.js', '.json', '.node'],
      conditionNames: ['import', 'node', 'default'],
    },
    skipAnalysisNotInRules: true,
  },
};
