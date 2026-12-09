import { ValidationError } from '@/lib/platform/errors';

import { googleJsonBody, requestGoogleJson, type WorkspaceTransport } from '../transport';
import type { FormCreateInput, FormInfo, FormQuestion, FormResponses } from '../types';

const SERVICE_ID = 'google-forms';
const FORMS_API = 'https://forms.googleapis.com/v1';

interface FormItemPayload {
  itemId?: string;
  title?: string;
  questionItem?: {
    question?: {
      required?: boolean;
      choiceQuestion?: { type?: string; options?: { value?: string }[] };
      textQuestion?: { paragraph?: boolean };
    };
  };
}

interface FormPayload {
  formId?: string;
  info?: { title?: string; description?: string; documentTitle?: string };
  revisionId?: string;
  responderUri?: string;
  items?: FormItemPayload[];
}

interface FormResponsePayload {
  responseId?: string;
  lastSubmittedTime?: string;
  answers?: Record<
    string,
    { questionId?: string; textAnswers?: { answers?: { value?: string }[] } }
  >;
}

interface ListResponsesPayload {
  responses?: FormResponsePayload[];
  nextPageToken?: string;
}

function editUrl(formId: string): string {
  return `https://docs.google.com/forms/d/${encodeURIComponent(formId)}/edit`;
}

function questionPayload(question: FormQuestion): Record<string, unknown> {
  const q: Record<string, unknown> = { required: question.required === true };
  if (question.type === 'short_answer') q.textQuestion = { paragraph: false };
  if (question.type === 'paragraph') q.textQuestion = { paragraph: true };
  if (
    question.type === 'multiple_choice' ||
    question.type === 'checkbox' ||
    question.type === 'dropdown'
  ) {
    if (!question.options || question.options.length < 2) {
      throw new ValidationError('Choice questions require at least two options.');
    }
    if (question.options.length > 100) {
      throw new ValidationError('A form question may have at most 100 options.');
    }
    q.choiceQuestion = {
      type:
        question.type === 'multiple_choice'
          ? 'RADIO'
          : question.type === 'checkbox'
            ? 'CHECKBOX'
            : 'DROP_DOWN',
      options: question.options.map((value) => ({ value })),
    };
  }
  return {
    title: question.title,
    questionItem: { question: q },
  };
}

function formInfo(payload: FormPayload): FormInfo {
  if (!payload.formId) throw new ValidationError('Google Forms returned no form identifier.');
  return {
    formId: payload.formId,
    title: payload.info?.title ?? 'Untitled form',
    description: payload.info?.description ?? null,
    documentTitle: payload.info?.documentTitle ?? null,
    responderUri: payload.responderUri ?? '',
    editUrl: editUrl(payload.formId),
    itemCount: payload.items?.length ?? 0,
    revisionId: payload.revisionId ?? null,
  };
}

export interface FormsAdapter {
  create(accessToken: string, input: FormCreateInput): Promise<FormInfo>;
  read(accessToken: string, formId: string): Promise<FormInfo>;
  updateInfo(
    accessToken: string,
    formId: string,
    input: { title?: string; description?: string },
  ): Promise<FormInfo>;
  addQuestion(accessToken: string, formId: string, question: FormQuestion): Promise<FormInfo>;
  updateQuestion(
    accessToken: string,
    formId: string,
    itemId: string,
    question: FormQuestion,
  ): Promise<FormInfo>;
  responses(
    accessToken: string,
    formId: string,
    options?: { pageSize?: number; pageToken?: string },
  ): Promise<FormResponses>;
}

