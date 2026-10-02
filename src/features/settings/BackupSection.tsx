import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { useDb } from '@/app/db';
import { useProfileStore } from '@/app/profileStore';
import { fmtNum } from '@/i18n/format';
import { exportBackup, inspectBackup, latestSafetyCopy, performImport, pickBackupFile, restoreSafetyCopy, shareBackup, shareSafetyCopy, type ExportResult, type Inspection, type SafetyCopy } from '@/platform/backup';
import { reconcileNotifications } from '@/platform/notifications';

/** Tables a person recognises in the import summary; join and history tables (muscles, revisions, entries, series) are left out. */
const SUMMARY_TABLES = new Set(['checkin', 'workout', 'set_entry', 'cardio_entry', 'exercise', 'resting_hr', 'report']);

/**
 * Export (optionally password-protected) and import (validate → confirm → replace).
 * Import never touches the database until the user confirms on the summary.
 */
export function BackupSection({ onReplaced }: { onReplaced?: () => void }) {
  const { t } = useTranslation();
  const db = useDb();
  const navigate = useNavigate();
  const load = useProfileStore((s) => s.load);
  const profile = useProfileStore((s) => s.profile);
  const lang = profile?.language ?? 'en';

  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<'export' | 'import' | null>(null);
  const [exported, setExported] = useState<ExportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [picked, setPicked] = useState<{ name: string; text: string } | null>(null);
  const [inspection, setInspection] = useState<Inspection | null>(null);
  const [importPassword, setImportPassword] = useState('');
  const [imported, setImported] = useState(false);
  const [safety, setSafety] = useState<SafetyCopy | null>(null);
  // `latestSafetyCopy` first finishes any import interrupted between its commit and the promotion of its copy.
  const refreshSafety = useCallback(() => void latestSafetyCopy(db).then(setSafety, () => setSafety(null)), [db]);
  useEffect(refreshSafety, [refreshSafety]);

  /** After any replacement: reload the profile, re-plan reminders, refresh the safety-copy state. */
  const afterReplace = async () => {
    await load(db);
    const p = useProfileStore.getState().profile;
    if (p) await reconcileNotifications(db, p);
    setPicked(null);
    setInspection(null);
    refreshSafety();
    onReplaced?.();
  };

  const doRestore = async () => {
    if (!window.confirm(t('backup.restoreConfirm'))) return;
    setBusy('import');
    setError(null);
    try {
      const v = await restoreSafetyCopy(db);
      if (!v.ok) setError(v.errors.map(errorText).join(' '));
      else {
        await afterReplace();
        setImported(true);
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(null);
    }
  };

  const doExport = async () => {
    setBusy('export');
    setError(null);
    setExported(null);
    try {
      // The password is used exactly as typed (never trimmed), and the notice below
      // is derived from the same value, so "encrypted" is never shown for a plaintext file.
      setExported(await exportBackup(db, password.length > 0 ? password : null));
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(null);
    }
  };

  const doPick = async () => {
    setError(null);
    setInspection(null);
    try {
      const f = await pickBackupFile();
      if (!f) return;
      setPicked(f);
      setInspection(await inspectBackup(f.text, null));
    } catch (e) {
      setError(e instanceof Error && (e.message === 'file_too_large' || e.message === 'file_size_unknown') ? t(`backup.errors.${e.message}`) : String(e));
    }
  };

  const doDecrypt = async () => {
    if (!picked) return;
    setBusy('import');
    try {
      setInspection(await inspectBackup(picked.text, importPassword));
    } finally {
      setBusy(null);
    }
  };

  const doImport = async () => {
    if (!inspection || inspection.kind !== 'ready') return;
    setBusy('import');
    setError(null);
    try {
      await performImport(db, inspection.validation);
      await afterReplace();
      // Stay here: the user must see that the previous data is kept and how to get it back.
      setImported(true);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(null);
    }
  };

  const errorText = (code: string) => (code.includes(' ') ? code : t(`backup.errors.${code}`, { defaultValue: code }));

  return (
    <section className="cyber-card quiet stack">
      <h2>{t('backup.title')}</h2>
      <p>{t('backup.intro')}</p>

      <div className="field">
        <label htmlFor="bk-pw">{t('backup.password')} <span className="muted">({t('common.optional')})</span></label>
        <input id="bk-pw" className="cyber-input" type="password" autoComplete="new-password" dir="ltr" value={password} onChange={(e) => setPassword(e.target.value)} />
        <span className="hint">{password.length > 0 ? t('backup.passwordWarning') : t('backup.plaintextWarning')}</span>
      </div>
      <div className="row">
        <button type="button" className="cyber-btn" disabled={busy !== null} onClick={() => void doExport()}>{t('backup.export')}</button>
        {exported && (
          <button type="button" className="cyber-btn ghost" onClick={() => void shareBackup(exported, t('backup.title'))}>{t('backup.share')}</button>
        )}
      </div>
      {exported && (
        <p className="hint" role="status">
          {exported.saved === null ? t('backup.downloaded', { name: exported.fileName }) : exported.saved.location === 'documents' ? t('backup.savedTo', { name: exported.fileName }) : t('backup.savedToCache', { name: exported.fileName })}
        </p>
      )}

      <hr />

      <button type="button" className="cyber-btn ghost" disabled={busy !== null} onClick={() => void doPick()}>{t('backup.import')}</button>

      {inspection?.kind === 'needs_password' && (
        <div className="field">
          <label htmlFor="bk-ipw">{t('backup.importPassword')}</label>
          <input id="bk-ipw" className="cyber-input" type="password" dir="ltr" value={importPassword} onChange={(e) => setImportPassword(e.target.value)} />
          <button type="button" className="cyber-btn" disabled={!importPassword || busy !== null} onClick={() => void doDecrypt()}>{t('backup.decrypt')}</button>
        </div>
      )}

      {inspection?.kind === 'invalid' && (
        <div role="alert" className="stack">
          <p className="error">{t('backup.invalid', { name: picked?.name ?? '' })}</p>
          <ul className="hint">{inspection.errors.slice(0, 10).map((e) => <li key={e}>{errorText(e)}</li>)}</ul>
        </div>
      )}

      {inspection?.kind === 'ready' && (
        <div className="cyber-card stack" role="alertdialog" aria-labelledby="bk-confirm">
          <h3 id="bk-confirm">{t('backup.confirmTitle')}</h3>
          <p>{t('backup.confirmBody', { name: picked?.name ?? '', date: inspection.validation.envelope.exportedAt.slice(0, 10) })}</p>
          <ul className="hint">
            {Object.entries(inspection.validation.counts)
              .filter(([table, n]) => n > 0 && SUMMARY_TABLES.has(table))
              .map(([table, n]) => (
                <li key={table}>{t(`backup.tables.${table}`, { defaultValue: table })}: {fmtNum(n, lang)}</li>
              ))}
          </ul>
          <div className="row">
            <button type="button" className="cyber-btn" disabled={busy !== null} onClick={() => void doImport()}>{t('backup.confirmReplace')}</button>
            <button type="button" className="cyber-btn ghost" onClick={() => { setInspection(null); setPicked(null); }}>{t('common.cancel')}</button>
          </div>
        </div>
      )}

      {imported && (
        <div className="cyber-card stack" role="status">
          <p>{t('backup.replaced')}</p>
          <button type="button" className="cyber-btn" onClick={() => navigate('/', { replace: true })}>{t('common.done')}</button>
        </div>
      )}

      {safety && (
        <div className="stack">
          <p className="hint">{t('backup.safetyKept', { date: safety.exportedAt.slice(0, 10) || '—' })}</p>
          <div className="row">
            <button type="button" className="cyber-btn ghost" disabled={busy !== null} onClick={() => void doRestore()}>{t('backup.restorePrevious')}</button>
            <button type="button" className="cyber-btn ghost" disabled={busy !== null} onClick={() => void shareSafetyCopy(db, t('backup.title'))}>{t('backup.shareCopy')}</button>
          </div>
        </div>
      )}

      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
