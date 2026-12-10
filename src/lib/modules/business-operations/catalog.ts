import type {
  DepartmentKind,
  KpiMetricKey,
  KpiPeriod,
  OperationPermission,
  ProjectView,
} from './types';

export const DEPARTMENT_KIND_LABELS: Record<DepartmentKind, string> = {
  executive: 'Executive Management',
  finance: 'Finance',
  marketing: 'Marketing',
  sales: 'Sales',
  operations: 'Operations',
  hr: 'Human Resources',
  support: 'Customer Support',
  product: 'Product and Engineering',
  legal: 'Legal and Compliance',
  custom: 'Custom department',
};

export const DEPARTMENT_PURPOSES: Record<DepartmentKind, string> = {
  executive: 'Set objectives, review performance and coordinate department oversight.',
  finance: 'Plan budgets, record income and expenditure and report financial position.',
  marketing: 'Plan campaigns, manage the brand and measure marketing experiments.',
  sales: 'Track leads, prospects, opportunities and conversion outcomes.',
  operations: 'Run daily workflows, service delivery, quality control and process improvement.',
  hr: 'Define roles, plan hiring, onboard people and manage training and reviews.',
  support: 'Handle support requests, escalations, resolutions and customer feedback.',
  product: 'Plan product roadmaps, features, releases and engineering work.',
  legal: 'Track compliance obligations, policies, contracts and renewals.',
  custom: 'A configurable department for work that does not fit a template.',
};

const ALL_PERMISSIONS: OperationPermission[] = [
  'organisation.manage',
  'department.manage',
  'project.manage',
  'workflow.manage',
  'crm.read',
  'crm.write',
  'finance.read',
  'finance.write',
  'hr.read',
  'hr.write',
  'support.read',
  'support.write',
  'sop.read',
  'sop.write',
  'kpi.read',
  'kpi.write',
  'report.generate',
  'approval.request',
];

export const DEPARTMENT_TEMPLATE_PERMISSIONS: Record<DepartmentKind, OperationPermission[]> = {
  executive: ALL_PERMISSIONS,
  finance: [
    'department.manage',
    'finance.read',
    'finance.write',
    'kpi.read',
    'report.generate',
    'approval.request',
  ],
  marketing: ['project.manage', 'crm.read', 'crm.write', 'kpi.read', 'report.generate'],
  sales: ['project.manage', 'crm.read', 'crm.write', 'kpi.read', 'report.generate'],
  operations: ['project.manage', 'workflow.manage', 'sop.read', 'sop.write', 'kpi.read'],
  hr: ['hr.read', 'hr.write', 'department.manage', 'report.generate'],
  support: ['support.read', 'support.write', 'crm.read', 'sop.read', 'kpi.read'],
  product: ['project.manage', 'workflow.manage', 'sop.read', 'sop.write'],
  legal: ['sop.read', 'sop.write', 'workflow.manage', 'approval.request'],
  custom: ['project.manage', 'workflow.manage', 'sop.read', 'sop.write', 'kpi.read'],
};

export const OWNER_ROLE_PERMISSIONS = ALL_PERMISSIONS;

export const PROJECT_STATUS_LABELS = {
  planned: 'Planned',
  active: 'Active',
  blocked: 'Blocked',
  completed: 'Completed',
  cancelled: 'Cancelled',
} as const;

export const SALES_STAGE_LABELS = {
  new: 'New',
  qualified: 'Qualified',
  proposal: 'Proposal',
  negotiation: 'Negotiation',
  won: 'Won',
  lost: 'Lost',
} as const;

export const SUPPORT_STATUS_LABELS = {
  open: 'Open',
  in_progress: 'In progress',
  waiting: 'Waiting',
  escalated: 'Escalated',
  resolved: 'Resolved',
  closed: 'Closed',
} as const;

export const KPI_METADATA: Record<
  KpiMetricKey,
  { label: string; source: string; calculation: string; unit: string }