export function createFormsAdapter(transport: WorkspaceTransport): FormsAdapter {
  async function readPayload(accessToken: string, formId: string): Promise<FormPayload> {
    return requestGoogleJson<FormPayload>(
      transport,
      {
        method: 'GET',
        url: `${FORMS_API}/forms/${encodeURIComponent(formId)}`,
        accessToken,
      },
      SERVICE_ID,
    );
  }

  async function batch(
    accessToken: string,
    formId: string,
    requests: Record<string, unknown>[],
  ): Promise<void> {
    await requestGoogleJson<{ form?: FormPayload; revisionId?: string }>(
      transport,
      {
        method: 'POST',
        url: `${FORMS_API}/forms/${encodeURIComponent(formId)}:batchUpdate`,
        accessToken,
        ...googleJsonBody({ requests }),
      },
      SERVICE_ID,
    );
  }

  return {
    async create(accessToken, input) {
      const created = await requestGoogleJson<FormPayload>(
        transport,
        {
          method: 'POST',
          url: `${FORMS_API}/forms`,
          accessToken,
          ...googleJsonBody({
            info: {
              title: input.title,
              documentTitle: input.title,
              ...(input.description ? { description: input.description } : {}),
            },
          }),
        },
        SERVICE_ID,
      );
      if (!created.formId) throw new ValidationError('Google Forms did not create the form.');
      if (input.questions.length > 0) {
        await batch(
          accessToken,
          created.formId,
          input.questions.map((question, index) => ({
            createItem: {
              item: questionPayload(question),
              location: { index },
            },
          })),
        );
      }
      return formInfo(await readPayload(accessToken, created.formId));
    },

    async read(accessToken, formId) {
      return formInfo(await readPayload(accessToken, formId));
    },

    async updateInfo(accessToken, formId, input) {
      const fields: string[] = [];
      if (input.title !== undefined) fields.push('title');
      if (input.description !== undefined) fields.push('description');
      if (fields.length === 0) throw new ValidationError('No form changes were supplied.');
      await batch(accessToken, formId, [
        {
          updateFormInfo: {
            info: {
              ...(input.title === undefined ? {} : { title: input.title }),
              ...(input.description === undefined ? {} : { description: input.description }),
            },
            updateMask: fields.join(','),
          },
        },
      ]);
      return formInfo(await readPayload(accessToken, formId));
    },

    async addQuestion(accessToken, formId, question) {
      const form = await readPayload(accessToken, formId);
      await batch(accessToken, formId, [
        {
          createItem: {
            item: questionPayload(question),
            location: { index: form.items?.length ?? 0 },
          },
        },
      ]);
      return formInfo(await readPayload(accessToken, formId));
    },

    async updateQuestion(accessToken, formId, itemId, question) {
      const form = await readPayload(accessToken, formId);
      if (!form.items?.some((item) => item.itemId === itemId)) {
        throw new ValidationError('That form question was not found.');
      }
      await batch(accessToken, formId, [
        {
          updateItem: {
            item: { itemId, ...questionPayload(question) },
            updateMask:
              'title,questionItem.question.required,questionItem.question.choiceQuestion,questionItem.question.textQuestion',
          },
        },
      ]);
      return formInfo(await readPayload(accessToken, formId));
    },

    async responses(accessToken, formId, options = {}) {
      const form = await readPayload(accessToken, formId);
      const titleById = new Map(
        (form.items ?? []).map((item) => [item.itemId ?? '', item.title ?? 'Question']),
      );
      const params = new URLSearchParams({
        pageSize: String(Math.min(200, Math.max(1, options.pageSize ?? 50))),
      });
      if (options.pageToken) params.set('pageToken', options.pageToken);
      const payload = await requestGoogleJson<ListResponsesPayload>(
        transport,
        {
          method: 'GET',
          url: `${FORMS_API}/forms/${encodeURIComponent(formId)}/responses?${params.toString()}`,
          accessToken,
        },
        SERVICE_ID,
      );
      return {
        formId,
        count: payload.responses?.length ?? 0,
        nextPageToken: payload.nextPageToken ?? null,
        responses: (payload.responses ?? []).map((response) => ({
          responseId: response.responseId ?? '',
          lastSubmittedTime: response.lastSubmittedTime ?? '',
          answers: Object.values(response.answers ?? {}).map((answer) => ({
            questionId: answer.questionId ?? '',
            questionTitle: titleById.get(answer.questionId ?? '') ?? 'Question',
            values: (answer.textAnswers?.answers ?? []).map((entry) => entry.value ?? ''),
          })),
        })),
      };
    },
  };
}
