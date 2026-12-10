import {
  googleJsonBody,
  requestGoogleJson,
  type WorkspaceTransport,
} from '@/lib/modules/google-workspace/transport';
import { ValidationError } from '@/lib/platform/errors';

import { requestGoogleEmpty } from '../http';
import type { GoogleTask, TaskCreateInput, TaskListSummary, TaskUpdateInput } from '../types';

const BASE = 'https://tasks.googleapis.com/tasks/v1/users/@me';

interface ApiTaskList {
  id: string;
  title?: string;
  updated?: string;
}

interface ApiTask {
  id: string;
  title?: string;
  notes?: string;
  status?: string;
  due?: string;
  completed?: string;
  deleted?: boolean;
  hidden?: boolean;
  parent?: string;
  position?: string;
  updated?: string;
  webViewLink?: string;
}

function taskFromApi(taskListId: string, task: ApiTask): GoogleTask {
  return {
    id: task.id,
    taskListId,
    title: task.title ?? '(untitled task)',
    notes: task.notes ?? null,
    status: task.status === 'completed' ? 'completed' : 'needsAction',
    due: task.due ?? null,
    completed: task.completed ?? null,
    deleted: task.deleted === true,
    hidden: task.hidden === true,
    parent: task.parent ?? null,
    position: task.position ?? null,
    updated: task.updated ?? null,
    webViewLink: task.webViewLink ?? null,
  };
}

function taskListId(value: string): string {
  return encodeURIComponent(value.trim());
}

export interface TaskQuery {
  taskListId: string;
  showCompleted?: boolean;
  showHidden?: boolean;
  dueMin?: string;
  dueMax?: string;
  maxResults?: number;
  pageToken?: string;
}

export interface TaskListResult {
  tasks: GoogleTask[];
  nextPageToken: string | null;
}

export interface TaskAdapter {
  lists(token: string): Promise<TaskListSummary[]>;
  createList(token: string, title: string): Promise<TaskListSummary>;
  tasks(token: string, input: TaskQuery): Promise<TaskListResult>;
  getTask(token: string, taskListId: string, taskId: string): Promise<GoogleTask>;
  createTask(token: string, input: TaskCreateInput): Promise<GoogleTask>;
  updateTask(token: string, input: TaskUpdateInput): Promise<GoogleTask>;
  deleteTask(token: string, taskListId: string, taskId: string): Promise<void>;
}

export function createTaskAdapter(transport: WorkspaceTransport): TaskAdapter {
  return {
    async lists(token) {
      const result = await requestGoogleJson<{ items?: ApiTaskList[] }>(
        transport,
        { method: 'GET', url: `${BASE}/lists?maxResults=100`, accessToken: token },
        'google-tasks',
      );
      return (result.items ?? []).map((list) => ({
        id: list.id,
        title: list.title ?? '(untitled list)',
        updated: list.updated ?? null,
      }));
    },

    async createList(token, title) {
      const result = await requestGoogleJson<ApiTaskList>(
        transport,
        {
          method: 'POST',
          url: `${BASE}/lists`,
          accessToken: token,
          ...googleJsonBody({ title }),
        },
        'google-tasks',
      );
      return { id: result.id, title: result.title ?? title, updated: result.updated ?? null };
    },

    async tasks(token, input) {
      const params = new URLSearchParams({
        maxResults: String(Math.min(input.maxResults ?? 50, 100)),
        showCompleted: input.showCompleted === false ? 'false' : 'true',
        showHidden: input.showHidden ? 'true' : 'false',
      });
      if (input.dueMin) params.set('dueMin', input.dueMin);
      if (input.dueMax) params.set('dueMax', input.dueMax);
      if (input.pageToken) params.set('pageToken', input.pageToken);
      const result = await requestGoogleJson<{ items?: ApiTask[]; nextPageToken?: string }>(
        transport,
        {
          method: 'GET',
          url: `${BASE}/lists/${taskListId(input.taskListId)}/tasks?${params.toString()}`,
          accessToken: token,
        },
        'google-tasks',
      );
      return {
        tasks: (result.items ?? []).map((task) => taskFromApi(input.taskListId, task)),
        nextPageToken: result.nextPageToken ?? null,
      };
    },

    async getTask(token, listId, id) {
      const result = await requestGoogleJson<ApiTask>(
        transport,
        {
          method: 'GET',
          url: `${BASE}/lists/${taskListId(listId)}/tasks/${encodeURIComponent(id)}`,
          accessToken: token,
        },
        'google-tasks',
      );
      return taskFromApi(listId, result);
    },

    async createTask(token, input) {
      if (!input.taskListId) throw new ValidationError('A Google Tasks list is required.');
      const result = await requestGoogleJson<ApiTask>(
        transport,
        {
          method: 'POST',
          url: `${BASE}/lists/${taskListId(input.taskListId)}/tasks`,
          accessToken: token,
          ...googleJsonBody({
            title: input.title,
            ...(input.notes ? { notes: input.notes } : {}),
            ...(input.due ? { due: input.due } : {}),
          }),
        },
        'google-tasks',
      );
      return taskFromApi(input.taskListId, result);
    },

    async updateTask(token, input) {
      const body = {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.notes !== undefined ? { notes: input.notes ?? '' } : {}),
        ...(input.due !== undefined ? { due: input.due ?? '' } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      };
      const result = await requestGoogleJson<ApiTask>(
        transport,
        {
          method: 'PATCH',
          url: `${BASE}/lists/${taskListId(input.taskListId)}/tasks/${encodeURIComponent(input.taskId)}`,
          accessToken: token,
          ...googleJsonBody(body),
        },
        'google-tasks',
      );
      return taskFromApi(input.taskListId, result);
    },

    async deleteTask(token, listId, id) {
      await requestGoogleEmpty(
        transport,
        {
          method: 'DELETE',
          url: `${BASE}/lists/${taskListId(listId)}/tasks/${encodeURIComponent(id)}`,
          accessToken: token,
        },
        'google-tasks',
      );
    },
  };
}
