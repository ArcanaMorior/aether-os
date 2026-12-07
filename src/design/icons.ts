export type IconName =
  | "notes"
  | "files"
  | "monitor"
  | "terminal"
  | "settings"
  | "search"
  | "command"
  | "close"
  | "plus"
  | "sun"
  | "moon"
  | "arrow-right"
  | "chevron-right"
  | "chevron-down"
  | "folder"
  | "file"
  | "trash"
  | "refresh"
  | "check"
  | "alert"
  | "keyboard"
  | "layers"
  | "dot"
  | "bolt"
  | "cpu"
  | "clock"
  | "spark"
  | "external"
  | "save"
  | "download"
  | "upload"
  | "eye"
  | "edit"
  | "grid"
  | "play"
  | "pause"
  | "info"
  | "copy"
  | "link"
  | "mode";

const PATHS: Record<IconName, string> = {
  notes:
    '<path d="M5 4h10l4 4v12H5z"/><path d="M15 4v4h4"/><path d="M8.5 12h7M8.5 15.5h7M8.5 8.5h3"/>',
  files: '<path d="M3 7h6l2 2h10v10H3z"/>',
  monitor: '<path d="M3 12h4l2-6 4 12 2-6h6"/>',
  terminal: '<rect x="4" y="5" width="16" height="14" rx="1"/><path d="M8 9.5l3 2.5-3 2.5M13 15h3.5"/>',
  settings:
    '<path d="M4 7h7M15 7h5M4 12h3M11 12h9M4 17h9M17 17h3"/><circle cx="13" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="15" cy="17" r="2"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>',
  command:
    '<path d="M9 9h6v6H9z"/><path d="M9 9H7a2 2 0 1 1 2-2v2M15 9h2a2 2 0 1 0-2-2v2M9 15H7a2 2 0 1 0 2 2v-2M15 15h2a2 2 0 1 1-2 2v-2"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/>',
  "arrow-right": '<path d="M5 12h14M13 6l6 6-6 6"/>',
  "chevron-right": '<path d="M9 6l6 6-6 6"/>',
  "chevron-down": '<path d="M6 9l6 6 6-6"/>',
  folder: '<path d="M3 7h6l2 2h10v10H3z"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.4-5.7M20 4v5h-5"/>',
  check: '<path d="M5 13l4 4L19 7"/>',
  alert: '<path d="M12 3L2.5 20h19z"/><path d="M12 9v5M12 17v.01"/>',
  keyboard:
    '<rect x="2.5" y="6" width="19" height="12" rx="1.5"/><path d="M6 10h.01M9 10h.01M12 10h.01M15 10h.01M18 10h.01M7 14h10"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  dot: '<circle cx="12" cy="12" r="4" fill="currentColor" stroke="none"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  cpu:
    '<rect x="7" y="7" width="10" height="10" rx="1"/><path d="M10 2v3M14 2v3M10 19v3M14 19v3M2 10h3M2 14h3M19 10h3M19 14h3"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5.5l3.5 2"/>',
  spark: '<path d="M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>',
  save: '<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v6h8V4M8 20v-6h8v6"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M4 20h16"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
  eye: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="2.5"/>',
  edit: '<path d="M4 20l4.5-1L20 7.5 16.5 4 5 15.5z"/><path d="M14.5 6l3.5 3.5"/>',
  grid: '<rect x="4" y="4" width="6" height="6"/><rect x="14" y="4" width="6" height="6"/><rect x="4" y="14" width="6" height="6"/><rect x="14" y="14" width="6" height="6"/>',
  play: '<path d="M8 5l11 7-11 7z"/>',
  pause: '<path d="M9 5v14M15 5v14"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.01"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="1.5"/><path d="M15 9V5.5A1.5 1.5 0 0 0 13.5 4h-8A1.5 1.5 0 0 0 4 5.5v8A1.5 1.5 0 0 0 5.5 15H9"/>',
  link: '<path d="M10 14a4 4 0 0 1 0-5.7l2-2a4 4 0 0 1 5.7 5.7l-1.5 1.5"/><path d="M14 10a4 4 0 0 1 0 5.7l-2 2a4 4 0 0 1-5.7-5.7l1.5-1.5"/>',
  mode: '<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M9 4v16M15 4v16"/>',
};

/** Static, trusted SVG markup. Never pass user content through this. */
export function icon(name: IconName | string, size = 18): string {
  const path = PATHS[name as IconName] ?? PATHS.dot;
  // `xmlns` is not decoration: this markup is also parsed as `image/svg+xml`, and
  // an SVG parsed without the declaration lands in no namespace at all — an
  // element that has attributes, a class, a size of zero and paints nothing.
  return `<svg xmlns="http://www.w3.org/2000/svg" class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${path}</svg>`;
}
