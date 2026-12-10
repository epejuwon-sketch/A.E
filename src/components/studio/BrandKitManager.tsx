'use client';

import { useEffect, useState } from 'react';

import { StatusPill } from '@/components/ui/StatusPill';
import { ApiError, api } from '@/lib/client/api';
import type { MediaAssetSummary, MediaListResult } from '@/lib/modules/multimodal';
import { STUDIO_FONTS, type StudioFont } from '@/lib/modules/studio/fonts';
import type { StudioBrandKit, StudioBrandKitInput } from '@/lib/modules/studio/types';

interface FormState {
  name: string;
  logoAttachmentId: string;
  primaryColor: string;
  secondaryColor: string;
  headingFont: StudioFont;
  bodyFont: StudioFont;
  guidance: string;
  padding: number;
  align: 'left' | 'center' | 'right';
}

const EMPTY_FORM: FormState = {
  name: '',
  logoAttachmentId: '',
  primaryColor: '#d7e1f0',
  secondaryColor: '#b9c6dc',
  headingFont: 'orbitron',
  bodyFont: 'inter',
  guidance: '',
  padding: 64,
  align: 'left',
};

function toForm(kit?: StudioBrandKit | null): FormState {
  if (!kit) return { ...EMPTY_FORM };
  return {
    name: kit.name,
    logoAttachmentId: kit.logoAttachmentId ?? '',
    primaryColor: kit.primaryColor,
    secondaryColor: kit.secondaryColor,
    headingFont: kit.headingFont,
    bodyFont: kit.bodyFont,
    guidance: kit.guidance,
    padding: kit.layoutPreferences.padding,
    align: kit.layoutPreferences.align,
  };
}

