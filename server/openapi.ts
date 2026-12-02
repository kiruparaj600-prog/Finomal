export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Finomal Pre-Authorization Fraud Intelligence API',
    version: '1.0.0',
    description:
      'Prototype REST API combining Identity Protection (IIP), Smart Transaction Authorization (STA), Mule Network Detection (AMND), Pre-Transfer Prevention (PTFP), Threat Intelligence (CFTI), and Privacy-Preserving Bank Collaboration (PPFIC). Synthetic data only.',
  },
  servers: [{ url: '/api', description: 'Finomal Express API' }],
  paths: {
    '/health': {
      get: { summary: 'Health & runtime stack status', responses: { '200': { description: 'Healthy' } } },
    },
    '/auth/status': {
      get: { summary: 'Check workspace credential setup and active session', responses: { '200': { description: 'Auth status' } } },
    },
    '/auth/bootstrap': {
      post: { summary: 'One-time workspace credential initialization for Analyst, Supervisor, Admin', responses: { '201': { description: 'Initialized' }, '409': { description: 'Already initialized' } } },
    },
    '/auth/login': {
      post: { summary: 'Authenticate and receive Bearer session token', responses: { '200': { description: 'Authenticated' }, '401': { description: 'Invalid credentials' } } },
    },
    '/overview': {
      get: { summary: 'Database-computed overview metrics and recent risk assessments', responses: { '200': { description: 'Overview summary' } } },
    },
    '/assess': {
      post: {
        summary: 'Pre-transfer unified risk assessment across all 6 signal modules',
        responses: {
          '200': { description: 'Risk assessment result with component scores, indicators, and recommended action' },
          '400': { description: 'Validation error' },
        },
      },
    },
    '/network/graph': {
      get: { summary: 'Directed transaction graph nodes, edges, and suspicious indicators', responses: { '200': { description: 'Graph data' } } },
    },
    '/network/account/{id}': {
      get: { summary: 'Single-account AMND deep-dive (fan-in, rapid forwarding, chain depth, proximity)', responses: { '200': { description: 'Account network analysis' } } },
    },
    '/cases': {
      get: { summary: 'List investigation cases with notes and evidence', responses: { '200': { description: 'Cases list' } } },
      post: { summary: 'Create investigation case (Analyst or Supervisor)', responses: { '201': { description: 'Created' }, '403': { description: 'Forbidden' } } },
    },
    '/threat-intel': {
      get: { summary: 'Threat indicators, PSI/KS drift metrics, and human-in-the-loop model updates', responses: { '200': { description: 'Threat intel overview' } } },
    },
    '/threat-intel/model-updates/{id}/validate': {
      post: { summary: 'Analyst validation of feedback before supervisor approval', responses: { '200': { description: 'Validated' }, '403': { description: 'Analyst role required' } } },
    },
    '/threat-intel/model-updates/{id}/approve': {
      post: { summary: 'Supervisor approval of validated model update', responses: { '200': { description: 'Approved' }, '403': { description: 'Supervisor role required' } } },
    },
    '/ppfic': {
      get: { summary: 'Simulated Bank A/B/C pseudonymized cross-bank matching (prototype, not cryptographic PSI)', responses: { '200': { description: 'Cross-bank matches' } } },
    },
    '/test-suite/run': {
      post: { summary: 'Execute 200-transaction deterministic synthetic evaluation and security checks', responses: { '200': { description: 'Test results & confusion matrix' } } },
    },
    '/config/weights': {
      put: { summary: 'Update central risk engine weights (Admin only)', responses: { '200': { description: 'Updated weights' }, '403': { description: 'Admin role required' } } },
    },
    '/demo/reset': {
      post: { summary: 'Restore deterministic synthetic demo dataset (Admin only)', responses: { '200': { description: 'Demo reset complete' }, '403': { description: 'Admin role required' } } },
    },
  },
};
