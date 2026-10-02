import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

const native = () => Capacitor.isNativePlatform();

/** App-private file (survives restarts, not accessible to other apps). Returns the URI. */
export async function writePrivateText(path: string, text: string): Promise<string | null> {
  if (!native()) {
    try {
      localStorage.setItem(`ft:file:${path}`, text);
    } catch {
      /* dev only */
    }
    return null;
  }
  const r = await Filesystem.writeFile({ path, data: text, directory: Directory.Data, encoding: Encoding.UTF8, recursive: true });
  return r.uri;
}

/** The plugin reports a missing file by message (Android and web alike); anything else is a real read failure. */
const isMissingFile = (e: unknown) => /does not exist|no such file|not found|ENOENT/i.test(e instanceof Error ? e.message : String(e));

/**
 * Reads an app-private file written by `writePrivateText`; null ONLY when it
 * does not exist. Any other failure propagates: the callers (import recovery)
 * must not mistake an unreadable file for an absent one.
 */
export async function readPrivateText(path: string): Promise<string | null> {
  if (!native()) {
    try {
      return localStorage.getItem(`ft:file:${path}`);
    } catch {
      return null;
    }
  }
  try {
    const r = await Filesystem.readFile({ path, directory: Directory.Data, encoding: Encoding.UTF8 });
    return typeof r.data === 'string' ? r.data : await r.data.text();
  } catch (e) {
    if (isMissingFile(e)) return null;
    throw e;
  }
}

/** Atomically replaces `to` with `from` (both app-private). */
export async function promotePrivateText(from: string, to: string): Promise<void> {
  if (!native()) {
    try {
      const v = localStorage.getItem(`ft:file:${from}`);
      if (v !== null) localStorage.setItem(`ft:file:${to}`, v);
      localStorage.removeItem(`ft:file:${from}`);
    } catch {
      /* dev only */
    }
    return;
  }
  await Filesystem.rename({ from, to, directory: Directory.Data, toDirectory: Directory.Data });
}

export async function deletePrivateText(path: string): Promise<void> {
  if (!native()) {
    try {
      localStorage.removeItem(`ft:file:${path}`);
    } catch {
      /* dev only */
    }
    return;
  }
  try {
    await Filesystem.deleteFile({ path, directory: Directory.Data });
  } catch {
    /* already gone */
  }
}

export interface SavedFile {
  uri: string;
  /** `documents` is user-visible and importable later; `cache` is reachable only through Share. */
  location: 'documents' | 'cache';
}

/**
 * Saves a user-facing file. Public Documents needs a runtime permission below
 * Android 11 and can be refused; then the file goes to the app cache, which
 * the caller must offer through the share sheet so it is not lost.
 */
export async function saveUserText(path: string, text: string): Promise<SavedFile | null> {
  if (!native()) {
    downloadInBrowser(path, text);
    return null;
  }
  try {
    let perm = await Filesystem.checkPermissions();
    if (perm.publicStorage !== 'granted') perm = await Filesystem.requestPermissions();
    if (perm.publicStorage === 'granted') {
      const r = await Filesystem.writeFile({ path, data: text, directory: Directory.Documents, encoding: Encoding.UTF8, recursive: true });
      return { uri: r.uri, location: 'documents' };
    }
  } catch {
    /* fall through to the cache */
  }
  const r = await Filesystem.writeFile({ path, data: text, directory: Directory.Cache, encoding: Encoding.UTF8, recursive: true });
  return { uri: r.uri, location: 'cache' };
}

/** Reads a file the user picked (a content:// URI on Android) as UTF-8 text. */
export async function readPickedText(path: string): Promise<string> {
  const r = await Filesystem.readFile({ path, encoding: Encoding.UTF8 });
  return typeof r.data === 'string' ? r.data : await r.data.text();
}

/** Writes to cache and opens the Android share sheet. */
export async function shareText(path: string, text: string, title: string): Promise<void> {
  if (!native()) {
    downloadInBrowser(path, text);
    return;
  }
  const r = await Filesystem.writeFile({ path, data: text, directory: Directory.Cache, encoding: Encoding.UTF8, recursive: true });
  await Share.share({ title, files: [r.uri] });
}

function downloadInBrowser(name: string, text: string): string | null {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name.split('/').pop() ?? name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return null;
}

export const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');