export function BrandKitManager({ initial }: { initial: StudioBrandKit[] }) {
  const [kits, setKits] = useState(initial);
  const [form, setForm] = useState<FormState>({ ...EMPTY_FORM });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [open, setOpen] = useState(initial.length === 0);
  const [images, setImages] = useState<MediaAssetSummary[]>([]);
  const [loadingImages, setLoadingImages] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setLoadingImages(true);
      void api
        .get<MediaListResult>('/api/media?kind=image&limit=100')
        .then((result) => {
          if (!cancelled) setImages(result.items);
        })
        .catch(() => {
          if (!cancelled) setImages([]);
        })
        .finally(() => {
          if (!cancelled) setLoadingImages(false);
        });
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  function startCreate() {
    setEditingId(null);
    setForm({ ...EMPTY_FORM });
    setOpen(true);
    setError(null);
  }

  function startEdit(kit: StudioBrandKit) {
    setEditingId(kit.id);
    setForm(toForm(kit));
    setOpen(true);
    setError(null);
  }

  async function save() {
    if (!form.name.trim()) {
      setError('Give the brand kit a name.');
      return;
    }
    const payload: StudioBrandKitInput = {
      name: form.name.trim(),
      logoAttachmentId: form.logoAttachmentId || null,
      primaryColor: form.primaryColor,
      secondaryColor: form.secondaryColor,
      headingFont: form.headingFont,
      bodyFont: form.bodyFont,
      guidance: form.guidance,
      layoutPreferences: { padding: form.padding, align: form.align },
    };
    setBusy(true);
    setError(null);
    try {
      if (editingId) {
        const response = await api.patch<{ brandKit: StudioBrandKit }>(
          `/api/studio/brand-kits/${editingId}`,
          payload,
        );
        setKits((current) =>
          current.map((kit) => (kit.id === response.brandKit.id ? response.brandKit : kit)),
        );
        setNotice('Brand kit updated.');
      } else {
        const response = await api.post<{ brandKit: StudioBrandKit }>(
          '/api/studio/brand-kits',
          payload,
        );
        setKits((current) => [response.brandKit, ...current]);
        setNotice('Brand kit created.');
      }
      setOpen(false);
      setEditingId(null);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The brand kit could not be saved.');
    } finally {
      setBusy(false);
    }
  }

  async function remove(kit: StudioBrandKit) {
    setBusy(true);
    setError(null);
    try {
      await api.delete(`/api/studio/brand-kits/${kit.id}`);
      setKits((current) => current.filter((entry) => entry.id !== kit.id));
      setConfirmId(null);
      setNotice('Brand kit deleted. Existing projects keep their compositions but lose the kit.');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The brand kit could not be deleted.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ae-studio-brand">
      <div className="ae-studio-brand__head">
        <p className="ae-fineprint">
          Brand kits are private owner-managed settings. Logo assets are chosen from your Media
          Library; A E never invents a logo or claims trademark ownership.
        </p>
        <button type="button" className="ae-button ae-button--sm" onClick={startCreate}>
          New brand kit
        </button>
      </div>

      {error ? (
        <p className="ae-form-error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="ae-form-success" role="status">
          {notice}
        </p>
      ) : null}

      {open ? (
        <div className="ae-card ae-studio-brand__form">
          <h3 className="ae-card__title">{editingId ? 'Edit brand kit' : 'Create a brand kit'}</h3>
          <div className="ae-form__grid">
            <label className="ae-field">
              <span>Name</span>
              <input
                value={form.name}
                maxLength={120}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                placeholder="A E brand"
              />
            </label>
            <label className="ae-field">
              <span>Logo from Media Library</span>
              <select
                value={form.logoAttachmentId}
                onChange={(event) => setForm({ ...form, logoAttachmentId: event.target.value })}
                disabled={loadingImages}
              >
                <option value="">No logo</option>
                {images.map((image) => (
                  <option key={image.id} value={image.id}>
                    {image.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="ae-field">
              <span>Primary colour</span>
              <input
                type="color"
                value={form.primaryColor}
                onChange={(event) => setForm({ ...form, primaryColor: event.target.value })}
              />
            </label>
            <label className="ae-field">
              <span>Secondary colour</span>
              <input
                type="color"
                value={form.secondaryColor}
                onChange={(event) => setForm({ ...form, secondaryColor: event.target.value })}
              />
            </label>
            <label className="ae-field">
              <span>Heading font</span>
              <select
                value={form.headingFont}
                onChange={(event) =>
                  setForm({ ...form, headingFont: event.target.value as StudioFont })
                }
              >
                {STUDIO_FONTS.map((font) => (
                  <option key={font.id} value={font.id}>
                    {font.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="ae-field">
              <span>Body font</span>
              <select
                value={form.bodyFont}
                onChange={(event) =>
                  setForm({ ...form, bodyFont: event.target.value as StudioFont })
                }
              >
                {STUDIO_FONTS.map((font) => (
                  <option key={font.id} value={font.id}>
                    {font.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="ae-field">
              <span>Default padding</span>
              <input
                type="number"
                min={0}
                max={512}
                value={form.padding}
                onChange={(event) => setForm({ ...form, padding: Number(event.target.value) })}
              />
            </label>
            <label className="ae-field">
              <span>Default alignment</span>
              <select
                value={form.align}
                onChange={(event) =>
                  setForm({ ...form, align: event.target.value as FormState['align'] })
                }
              >
                <option value="left">Left</option>
                <option value="center">Centre</option>
                <option value="right">Right</option>
              </select>
            </label>
            <label className="ae-field ae-field--wide">
              <span>Optional guidance</span>
              <textarea
                value={form.guidance}
                maxLength={2_000}
                rows={3}
                onChange={(event) => setForm({ ...form, guidance: event.target.value })}
                placeholder="Tone, spacing or layout guidance supplied by you."
              />
            </label>
          </div>
          <div className="ae-card__footer">
            <button
              type="button"
              className="ae-button ae-button--sm"
              onClick={() => void save()}
              disabled={busy}
            >
              {busy ? 'Saving…' : editingId ? 'Save brand kit' : 'Create brand kit'}
            </button>
            <button
              type="button"
              className="ae-button ae-button--sm ae-button--quiet"
              onClick={() => {
                setOpen(false);
                setEditingId(null);
                setError(null);
              }}
              disabled={busy}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {kits.length === 0 ? (
        <div className="ae-empty">
          <span className="ae-empty__mark" aria-hidden="true" />
          <p className="ae-empty__title">No brand kits yet</p>
          <p className="ae-empty__body">
            Add one when you want reusable colours, fonts, a logo and layout guidance.
          </p>
        </div>
      ) : (
        <ul className="ae-studio-brand__list">
          {kits.map((kit) => (
            <li key={kit.id} className="ae-card ae-studio-brand__card">
              <div className="ae-studio-brand__swatches" aria-hidden="true">
                <span style={{ background: kit.primaryColor }} />
                <span style={{ background: kit.secondaryColor }} />
              </div>
              <div className="ae-studio-brand__body">
                <h3 className="ae-card__title">{kit.name}</h3>
                <p className="ae-fineprint">
                  {kit.headingFont} headings · {kit.bodyFont} body · {kit.layoutPreferences.padding}
                  px padding
                </p>
                {kit.logo ? (
                  <img
                    className="ae-studio-brand__logo"
                    src={kit.logo.url}
                    alt={`${kit.name} logo`}
                  />
                ) : (
                  <p className="ae-fineprint">
                    No logo selected. This kit carries no invented mark.
                  </p>
                )}
                {kit.guidance ? <p className="ae-card__body">{kit.guidance}</p> : null}
              </div>
              <div className="ae-inline">
                <button
                  type="button"
                  className="ae-button ae-button--sm ae-button--quiet"
                  onClick={() => startEdit(kit)}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="ae-button ae-button--sm ae-button--danger"
                  onClick={() => setConfirmId(kit.id)}
                  disabled={busy}
                >
                  Delete
                </button>
              </div>
              {confirmId === kit.id ? (
                <div className="ae-studio-brand__confirm">
                  <StatusPill tone="warning">Delete this kit?</StatusPill>
                  <button
                    type="button"
                    className="ae-button ae-button--sm ae-button--danger"
                    onClick={() => void remove(kit)}
                    disabled={busy}
                  >
                    Confirm delete
                  </button>
                  <button
                    type="button"
                    className="ae-button ae-button--sm ae-button--quiet"
                    onClick={() => setConfirmId(null)}
                  >
                    Keep
                  </button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
