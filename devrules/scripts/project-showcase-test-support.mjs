// Shared fixture content for project showcase tests: a complete, valid
// narrative for a generic (non-devrules) repository whose evidence points at
// `evidence` (a file the fixture repository must contain).

export function genericShowcaseContent({ version = '', revision, changelogDigest, evidence = 'package.json', date = '2026-01-02' } = {}) {
  const review = version
    ? [{ version, ...(revision != null ? { revision } : {}), ...(changelogDigest ? { changelogDigest } : {}), date, summary: `对照 v${version} 复核叙述，状态保持不变。` }]
    : [];
  return {
    schemaVersion: 1,
    reviews: review,
    hero: {
      name: 'fixture',
      description: '夹具项目展示页',
      tagline: '一个用于验证展示页生成器的夹具项目',
      lede: '它接收请求、处理并返回结果。',
      minute: [
        { title: '问题', body: '需要一个稳定的请求处理流程。' },
        { title: '做法', body: '接口层接收请求，核心层处理。' },
        { title: '现状', body: '核心流程已实现并有测试。' },
        { title: '风险', body: '尚无外部用户数据。' },
      ],
    },
    architecture: {
      title: '一个请求如何被处理',
      scene: {
        width: 420,
        height: 200,
        groups: [{ id: 'svc', label: '服务', x: 140, y: 20, w: 260, h: 160 }],
        nodes: [
          { id: 'user', label: '用户', sub: '发起请求', x: 10, y: 70, w: 110, h: 60, tone: 'dev', note: '发起请求的人。' },
          { id: 'api', label: '接口层', sub: '接收请求', x: 150, y: 70, w: 110, h: 60, tone: 'tool', note: '接收并校验请求。', modules: ['api'], owners: [evidence] },
          { id: 'core', label: '核心', sub: '处理请求', x: 280, y: 70, w: 110, h: 60, tone: 'core', note: '处理请求。', modules: ['core'], owners: [evidence] },
        ],
        edges: [
          { id: 'e1', from: 'user', to: 'api', label: '请求', points: [[120, 100], [150, 100]] },
          { id: 'e2', from: 'api', to: 'core', label: '转交', points: [[260, 100], [280, 100]] },
        ],
        steps: [
          { title: '发起请求', text: '用户发出一个请求。', nodes: ['user', 'api'], edges: ['e1'] },
          { title: '处理', text: '接口层交给核心处理。', nodes: ['api', 'core'], edges: ['e2'] },
        ],
      },
    },
    scenario: {
      title: '一次请求的过程',
      label: '演示案例',
      labelNote: '示例输入。',
      lanes: [{ id: 'dev', label: '用户' }, { id: 'tool', label: '服务' }],
      steps: [
        { id: 's1', from: 'dev', to: 'tool', label: '发起请求', note: '用户发出请求。' },
        { id: 's2', from: 'tool', to: 'dev', label: '返回结果', note: '服务返回结果。' },
      ],
      routeNotes: {},
      routeLabels: {},
    },
    components: [
      { id: 'core', name: '核心', summary: '处理请求的核心逻辑。', example: '例如把一次请求转换为结果。', requires: [], evidence: [evidence] },
      { id: 'api', name: '接口层', summary: '对外接收请求。', example: '例如校验参数后交给核心。', requires: ['core'], evidence: [evidence] },
    ],
    groups: [{ id: 'main', title: '主流程', plain: '接收与处理请求。', modules: ['core', 'api'] }],
    workflow: null,
    capabilityIntro: { title: '现在能做什么', body: '点开查看证据。' },
    capabilities: [
      { id: 'handle', group: 'main', status: 'implemented', title: '处理请求', plain: '可以处理请求。', evidence: [evidence], verify: 'npm test' },
      { id: 'scale', group: 'main', status: 'planned', title: '水平扩展', plain: '尚在计划。', evidence: [evidence] },
    ],
    investor: { title: '变化与风险', intro: '只用仓库记录。', changes: [], scalability: [], risks: [{ title: '早期', body: '尚无外部用户。' }], unknowns: [], metrics: [] },
    snapshots: [],
    areas: [],
    areaUnit: '',
    tech: { title: '边界与扩展', intro: '' },
    quality: [],
    technicalLimits: [],
    extension: [],
    glossary: [],
    maintenance: { summary: '按版本复核。', steps: [] },
    sources: [],
  };
}
