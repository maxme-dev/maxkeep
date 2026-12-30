/** "from 2026-12-30 (yesterday)". Both days are YYYY-MM-DD. */
export function dayAndAge(day: string, today: string): string {
  const days = Math.round((Date.parse(today) - Date.parse(day)) / 86_400_000);
  return `from ${day} (${days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`})`;
}
