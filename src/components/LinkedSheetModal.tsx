import React, { useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { LinkedSpreadsheetsState } from '../../shared/types.ts';
import {
  extractSpreadsheetId,
  fetchSpreadsheetMetadata,
  getGoogleSheetsEmail,
  getGoogleSheetsToken,
  signInWithGoogleSheets,
  signOutGoogleSheets,
  type SpreadsheetMetadata,
} from '../lib/googleSheets.ts';
import { formatDateAndTime } from '../lib/api.ts';
import { saveTeacherSheetsConfig } from '../lib/firestoreStore.ts';

interface LinkedSheetModalProps {
  teacherUid: string;
  sheetsState: LinkedSpreadsheetsState;
  onStateUpdated: (state: LinkedSpreadsheetsState, notice?: string) => void;
  onClose: () => void;
}

export function GoogleSignInButton({
  onClick,
  disabled,
  label = 'Sign in with Google',
}: {
  onClick: () => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex items-center justify-center gap-2.5 px-4 py-2.5 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-60 rounded-lg text-sm font-medium text-slate-800 shadow-xs transition-colors whitespace-nowrap"
    >
      <svg
        version="1.1"
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 48 48"
        className="w-4 h-4 shrink-0"
        aria-hidden="true"
      >
        <path
          fill="#EA4335"
          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
        />
        <path
          fill="#4285F4"
          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
        />
        <path
          fill="#FBBC05"
          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
        />
        <path
          fill="#34A853"
          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l7.98 6.19C6.51 42.62 14.62 48 24 48z"
        />
        <path fill="none" d="M0 0h48v48H0z" />
      </svg>
      <span>{label}</span>
    </button>
  );
}

export function LinkedSheetModal({
  teacherUid,
  sheetsState,
  onStateUpdated,
  onClose,
}: LinkedSheetModalProps) {
  const [googleEmail, setGoogleEmail] = useState<string | null>(() => getGoogleSheetsEmail());
  const [hasToken, setHasToken] = useState<boolean>(() => Boolean(getGoogleSheetsToken()));
  const [sheetUrl, setSheetUrl] = useState('');
  const [metadata, setMetadata] = useState<SpreadsheetMetadata | null>(null);
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(true);
  const [confirmStep, setConfirmStep] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await signInWithGoogleSheets();
      setGoogleEmail(res.email);
      setHasToken(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Google sign-in was cancelled or blocked.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleVerifySpreadsheet = async () => {
    setError(null);
    const id = extractSpreadsheetId(sheetUrl);
    if (!id) {
      setError(
        'Paste a valid Google Sheets URL (https://docs.google.com/spreadsheets/d/.../edit).'
      );
      return;
    }
    if (!getGoogleSheetsToken()) {
      setError('Sign in with Google first so RollCall can verify access to this spreadsheet.');
      return;
    }

    setBusy(true);
    try {
      const meta = await fetchSpreadsheetMetadata(id);
      setMetadata(meta);
      setConfirmStep(false);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to access spreadsheet. Check that you have edit permission.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmAndAdd = async () => {
    if (!metadata) return;
    setBusy(true);
    setError(null);
    try {
      const existing = sheetsState.spreadsheets.find(
        (s) => s.spreadsheetId === metadata.spreadsheetId
      );
      const nextItem = {
        spreadsheetId: metadata.spreadsheetId,
        spreadsheetUrl: sheetUrl.trim(),
        spreadsheetTitle: metadata.title,
        autoSyncEnabled,
        connectedByEmail: googleEmail || existing?.connectedByEmail || '',
        connectedAt: existing?.connectedAt || new Date().toISOString(),
        lastSyncedAt: existing?.lastSyncedAt || '',
        lastSyncedTabName: existing?.lastSyncedTabName || '',
        syncedSessions: existing?.syncedSessions ?? {},
      };
      const others = sheetsState.spreadsheets.filter(
        (s) => s.spreadsheetId !== metadata.spreadsheetId
      );
      const nextState: LinkedSpreadsheetsState = {
        activeSpreadsheetId: metadata.spreadsheetId,
        spreadsheets: [nextItem, ...others],
      };
      const updated = await saveTeacherSheetsConfig(teacherUid, nextState);
      onStateUpdated(
        updated,
        `Linked "${metadata.title}" — a new worksheet tab will be added per completed class.`
      );
      setSheetUrl('');
      setMetadata(null);
      setConfirmStep(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save spreadsheet link.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleAutoSync = async (spreadsheetId: string, nextValue: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const nextState: LinkedSpreadsheetsState = {
        ...sheetsState,
        spreadsheets: sheetsState.spreadsheets.map((item) =>
          item.spreadsheetId === spreadsheetId ? { ...item, autoSyncEnabled: nextValue } : item
        ),
      };
      const updated = await saveTeacherSheetsConfig(teacherUid, nextState);
      onStateUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update auto-sync setting.');
    } finally {
      setBusy(false);
    }
  };

  const handleSelectActive = async (spreadsheetId: string) => {
    setBusy(true);
    setError(null);
    try {
      const nextState: LinkedSpreadsheetsState = {
        ...sheetsState,
        activeSpreadsheetId: spreadsheetId,
      };
      const updated = await saveTeacherSheetsConfig(teacherUid, nextState);
      onStateUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not switch active spreadsheet.');
    } finally {
      setBusy(false);
    }
  };

  const handleUnlink = async (spreadsheetId: string, title: string) => {
    setBusy(true);
    setError(null);
    try {
      const remaining = sheetsState.spreadsheets.filter(
        (item) => item.spreadsheetId !== spreadsheetId
      );
      const nextState: LinkedSpreadsheetsState = {
        activeSpreadsheetId:
          sheetsState.activeSpreadsheetId === spreadsheetId
            ? remaining[0]?.spreadsheetId ?? null
            : sheetsState.activeSpreadsheetId,
        spreadsheets: remaining,
      };
      const updated = await saveTeacherSheetsConfig(teacherUid, nextState);
      onStateUpdated(updated, `Removed "${title}" from linked spreadsheets.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not unlink spreadsheet.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Manage Linked Google Sheets"
    >
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
            <h2 className="font-display text-base font-semibold text-slate-900">
              Manage Linked Google Sheets
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6 overflow-y-auto">
          {/* Step 1: Google Sign-In */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-900">
              01. Connect Google Account
            </div>
            {hasToken ? (
              <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-emerald-50/70 border border-emerald-200 text-xs">
                <div className="flex items-center gap-2 text-emerald-900 min-w-0">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span className="truncate">
                    Connected as{' '}
                    <strong className="font-semibold">{googleEmail || 'Google User'}</strong>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await signOutGoogleSheets();
                    setHasToken(false);
                    setGoogleEmail(null);
                  }}
                  className="text-slate-600 hover:text-slate-900 underline whitespace-nowrap shrink-0"
                >
                  Switch account
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-xs text-slate-600 leading-relaxed">
                  Sign in with Google once so RollCall can add a new worksheet tab inside your
                  selected spreadsheet whenever a class attendance session finishes.
                </p>
                <GoogleSignInButton onClick={handleGoogleSignIn} disabled={busy} />
              </div>
            )}
          </div>

          {/* Step 2: Add a Spreadsheet */}
          <div className="pt-5 border-t border-slate-200 space-y-3">
            <div className="text-xs font-semibold text-slate-900">
              02. Link Another Google Sheet (Selectable from Dashboard Dropdown)
            </div>
            <div className="flex items-center gap-2">
              <input
                type="url"
                value={sheetUrl}
                onChange={(e) => {
                  setSheetUrl(e.target.value);
                  setMetadata(null);
                  setConfirmStep(false);
                }}
                placeholder="https://docs.google.com/spreadsheets/d/.../edit"
                className="flex-1 min-w-0 px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
              />
              <button
                type="button"
                disabled={busy || !hasToken || !sheetUrl.trim()}
                onClick={handleVerifySpreadsheet}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {busy ? 'Checking...' : 'Verify Sheet'}
              </button>
            </div>

            {metadata && (
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-start justify-between gap-3 text-xs">
                  <div>
                    <div className="text-slate-500">Spreadsheet Verified</div>
                    <div className="font-semibold text-slate-900 text-sm mt-0.5">
                      {metadata.title}
                    </div>
                    <div className="text-slate-500 mt-0.5">
                      {metadata.sheets.length} existing tab
                      {metadata.sheets.length === 1 ? '' : 's'} · New tab added per completed class
                    </div>
                  </div>
                  <a
                    href={sheetUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-blue-700 hover:underline whitespace-nowrap shrink-0"
                  >
                    <span>Open</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>

                <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoSyncEnabled}
                    onChange={(e) => setAutoSyncEnabled(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-blue-700 focus:ring-blue-700"
                  />
                  <span>
                    Automatically create a new worksheet tab with every student&apos;s Present /
                    Absent status as soon as a class session finishes.
                  </span>
                </label>

                {!confirmStep ? (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmStep(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Review Permission &amp; Link</span>
                    </button>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-lg border border-blue-200 bg-blue-50/70 space-y-3 text-xs">
                    <div className="font-semibold text-blue-950">
                      Confirm One-Time Permission for &ldquo;{metadata.title}&rdquo;
                    </div>
                    <p className="text-slate-700 leading-relaxed">
                      Each time a class session completes while this spreadsheet is selected in
                      your dashboard dropdown, RollCall will add a new worksheet tab named{' '}
                      <span className="font-mono font-semibold text-slate-900">
                        Course Date SessionID
                      </span>{' '}
                      (for example,{' '}
                      <span className="font-mono text-slate-900">CS301 27-Nov A73HKL91</span>)
                      listing every student&apos;s Present/Absent status, check-in time, and GPS
                      distance. Existing tabs will never be modified.
                    </p>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmStep(false)}
                        className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
                      >
                        Back
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleConfirmAndAdd}
                        className="px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg whitespace-nowrap"
                      >
                        {busy ? 'Linking...' : 'Confirm & Link Spreadsheet'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Step 3: Linked Spreadsheets Directory */}
          <div className="pt-5 border-t border-slate-200 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-900">
                03. Linked Spreadsheets ({sheetsState.spreadsheets.length})
              </div>
              <span className="text-xs text-slate-500">
                Select default target for the dashboard dropdown
              </span>
            </div>

            {sheetsState.spreadsheets.length === 0 ? (
              <div className="p-4 rounded-lg border border-dashed border-slate-300 bg-slate-50/50 text-xs text-slate-500 text-center">
                No spreadsheets linked yet. Paste one or more Google Sheets links above to choose
                between them anytime from your dashboard dropdown.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                {sheetsState.spreadsheets.map((item) => {
                  const isActive = sheetsState.activeSpreadsheetId === item.spreadsheetId;
                  const tabCount = Object.keys(item.syncedSessions || {}).length;
                  return (
                    <div
                      key={item.spreadsheetId}
                      className={`p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs ${
                        isActive ? 'bg-blue-50/40' : 'bg-white'
                      }`}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-900 truncate">
                            {item.spreadsheetTitle}
                          </span>
                          {isActive && (
                            <span className="text-xs font-semibold text-blue-700 whitespace-nowrap">
                              · Active Target
                            </span>
                          )}
                        </div>
                        <div className="text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span>
                            {tabCount} class tab{tabCount === 1 ? '' : 's'} created
                          </span>
                          {item.lastSyncedTabName && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono text-slate-700">
                                Last: {item.lastSyncedTabName}
                              </span>
                            </>
                          )}
                          {item.lastSyncedAt && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{formatDateAndTime(item.lastSyncedAt)}</span>
                            </>
                          )}
                        </div>
                        <label className="inline-flex items-center gap-1.5 text-slate-600 cursor-pointer pt-0.5">
                          <input
                            type="checkbox"
                            disabled={busy}
                            checked={item.autoSyncEnabled}
                            onChange={(e) =>
                              handleToggleAutoSync(item.spreadsheetId, e.target.checked)
                            }
                            className="rounded border-slate-300 text-blue-700 focus:ring-blue-700"
                          />
                          <span>Auto-add tab when session ends</span>
                        </label>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {!isActive && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleSelectActive(item.spreadsheetId)}
                            className="px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50 rounded-md whitespace-nowrap"
                          >
                            Set Active
                          </button>
                        )}
                        <a
                          href={item.spreadsheetUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md whitespace-nowrap"
                        >
                          <span>Open</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            handleUnlink(item.spreadsheetId, item.spreadsheetTitle)
                          }
                          aria-label={`Remove ${item.spreadsheetTitle}`}
                          className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800"
            >
              {error}
            </div>
          )}
        </div>

        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
