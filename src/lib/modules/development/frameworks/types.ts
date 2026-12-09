export const FRAMEWORK_CATEGORIES = ['frontend', 'backend', 'fullstack'] as const;
export type FrameworkCategory = (typeof FRAMEWORK_CATEGORIES)[number];

export const FRAMEWORK_STATUSES = ['supported', 'unsupported'] as const;
export type FrameworkStatus = (typeof FRAMEWORK_STATUSES)[number];

export const PREVIEW_STRATEGIES = ['static', 'service', 'unsupported'] as const;
export type PreviewStrategy = (typeof PREVIEW_STRATEGIES)[number];

export interface FrameworkVersionPolicy {
  /** Versions used by the scaffolded template and exercised in smoke tests. */
  tested: string[];
  /** Declared semver range accepted by detection. */
  range: string;
}

export interface FrameworkCommand {
  id: string;
  executable: string;
  args: string[];
  description: string;
}

export interface FrameworkDefinition {
  id: string;
  displayName: string;
  category: FrameworkCategory;
  status: FrameworkStatus;
  runtime: 'node' | 'python';
  versions: FrameworkVersionPolicy;
  packageManagers: Array<'npm'>;
  requiredFiles: string[];
  detection: {
    dependencies: string[];
    optionalDependencies?: string[];
    scripts?: string[];
  };
  buildCommand: FrameworkCommand | null;
  testCommand: FrameworkCommand | null;
  startCommand: FrameworkCommand | null;
  expectedOutput: string | null;
  previewStrategy: PreviewStrategy;
  requiredPorts: number[];
  resourceLimits: { memoryMb: number; cpuLimit: number; pidsLimit: number };
  environmentVariables: Array<{ name: string; required: boolean; description: string }>;
  dependencyPolicy: 'explicit_approval';
  limitations: string[];
  verificationCriteria: string[];
}

export interface DetectedFramework {
  id: string;
  displayName: string;
  category: FrameworkCategory;
  status: FrameworkStatus;
  version: string | null;
  supportedRange: string;
  confidence: 'exact' | 'range' | 'inferred';
  reasons: string[];
  limitations: string[];
}

export interface ProjectConflict {
  kind: 'framework' | 'version' | 'monorepo' | 'package_manager' | 'output';
  message: string;
  evidence: string[];
}

export interface ProjectInspection {
  workspaceId: string;
  root: string;
  inspectedAt: string;
  packageManager: 'npm' | 'unknown';
  manifestPath: string | null;
  packageName: string | null;
  scripts: Record<string, string>;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  sourceDirectories: string[];
  entryPoints: string[];
  buildConfiguration: string[];
  typescript: boolean;
  lockfiles: string[];
  envKeys: string[];
  databaseDependencies: string[];
  hasTests: boolean;
  buildOutputs: string[];
  detected: DetectedFramework[];
  selected: DetectedFramework | null;
  conflicts: ProjectConflict[];
  ambiguous: boolean;
  notes: string[];
}

export interface ScaffoldFile {
  path: string;
  content: string;
}

export interface ScaffoldTemplate {
  id: string;
  frameworkId: string;
  displayName: string;
  description: string;
  files: ScaffoldFile[];
  startCommand: string;
  buildCommand: string;
  testCommand: string;
  readme: string;
  limitations: string[];
}
