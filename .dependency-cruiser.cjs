/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'No cycles. This rule already holds, so it is an error.',
      from: { path: '^(packages|modules)/', pathNot: '\\.(test|spec)\\.ts$' },
      to: { circular: true },
    },
    {
      name: 'anchoring-no-framework',
      severity: 'error',
      comment: 'Anchoring must not import pg, astro, or node:*. This already holds for src/.',
      from: { path: '^packages/anchoring/src/' },
      to: {
        path: ['^node:', '^pg$', '^astro$', '(^|/)node_modules/(pg|astro)(/|$)'],
      },
    },
    {
      name: 'anchoring-no-reader',
      severity: 'error',
      comment: 'Anchoring must not import @jrcligny/reader. normalizeSource lives here.',
      from: { path: '^packages/anchoring/' },
      to: {
        path: [
          '^@jrcligny/reader',
          '(^|/)packages/reader/',
          '(^|/)node_modules/@jrcligny/reader(/|$)',
        ],
      },
    },
    {
      name: 'domain-pure',
      severity: 'error',
      comment: 'domain/ must not import pg, astro, node:*, or the reader. No such imports exist yet.',
      from: { path: '^modules/annotation/src/domain/' },
      to: {
        path: [
          '^node:',
          '^pg$',
          '^astro$',
          '^@jrcligny/reader',
          '(^|/)node_modules/(pg|astro)(/|$)',
          '(^|/)packages/reader/',
          '(^|/)node_modules/@jrcligny/reader(/|$)',
        ],
      },
    },
    {
      name: 'application-no-framework',
      severity: 'error',
      comment: 'application/ depends on domain/ and ports only.',
      from: { path: '^modules/annotation/src/application/' },
      to: {
        path: [
          '^node:',
          '^pg$',
          '^astro$',
          '^@jrcligny/reader',
          '(^|/)node_modules/(pg|astro)(/|$)',
          '(^|/)packages/reader/',
          '(^|/)node_modules/@jrcligny/reader(/|$)',
          '^modules/annotation/src/(infrastructure|lib|interface)/',
        ],
      },
    },
    {
      name: 'interface-no-infrastructure',
      severity: 'error',
      comment: 'interface/ must not import infrastructure/. No such imports exist yet.',
      from: { path: '^modules/annotation/src/interface/' },
      to: { path: '^modules/annotation/src/infrastructure/' },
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
