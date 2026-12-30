import type { ProjectBrief } from '../types/brief';

const STORAGE_KEY = 'briefready.saved_briefs.v2';
const LEGACY_KEYS = ['briefready.saved_briefs.v1'];

/**
 * Loads ONLY real user-saved briefs from localStorage.
 * Never seeds example or testing data, and cleans up legacy seed records.
 */
export function loadSavedBriefs(): ProjectBrief[] {
  try {
    // Purge legacy v1 storage so previously pre-seeded example briefs are never shown
    for (const oldKey of LEGACY_KEYS) {
      if (window.localStorage.getItem(oldKey) !== null) {
        window.localStorage.removeItem(oldKey);
      }
    }

    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is ProjectBrief =>
          Boolean(
            item &&
              typeof item.id === 'string' &&
              !item.id.startsWith('seed-') &&
              typeof item.title === 'string',
          ),
      )
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  } catch {
    return [];
  }
}

export function saveBriefToStorage(brief: ProjectBrief): ProjectBrief[] {
  const existing = loadSavedBriefs();
  const updated: ProjectBrief = {
    ...brief,
    updatedAt: new Date().toISOString(),
  };
  const next = [updated, ...existing.filter((item) => item.id !== updated.id)];
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage quota full or disabled; return updated list in memory
  }
  return next;
}

export function deleteBriefFromStorage(id: string): ProjectBrief[] {
  const next = loadSavedBriefs().filter((item) => item.id !== id);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage error
  }
  return next;
}

export function renameBriefInStorage(id: string, newTitle: string): ProjectBrief[] {
  const cleanTitle = newTitle.trim();
  if (!cleanTitle) return loadSavedBriefs();
  const next = loadSavedBriefs()
    .map((item) =>
      item.id === id
        ? { ...item, title: cleanTitle, updatedAt: new Date().toISOString() }
        : item,
    )
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage error
  }
  return next;
}
