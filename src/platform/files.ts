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

/** Writes to the public Documents folder (user-visible). Returns the URI. */
export async function writeDocumentText(path: string, text: string): Promise<string | null> {
  if (!native()) return downloadInBrowser(path, text);
  const r = await Filesystem.writeFile({ path, data: text, directory: Directory.Documents, encoding: Encoding.UTF8, recursive: true });
  return r.uri;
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