> = {
  revenue_recorded: {
    label: 'Revenue recorded',
    source: 'business_financial_entries where kind = revenue',
    calculation:
      'Sum of manual revenue entries in the selected period. Connected figures are not included unless verified.',
    unit: 'currency',
  },
  expenses_recorded: {
    label: 'Expenses recorded',
    source: 'business_financial_entries where kind = expense',
    calculation: 'Sum of manual expense entries in the selected period.',
    unit: 'currency',
  },
  budget_variance: {
    label: 'Budget variance',
    source: 'business_budgets and business_financial_entries',
    calculation: 'Planned budget minus actual expenses for active budgets in the selected period.',
    unit: 'currency',
  },
  sales_pipeline_value: {
    label: 'Sales pipeline value',
    source: 'business_sales_opportunities',
    calculation:
      'Sum of supplied opportunity values in open stages (new, qualified, proposal, negotiation).',
    unit: 'currency',
  },
  lead_conversion: {
    label: 'Sales conversion',
    source: 'business_sales_opportunities',
    calculation: 'Won opportunities divided by decided opportunities (won plus lost).',
    unit: 'percent',
  },
  support_resolution: {
    label: 'Support resolution',
    source: 'business_support_tickets',
    calculation: 'Resolved or closed tickets divided by all tickets in the selected period.',
    unit: 'percent',
  },
  project_completion: {
    label: 'Project completion',
    source: 'business_projects and planning task_plans',
    calculation: 'Projects whose planning plan is completed divided by all projects.',
    unit: 'percent',
  },
  operational_task_completion: {
    label: 'Operational task completion',
    source: 'planning task_steps linked to business projects',
    calculation: 'Completed planning tasks divided by all tasks in business project plans.',
    unit: 'percent',
  },
  marketing_experiment_results: {
    label: 'Marketing experiment results',
    source: 'business_marketing_experiments',
    calculation:
      'Completed experiments with a verified result divided by all completed experiments.',
    unit: 'percent',
  },
  hiring_pipeline_progress: {
    label: 'Hiring pipeline progress',
    source: 'business_candidates',
    calculation:
      'Candidates at interview, offer or hired stage divided by all non-rejected candidates.',
    unit: 'percent',
  },
};

export function defaultKpiName(metricKey: KpiMetricKey): string {
  return KPI_METADATA[metricKey].label;
}

export function periodRange(period: KpiPeriod, now = new Date()): { start: string; end: string } {
  const end = now.toISOString();
  if (period === 'all') return { start: '1970-01-01T00:00:00.000Z', end };
  const start = new Date(now);
  if (period === 'month') start.setUTCDate(1);
  if (period === 'quarter') start.setUTCMonth(Math.floor(start.getUTCMonth() / 3) * 3, 1);
  if (period === 'year') start.setUTCMonth(0, 1);
  start.setUTCHours(0, 0, 0, 0);
  return { start: start.toISOString(), end };
}

export function workflowProgress(steps: Array<{ approvalRequired: boolean }>): number {
  if (steps.length === 0) return 0;
  return 100;
}

export function projectProgress(project: Pick<ProjectView, 'tasks'>): number {
  if (project.tasks.length === 0) return 0;
  const completed = project.tasks.filter((task) => task.status === 'completed').length;
  return Math.round((completed / project.tasks.length) * 100);
}

export function projectStatusFor(progress: number, taskCount: number): ProjectView['status'] {
  if (taskCount > 0 && progress === 100) return 'completed';
  if (progress > 0) return 'active';
  return 'planned';
}

export function hasPermission(
  permissions: readonly string[],
  required: OperationPermission,
): boolean {
  return permissions.includes(required);
}

export function money(minor: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(minor / 100);
  } catch {
    return `${(minor / 100).toFixed(2)} ${currency}`;
  }
}

export function percent(value: number): string {
  return `${Math.round(value * 1000) / 10}%`;
}

export function boundedText(value: string, limit: number): string {
  return value.length > limit ? `${value.slice(0, limit - 1)}…` : value;
}
