/**
 * Admin page of the on-site process (CONTRACTS §7.1; /api/clients*, /api/logs, /api/admin/events, /api/admin/events/current).
 * An ES module: request building and response-to-view logic are exported plain functions (no DOM), the DOM wiring runs only in a browser.
 */

// ---------------------------------------------------------------------------------------------------------------------
// Pure part
// ---------------------------------------------------------------------------------------------------------------------

export function escapeHtml(text) {
  return String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

const known = (observed) => (observed && observed.state === 'known' ? observed.value : null);

/** What the server said, as far as the error envelope (§1.4) carries it. */
function errorOf(body) {
  const e = body && typeof body === 'object' ? body.error : null;
  return e && typeof e === 'object' ? e : null;
}
/** The text of an error answer: a refusal of an operator route is `{ error: <text> }`, an error no route answers itself is the envelope; null when the body is neither. */
function messageOf(body) {
  if (body && typeof body === 'object' && typeof body.error === 'string') return body.error;
  const e = errorOf(body);
  return e && typeof e.message === 'string' ? e.message : null;
}
/** What the operator is told when a client change fails. */
export function clientErrorText(status, body) {
  return messageOf(body) ?? `Error ${status}`;
}
function issuesOf(error) {
  return error && Array.isArray(error.details) ? error.details.map((d) => `${d.field}: ${d.issue}`) : [];
}

// ---- re-baseline ----------------------------------------------------------------------------------------------------

export function rebaselineRequest(scope) {
  const clean = scope.kind === 'phase' ? { kind: 'phase', phaseId: scope.phaseId } : { kind: 'event' };
  return { method: 'POST', path: '/api/rebaseline', body: { scope: clean } };
}

export function phaseLabel(phase) {
  return known(phase.title) ?? `${phase.format} ${phase.date}`;
}

/** The scope choice: the whole event, then every Phase under its class. `phasesByClass` maps classId to Phase[]. */
export function scopeOptions(classes, phasesByClass) {
  const options = [{ scope: { kind: 'event' }, label: 'The whole event' }];
  for (const cls of classes) {
    const className = known(cls.name) ?? cls.classId;
    for (const phase of phasesByClass[cls.classId] ?? []) {
      options.push({ scope: { kind: 'phase', phaseId: phase.phaseId }, label: `${className}: ${phaseLabel(phase)} (${phase.phaseId})` });
    }
  }
  return options;
}

/** The option value: the phaseId itself, so the choice survives a list that changed; empty for the whole event. */
export function scopeValue(scope) {
  return scope.kind === 'phase' ? scope.phaseId : '';
}

/** The chosen Phase stays in the list when it is gone from the event: the choice must never fall back to the whole event by itself. */
export function keepChosen(options, chosen) {
  if (!chosen || options.some((o) => scopeValue(o.scope) === scopeValue(chosen.scope))) return options;
  return [...options, { scope: chosen.scope, label: chosen.label.replace(/( - not in the event)?$/, ' - not in the event') }];
}

/** The choice after the event changed: no Scope, until the operator chooses again. */
export const NO_SCOPE = '?';

export function scopeLabel(scope) {
  return scope && scope.kind === 'phase' ? `Phase ${scope.phaseId}` : 'the whole event';
}

export function rebaselineView(status, body) {
  if (status === 200 && body) {
    return {
      ok: true,
      title: `Re-baseline done for ${scopeLabel(body.scope)}`,
      lines: [
        { label: 'Snapshot file written at', value: body.snapshotWrittenAt },
        { label: 'Snapshot read at', value: body.snapshotDetectedAt },
        { label: 'Attempts in scope', value: String(body.attempts) },
      ],
      note: 'If the correction was made after the snapshot file was written, save it in Canoe123 and run this again. It is safe to repeat.',
    };
  }
  const error = errorOf(body);
  if (status === 409 && error && error.code === 'source-unavailable') {
    const reason = error.details && error.details.reason ? error.details.reason : 'unknown';
    return { ok: false, title: 'The XML snapshot is not available, nothing was changed', lines: [{ label: 'Reason', value: reason }], note: error.message ?? '' };
  }
  const lines = issuesOf(error).map((issue) => ({ label: 'Field', value: issue }));
  if (error) return { ok: false, title: error.message || `Error ${status}`, lines, note: `${status} ${error.code}` };
  return { ok: false, title: `Unexpected response ${status}`, lines, note: '' };
}

export function renderRebaselineResult(view) {
  const lines = view.lines.map((l) => `<dt>${escapeHtml(l.label)}</dt><dd>${escapeHtml(l.value)}</dd>`).join('');
  return `<div class="alert ${view.ok ? 'alert-success' : 'alert-error'}" role="${view.ok ? 'status' : 'alert'}"><div class="alert-content">` +
    `<div class="alert-title">${escapeHtml(view.title)}</div>` +
    (lines ? `<dl class="kv">${lines}</dl>` : '') +
    (view.note ? `<p class="text-sm">${escapeHtml(view.note)}</p>` : '') +
    '</div></div>';
}

// ---- sources --------------------------------------------------------------------------------------------------------

const TONES = { connected: 'success', reconnecting: 'warning', unreachable: 'error', retrying: 'warning', rejected: 'error', 'not-configured': 'neutral' };

export function sourceRows(sources) {
  const row = (id, name, state, detail) => ({
    id, name, state, quiet: state === 'not-configured', tone: TONES[state] ?? 'neutral',
    text: state === 'not-configured' ? 'not configured' : state, detail,
  });
  const { tcp, xml, live } = sources;
  const tcpDetail = [tcp.upstreamInstance ? `instance ${tcp.upstreamInstance}` : null,
    typeof tcp.timingClockOffsetSeconds === 'number' ? `clock offset ${tcp.timingClockOffsetSeconds} s` : null].filter(Boolean).join(', ');
  const xmlDetail = xml.lastRewriteDetectedAt ? `last rewrite ${xml.lastRewriteDetectedAt}` : '';
  const liveDetail = live.state === 'not-configured' ? '' : [
    `${live.pendingResources} pending`,
    live.lastAcceptedAt ? `last accepted ${live.lastAcceptedAt}` : null,
    live.lastError ? `last error ${live.lastError.code} at ${live.lastError.at}` : null,
  ].filter(Boolean).join(', ');
  return [row('tcp', 'TCP (Canoe123)', tcp.state, tcpDetail), row('xml', 'XML snapshot', xml.state, xmlDetail), row('live', 'Live', live.state, liveDetail)];
}

export function renderSources(sources) {
  return sourceRows(sources).map((r) => {
    const badge = r.quiet ? 'badge badge-neutral' : `badge badge-${r.tone}`;
    return `<tr><th scope="row">${escapeHtml(r.name)}</th><td><span class="${badge}">${escapeHtml(r.text)}</span></td>` +
      `<td class="${r.quiet ? 'text-muted' : ''}">${escapeHtml(r.detail)}</td></tr>`;
  }).join('');
}

// ---- XML source (the block of the Sources card; the XML source routes) ------------------------------------------------------

const XML_CHOICES = [
  { mode: 'auto-offline', label: 'Auto - offline copy (recommended)', key: 'offline' },
  { mode: 'auto-main', label: 'Auto - main event file', key: 'main' },
  { mode: 'manual', label: 'Manual path', key: null },
];

export function xmlModeRequest(mode) {
  return { method: 'POST', path: '/api/config/xml', body: { mode } };
}

export function xmlManualRequest(path) {
  return { method: 'POST', path: '/api/config/xml', body: { mode: 'manual', path: String(path).trim() } };
}

export function xmlPathError(path) {
  return String(path ?? '').trim() === '' ? 'Please enter a path' : null;
}

/** What `GET /api/config/xml` said, as the block shows it. `manualChosen`: the operator picked "Manual path" and has not saved yet. */
export function xmlView(config, local = {}) {
  const windows = config.isWindows === true;
  const mode = windows && local.manualChosen ? 'manual' : config.mode;
  const available = config.availablePaths ?? {};
  const choices = !windows ? [] : XML_CHOICES.map((c) => {
    const file = c.key ? available[c.key] : null;
    let tone = 'neutral';
    let note = '';
    if (file) {
      if (!file.path) note = '(not configured)';
      else if (file.exists) tone = 'success';
      else { tone = 'error'; note = '(not found)'; }
    }
    return { mode: c.mode, label: c.label, path: file && file.path ? file.path : '', tone, note, checked: c.mode === mode };
  });
  return {
    current: `Current path: ${config.path || '(not set)'}${config.source ? ` (${config.source})` : ''}`,
    choices,
    manualVisible: !windows || mode === 'manual',
    manualValue: config.mode === 'manual' && config.path ? config.path : '',
  };
}

export function renderXmlBlock(view) {
  const choices = view.choices.map((c) => {
    const tone = c.tone === 'neutral' ? 'text-muted' : `text-${c.tone}`;
    const hint = c.path || c.note
      ? `<span class="choice-hint text-sm ${tone}">${escapeHtml([c.path, c.note].filter(Boolean).join(' '))}</span>` : '';
    return `<label class="radio"><input type="radio" name="xmlMode" value="${c.mode}"${c.checked ? ' checked' : ''}>` +
      `<span>${escapeHtml(c.label)}${hint}</span></label>`;
  }).join('');
  const group = view.choices.length
    ? `<fieldset class="fieldset"><legend class="fieldset-legend">Source mode</legend><div class="flex flex-col gap-2" role="radiogroup" aria-label="XML source mode">${choices}</div></fieldset>` : '';
  const manual = view.manualVisible
    ? `<div class="config-form"><label for="xmlPathInput" class="sr-only">XML file path</label>` +
      `<input type="text" id="xmlPathInput" class="input" placeholder="XML file path" autocomplete="off" value="${escapeHtml(view.manualValue)}">` +
      `<button class="btn btn-primary" id="xmlSetPath" type="button">Set Path</button></div>` : '';
  return `<p class="text-sm" id="xmlCurrent">${escapeHtml(view.current)}</p>${group}${manual}`;
}

/** The answer to a change: the XML source routes answer `{ error: <text> }` on a refusal; an error no route answers itself is the envelope (CONTRACTS §1.4). */
export function xmlResultView(status, body) {
  if (status === 200) return { ok: true, error: null };
  const text = messageOf(body);
  return { ok: false, error: text ?? `Unexpected response ${status}` };
}

// ---- Live panel (the live routes: GET and PUT /api/admin/live; the state is `sources.live`) ----------------------------

export const LIVE_PATH = '/api/admin/live';

const LIVE_STATE_WORDS = {
  connected: 'connected',
  reconnecting: 'reconnecting',
  unreachable: 'unreachable, will retry',
  retrying: 'retrying after an error',
  rejected: 'rejected: the key was refused (or the address is wrong)',
  'not-configured': 'not configured',
};

/** Save the entry. The key goes only when one was typed: without it the server keeps the stored one. */
export function liveSaveRequest({ url, apiKey, enabled }) {
  const body = { url: String(url).trim(), enabled: !!enabled };
  const key = String(apiKey ?? '').trim();
  if (key !== '') body.apiKey = key;
  return { method: 'PUT', path: LIVE_PATH, body };
}

/** The switch: the saved address and the new position, never a key. */
export function liveSwitchRequest(setting, enabled) {
  return { method: 'PUT', path: LIVE_PATH, body: { url: setting.url, enabled: !!enabled } };
}

export function liveFormError({ url, apiKey }, setting) {
  if (String(url).trim() === '') return 'Please enter the address of the live service';
  if (String(apiKey ?? '').trim() === '' && !setting.keySet) return 'Please enter the key';
  return null;
}

/** What `GET /api/admin/live` (the entry) and `sources.live` (the state) said, as the panel shows it. */
export function liveView(setting, live) {
  const switchedOff = !!setting.url && !setting.enabled;
  return {
    url: setting.url ?? '',
    keyText: setting.keySet ? 'set' : 'not set',
    enabled: !!setting.enabled,
    canSwitch: !!setting.url,
    state: live.state,
    stateText: switchedOff ? 'switched off' : (LIVE_STATE_WORDS[live.state] ?? String(live.state)),
    tone: switchedOff ? 'neutral' : (TONES[live.state] ?? 'neutral'),
    pending: String(live.pendingResources ?? 0),
    lastAccepted: live.lastAcceptedAt ?? 'none',
    lastError: live.lastError ? `${live.lastError.code} at ${live.lastError.at}` : 'none',
  };
}

export function renderLiveBlock(view) {
  const row = (label, id, value) => `<tr><th scope="row">${label}</th><td id="${id}">${escapeHtml(value)}</td></tr>`;
  return `<div class="config-form"><label for="liveUrlInput" class="sr-only">Address of the live service</label>` +
    `<input type="text" id="liveUrlInput" class="input" placeholder="Address of the live service" autocomplete="off" value="${escapeHtml(view.url)}">` +
    `<label for="liveKeyInput" class="sr-only">Key</label>` +
    `<input type="password" id="liveKeyInput" class="input" placeholder="${view.keyText === 'set' ? 'Key is set, type to replace' : 'Key'}" autocomplete="off">` +
    `<button class="btn btn-primary" id="liveSave" type="button">Save</button></div>` +
    `<label class="checkbox"><input type="checkbox" id="liveSwitch"${view.enabled ? ' checked' : ''}${view.canSwitch ? '' : ' disabled'}> Send to live</label>` +
    `<table class="table" aria-label="Live state"><tbody>` +
    row('Key', 'liveKeyState', view.keyText) +
    `<tr><th scope="row">State</th><td><span class="badge badge-${view.tone}" id="liveState">${escapeHtml(view.stateText)}</span></td></tr>` +
    row('Pending resources', 'livePending', view.pending) +
    row('Last accepted push', 'liveLastAccepted', view.lastAccepted) +
    row('Last error', 'liveLastError', view.lastError) +
    `</tbody></table>`;
}

export function liveResultView(status, body) {
  if (status >= 200 && status < 300) return { ok: true, error: null };
  const e = body && body.error;
  if (e && typeof e === 'object') {
    const details = Array.isArray(e.details) ? e.details.map((d) => `${d.field}: ${d.issue}`).join('; ') : '';
    return { ok: false, error: [e.message, details].filter(Boolean).join(': ') };
  }
  return { ok: false, error: `Request failed with status ${status}` };
}

// ---- XML mismatch banner (the mismatch route) -----------------------------------------------------------------------------

export const MISMATCH_PATH = '/api/admin/xml-mismatch';

/**
 * What `GET /api/admin/xml-mismatch` said, as the banner shows it. In an auto mode the button posts that mode again, which runs the detection
 * now; in manual mode there is nothing to detect and the banner points to the XML source block.
 */
export function mismatchView(mismatch, xmlConfig) {
  if (!mismatch || mismatch.detected !== true) return { visible: false, message: '', redetect: null };
  const auto = !!xmlConfig && typeof xmlConfig.mode === 'string' && xmlConfig.mode !== 'manual';
  return { visible: true, message: String(mismatch.message ?? ''), redetect: auto ? xmlModeRequest(xmlConfig.mode) : null };
}

export function renderMismatch(view) {
  if (!view.visible) return '';
  const action = view.redetect
    ? '<button class="btn btn-sm" id="xmlRedetect" type="button">Re-detect XML</button>'
    : '<span class="text-sm">Check the path in the XML source block of the Sources card.</span>';
  return `<div class="alert alert-warning flex items-center gap-4" role="alert"><span>${escapeHtml(view.message)}</span>${action}</div>`;
}

// ---- server silent ---------------------------------------------------------------------------------------------------

/** How long a poll may stay without an answer before the page says so: two missed polls and some slack. */
export const SILENT_AFTER_MS = 10_000;

/** Null while the server answers. `waitingSince` is when the first poll after the last good answer was sent, so a sleeping tab raises no alarm. */
export function silentText(waitingSince, lastAnswerAt, now) {
  if (waitingSince === null || now - waitingSince < SILENT_AFTER_MS) return null;
  if (lastAnswerAt === null) return 'Server does not answer';
  const d = new Date(lastAnswerAt);
  const time = [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
  return `Server does not answer, data from ${time}`;
}

// ---- current event, new event ---------------------------------------------------------------------------------------

export function eventView(status, body) {
  if (status === 200 && body && body.event) return { hasEvent: true, name: body.event.name, eventId: body.event.eventId };
  return { hasEvent: false, name: null, eventId: null };
}

export function newEventNameError(name) {
  return String(name ?? '').trim() === '' ? 'Enter a name for the new event.' : null;
}

export function newEventRequest(name) {
  return { method: 'POST', path: '/api/admin/events', body: { name: String(name).trim() } };
}

export function newEventView(status, body) {
  if (status === 201 && body && body.event) {
    return { ok: true, title: `New event started: ${body.event.name}`, lines: [{ label: 'Event id', value: body.event.eventId }], note: '' };
  }
  const error = errorOf(body);
  const lines = issuesOf(error).map((issue) => ({ label: 'Field', value: issue }));
  return { ok: false, title: error ? error.message : `Unexpected response ${status}`, lines, note: error ? `${status} ${error.code}` : '' };
}

// ---- rename the current event ---------------------------------------------------------------------------------

const EVENT_NAME_PATH = '/api/admin/events/current';

export function eventNameError(name) {
  return String(name ?? '').trim() === '' ? 'Please enter an event name' : null;
}

export function eventNameRequest(name) {
  return { method: 'PATCH', path: EVENT_NAME_PATH, body: { name: String(name).trim() } };
}

/** "Use the name from XML": the title goes back to the snapshot's own. */
export function eventNameClearRequest() {
  return { method: 'PATCH', path: EVENT_NAME_PATH, body: { name: null } };
}

export function eventNameView(status, body) {
  if (status === 200 && body && body.event) return { ok: true, title: 'Event name saved', lines: [], note: '' };
  const error = errorOf(body);
  const lines = issuesOf(error).map((issue) => ({ label: 'Field', value: issue }));
  return { ok: false, title: error ? error.message : `Unexpected response ${status}`, lines, note: error ? `${status} ${error.code}` : '' };
}

export function eventNameSource(nameFrom) {
  return nameFrom === 'manual' ? '(manual)' : nameFrom === 'xml' ? '(xml)' : '';
}

// ---- diagnostics ----------------------------------------------------------------------------------------------------

export function diagnosticRows(list) {
  return list.map((d) => {
    const { kind, ...rest } = d;
    const detail = Object.entries(rest).map(([k, v]) => `${k} ${Array.isArray(v) ? v.join(', ') : typeof v === 'object' && v !== null ? JSON.stringify(v) : v}`).join('; ');
    return { kind, detail };
  });
}

export function renderDiagnostics(list) {
  if (list.length === 0) return '<p class="text-muted">No diagnostics.</p>';
  return '<table class="table table-compact"><thead><tr><th scope="col">Kind</th><th scope="col">Detail</th></tr></thead><tbody>' +
    diagnosticRows(list).map((r) => `<tr><td class="mono">${escapeHtml(r.kind)}</td><td>${escapeHtml(r.detail)}</td></tr>`).join('') + '</tbody></table>';
}

// ---- clients (/api/clients*, same shapes as the legacy server) -------------------------------------------------------

/** The dialog's asset changes, key by key: a new image { dataUri, width, height }, { clear: true } (nothing on this board) or { useDefault: true } (the server-wide setting). */
export function clientAssetChange(changes, key, change) {
  return { ...changes, [key]: change };
}

/** The text under a zone: what Save will do with this asset; `{ stored: 'none' }` is a "none" the record already holds. */
export function clientAssetText(change) {
  if (change && change.dataUri) {
    const size = dataUriSizeText(change.dataUri, change.width, change.height);
    return { text: `${size.text} - will be saved with config`, warning: size.warning };
  }
  if (change && change.clear) return { text: 'Cleared - nothing will be shown on this board', warning: false };
  if (change && change.stored === 'none') return { text: 'Nothing shown on this board', warning: false };
  if (change && change.useDefault) return { text: 'Will use the server-wide setting', warning: false };
  return { text: 'Using the server-wide setting', warning: false };
}

export function clientConfigRequest(key, form, assetChanges) {
  const config = {};
  if (form.type) config.type = form.type;
  if (form.displayRows) config.displayRows = parseInt(form.displayRows, 10);
  config.customTitle = form.customTitle.trim() || null;
  if (form.clientId.trim()) config.clientId = form.clientId.trim();
  config.scrollToFinished = form.scrollToFinished;
  config.browseAfterHighlight = form.browseAfterHighlight;
  config.showClub = form.showClub;
  config.showNation = form.showNation;
  // Only the changed keys; a new image is its data URI, Clear is "none" and Use default is null (the key is dropped from the record).
  const changed = Object.entries(assetChanges || {});
  if (changed.length > 0) config.assets = Object.fromEntries(changed.map(([k, c]) => [k, c.dataUri ? c.dataUri : c.clear ? 'none' : null]));
  return { method: 'PUT', path: `/api/clients/${encodeURIComponent(key)}/config`, body: config };
}

export function renderClientCard(client) {
  const key = client.configKey || client.ip;
  const cfg = client.serverConfig || {};
  const parts = [cfg.type ? `<dt>Layout</dt><dd>${escapeHtml(cfg.type)}</dd>` : '', cfg.displayRows ? `<dt>Rows</dt><dd>${escapeHtml(cfg.displayRows)}</dd>` : '',
    cfg.customTitle ? `<dt>Title</dt><dd>${escapeHtml(cfg.customTitle)}</dd>` : ''].join('');
  const online = client.online ? '<span class="badge badge-success">Online</span>' : '<span class="badge badge-neutral">Offline</span>';
  return `<div class="card card-compact" role="listitem"><div class="card-header"><span class="font-medium">${escapeHtml(client.label || '(unnamed)')}</span>${online}</div>` +
    `<div class="card-body flex flex-col gap-2"><div class="mono text-xs text-muted">${client.hasExplicitId ? 'ID' : 'IP'} ${escapeHtml(key)}` +
    `${client.hasExplicitId && client.ipAddress ? ' from ' + escapeHtml(client.ipAddress) : ''}</div>` +
    (parts ? `<dl class="kv">${parts}</dl>` : '<div class="text-muted text-sm">Default configuration</div>') + '</div>' +
    `<div class="card-footer"><button class="btn btn-sm" data-action="edit-client" data-key="${escapeHtml(key)}">Edit</button>` +
    (client.online ? `<button class="btn btn-sm" data-action="refresh-client" data-key="${escapeHtml(key)}">Refresh</button>` : '') + '</div></div>';
}

// ---- default assets (R-30, R-40: GET/PUT /api/config/assets, DELETE /api/config/assets/{key}) -----------------------------
// A key is not set (null: the boards show their default graphic), "none" (nothing is shown there) or an image.
// The image functions are pure and exported: the per-client overrides use the same steps.

export const ASSET_KEYS = ['logoUrl', 'partnerLogoUrl', 'footerImageUrl'];
export const ASSET_LIMITS = {
  logoUrl: { maxWidth: 200, maxHeight: 80 },
  partnerLogoUrl: { maxWidth: 300, maxHeight: 80 },
  footerImageUrl: { maxWidth: 1920, maxHeight: 200 },
};
const ASSET_LABELS = { logoUrl: 'Logo', partnerLogoUrl: 'Partner logo', footerImageUrl: 'Footer banner' };

/** The default graphics shipped beside the page, the preview of a key that is not set. */
const DEFAULT_GRAPHICS = {
  logoUrl: '/admin-ui/default-logo.svg',
  partnerLogoUrl: '/admin-ui/default-partner.svg',
  footerImageUrl: '/admin-ui/default-footer.svg',
};

/** What the zone of a default asset shows for the value the server holds. */
export function assetView(key, value) {
  if (value === 'none') return { kind: 'none', src: null, text: 'Nothing shown' };
  if (!value) return { kind: 'default', src: DEFAULT_GRAPHICS[key], text: 'Default graphic' };
  return { kind: 'image', src: value, text: null };
}

/** Only a real image is enlarged; the default graphic lets the click through to the zone, which opens the file chooser. */
export function previewEnlarges(key, src) {
  return src !== DEFAULT_GRAPHICS[key];
}

export function assetLabel(key) {
  return ASSET_LABELS[key] || key;
}

export function imageTypeError(type) {
  return String(type ?? '').startsWith('image/') ? null : 'Please select an image file';
}

/** The size to draw a raster at: scaled down to fit the maximum of the key, ratio kept, never scaled up. */
export function targetSize(key, width, height) {
  const { maxWidth, maxHeight } = ASSET_LIMITS[key];
  if (width <= maxWidth && height <= maxHeight) return { width, height };
  const ratio = Math.min(maxWidth / width, maxHeight / height);
  return { width: Math.round(width * ratio), height: Math.round(height * ratio) };
}

/** SVG is kept as it is; PNG stays PNG; anything else becomes JPEG at quality 0.85. */
export function outputFormat(type) {
  if (type === 'image/svg+xml') return { keep: true };
  if (type === 'image/png') return { keep: false, type: 'image/png', quality: undefined };
  return { keep: false, type: 'image/jpeg', quality: 0.85 };
}

/** "WxH (N KB)" for a data URI (width null: a vector image); more than 100 KB is a warning. */
export function dataUriSizeText(dataUri, width, height) {
  const kb = Math.round(dataUri.length / 1024);
  return { text: `${width === null || width === undefined ? 'vector' : `${width}x${height}`} (${kb} KB)`, warning: kb > 100 };
}

export function assetUrlError(url) {
  const u = String(url ?? '').trim();
  if (u === '') return 'Please enter a URL';
  return u.startsWith('http://') || u.startsWith('https://') ? null : 'URL must start with http:// or https://';
}

export function assetsLoadRequest() {
  return { method: 'GET', path: '/api/config/assets' };
}

export function assetSaveRequest(key, dataUri) {
  return { method: 'PUT', path: '/api/config/assets', body: { [key]: dataUri } };
}

/** Clear: the place stays empty on every board, which is the value "none"; the server refuses an empty value. */
export function assetClearRequest(key) {
  return { method: 'PUT', path: '/api/config/assets', body: { [key]: 'none' } };
}

/** Use default: the key is not set again and the boards show their default graphic. */
export function assetDefaultRequest(key) {
  return { method: 'DELETE', path: `/api/config/assets/${key}` };
}

/** What the operator is told: "Logo saved (200×50)" (SVG: "(SVG)"), "Logo cleared", "Logo set to the default graphic", or the error. */
export function assetResult(action, key, status, body, size) {
  if (status !== 200 || (body && body.error)) {
    return { ok: false, message: messageOf(body) ?? `Unexpected response ${status}` };
  }
  if (action === 'clear') return { ok: true, message: `${assetLabel(key)} cleared` };
  if (action === 'default') return { ok: true, message: `${assetLabel(key)} set to the default graphic` };
  const dims = size && size.width !== null && size.width !== undefined ? `${size.width}×${size.height}` : 'SVG';
  return { ok: true, message: `${assetLabel(key)} saved (${dims})` };
}

// ---- logs -----------------------------------------------------------------------------------------------------------

export function logsPath(limit) {
  return `/api/logs?limit=${limit}`;
}

export function renderLogs(lines, search) {
  const needle = String(search ?? '').toLowerCase();
  const shown = lines.filter((l) => needle === '' || l.toLowerCase().includes(needle));
  return shown.map((l) => `<div class="log-entry"><span class="log-message">${escapeHtml(l)}</span></div>`).join('');
}

// ---------------------------------------------------------------------------------------------------------------------
// Browser part
// ---------------------------------------------------------------------------------------------------------------------

const POLL_MS = 4000;
const POLL_TIMEOUT_MS = 8000;
/** The event, its name and the races: every fifth poll, because it takes one request per class. */
const EVENT_EVERY_TICKS = 5;

let waitingSince = null;
let lastAnswerAt = null;

async function call(req) {
  const init = { method: req.method ?? 'GET' };
  if (req.body !== undefined) { init.headers = { 'Content-Type': 'application/json' }; init.body = JSON.stringify(req.body); }
  // A hanging poll counts as no answer; a change the operator sent is never cut short.
  const poll = init.method === 'GET';
  if (poll) { init.signal = AbortSignal.timeout(POLL_TIMEOUT_MS); waitingSince ??= Date.now(); }
  const res = await fetch(req.path, init);
  let body = null;
  try { body = await res.json(); } catch (e) { if (init.signal?.aborted) throw e; /* else: not JSON */ }
  if (res.status < 500) { lastAnswerAt = Date.now(); waitingSince = null; }
  return { status: res.status, body };
}

function startPage() {
  const $ = (id) => document.getElementById(id);
  let phasesByClass = {};
  let classes = [];
  let clients = [];
  let editing = null;

  const toast = (html, el) => { el.innerHTML = html; };

  function drawSilent() {
    const text = silentText(waitingSince, lastAnswerAt, Date.now());
    if ($('serverSilentText').textContent !== (text ?? '')) $('serverSilentText').textContent = text ?? '';
    $('serverSilent').classList.toggle('hidden', text === null);
  }
  setInterval(drawSilent, 1000);

  const setText = (id, text) => { if ($(id).textContent !== text) $(id).textContent = text; };
  const answered = (r) => { if (r.status >= 500) throw new Error(`status ${r.status}`); return r; };

  async function loadEventName() {
    const { status, body } = answered(await call({ path: EVENT_NAME_PATH }));
    const ev = eventView(status, body);
    setText('eventName', ev.hasEvent ? ev.name : 'No event');
    setText('eventNameSource', ev.hasEvent ? eventNameSource(body.nameFrom) : '');
    $('eventNameEdit').disabled = !ev.hasEvent;
  }

  let eventLoads = 0;
  let scopes = []; // what the list shows now
  let shownEventId = null;
  let scopesDrawnFor = null;
  let rebaselining = false;
  // `:open` tells an open list from one that only has the focus; a browser without it leaves the list alone while it has the focus.
  const scopeListOpen = () => {
    try { return $('scopeSelect').matches(':open'); } catch { return document.activeElement === $('scopeSelect'); }
  };
  function drawRebaselineBtn() {
    $('rebaselineBtn').disabled = rebaselining || shownEventId === null || scopesDrawnFor !== shownEventId || $('scopeSelect').value === NO_SCOPE;
  }
  function drawScopes() {
    const select = $('scopeSelect');
    if (scopeListOpen()) return; // drawn at the next refresh
    const sameEvent = scopesDrawnFor === shownEventId;
    const current = scopes.find((o) => scopeValue(o.scope) === select.value) ?? null;
    // A race of the event before is no longer the choice, and the whole new event is not either: the operator chooses again.
    const unchosen = Boolean(select.dataset.ready) && (current === null || (!sameEvent && current.scope.kind === 'phase'));
    const next = keepChosen(scopeOptions(classes, phasesByClass), sameEvent ? current : null);
    scopesDrawnFor = shownEventId;
    if (select.dataset.ready && unchosen === (select.value === NO_SCOPE) && JSON.stringify(next) === JSON.stringify(scopes)) return;
    scopes = next;
    select.innerHTML = (unchosen ? `<option value="${NO_SCOPE}" disabled hidden>The event changed, choose the scope again</option>` : '')
      + scopes.map((o) => `<option value="${escapeHtml(scopeValue(o.scope))}">${escapeHtml(o.label)}</option>`).join('');
    select.value = unchosen ? NO_SCOPE : current ? scopeValue(current.scope) : '';
    select.dataset.ready = '1';
  }
  // A choice made in a list that was open while the event changed belongs to the event before.
  $('scopeSelect').addEventListener('change', () => { if (scopesDrawnFor !== shownEventId) drawScopes(); drawRebaselineBtn(); });

  async function loadEvent() {
    const load = ++eventLoads;
    const { status, body } = answered(await call({ path: '/api/events/current' }));
    const ev = eventView(status, body);
    const nextClasses = status === 200 ? body.classes : [];
    const nextPhases = {};
    await Promise.all(nextClasses.map(async (c) => {
      const r = answered(await call({ path: `/api/classes/${encodeURIComponent(c.classId)}/phases` }));
      nextPhases[c.classId] = r.status === 200 ? r.body.phases : [];
    }));
    if (load !== eventLoads) return; // a newer load is under way
    setText('eventId', ev.hasEvent ? ev.eventId : '');
    await loadEventName();
    classes = nextClasses;
    phasesByClass = nextPhases;
    shownEventId = ev.eventId;
    drawScopes();
    drawRebaselineBtn();
  }

  async function pollSources() {
    try {
      const { body } = await call({ path: '/api/sources' });
      $('sourcesBody').innerHTML = renderSources(body);
    } catch { /* retried at the next tick */ }
    await refreshXml();
    await refreshLive();
    await refreshMismatch();
  }
  let mismatch = null;
  function drawMismatch() {
    $('mismatchBanner').innerHTML = renderMismatch(mismatchView(mismatch, xmlConfig));
  }
  async function refreshMismatch() {
    try {
      const { status, body } = await call({ path: MISMATCH_PATH });
      if (status === 200) { mismatch = body; drawMismatch(); }
    } catch { /* retried at the next tick */ }
  }
  $('mismatchBanner').addEventListener('click', async (event) => {
    if (!(event.target instanceof Element) || !event.target.closest('#xmlRedetect')) return;
    const view = mismatchView(mismatch, xmlConfig);
    if (view.redetect) await changeXml(view.redetect);
    await refreshMismatch();
  });
  // The Live block is refreshed with the sources and left alone while the operator is working in it.
  let liveSetting = null;
  let liveState = null;
  function drawLive() {
    if (!liveSetting || !liveState) return;
    $('liveBlock').innerHTML = renderLiveBlock(liveView(liveSetting, liveState));
  }
  async function refreshLive() {
    try {
      const [s, src] = await Promise.all([call({ path: LIVE_PATH }), call({ path: '/api/sources' })]);
      if (src.status === 200) liveState = src.body.live;
      // no current event: nothing of the previous event stays on the panel
      liveSetting = s.status === 200 ? s.body : { url: null, enabled: false, keySet: false, state: 'not-configured' };
      if (!$('liveBlock').contains(document.activeElement)) drawLive();
    } catch { /* retried at the next tick */ }
  }
  async function changeLive(req) {
    const error = $('liveError');
    try {
      const { status, body } = await call(req);
      const result = liveResultView(status, body);
      error.textContent = result.error ?? '';
      error.classList.toggle('hidden', result.ok);
    } catch (e) {
      error.textContent = `Request failed: ${e.message}`;
      error.classList.remove('hidden');
    }
    await refreshLive();
    drawLive();
  }
  $('liveBlock').addEventListener('click', (event) => {
    if (!(event.target instanceof Element) || !event.target.closest('#liveSave')) return;
    const form = { url: $('liveUrlInput').value, apiKey: $('liveKeyInput').value, enabled: $('liveSwitch').checked };
    const refused = liveFormError(form, liveSetting);
    if (refused) { $('liveError').textContent = refused; $('liveError').classList.remove('hidden'); return; }
    changeLive(liveSaveRequest(form));
  });
  $('liveBlock').addEventListener('change', (event) => {
    if (event.target.id !== 'liveSwitch' || !liveSetting?.url) return;
    changeLive(liveSwitchRequest(liveSetting, event.target.checked));
  });
  $('liveBlock').addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.target.id === 'liveUrlInput' || event.target.id === 'liveKeyInput')) { event.preventDefault(); $('liveSave').click(); }
  });
  // The XML block is refreshed with the sources and left alone while the operator is working in it.
  let xmlConfig = null;
  let xmlManualChosen = false;
  function drawXml() {
    if (!xmlConfig) return;
    $('xmlBlock').innerHTML = renderXmlBlock(xmlView(xmlConfig, { manualChosen: xmlManualChosen }));
  }
  async function refreshXml() {
    try {
      const { status, body } = await call({ path: '/api/config/xml' });
      if (status !== 200) return;
      xmlConfig = body;
      if (!$('xmlBlock').contains(document.activeElement)) drawXml();
    } catch { /* retried at the next tick */ }
  }
  async function changeXml(req) {
    const error = $('xmlError');
    try {
      const { status, body } = await call(req);
      const result = xmlResultView(status, body);
      error.textContent = result.error ?? '';
      error.classList.toggle('hidden', result.ok);
      if (result.ok) xmlManualChosen = false;
    } catch (e) {
      error.textContent = `Request failed: ${e.message}`;
      error.classList.remove('hidden');
    }
    await refreshXml();
    drawXml();
    pollSources();
  }
  $('xmlBlock').addEventListener('change', (event) => {
    const radio = event.target;
    if (!(radio instanceof HTMLInputElement) || radio.name !== 'xmlMode') return;
    if (radio.value === 'manual') { xmlManualChosen = true; drawXml(); $('xmlPathInput')?.focus(); return; }
    xmlManualChosen = false;
    changeXml(xmlModeRequest(radio.value));
  });
  $('xmlBlock').addEventListener('click', (event) => {
    if (!(event.target instanceof Element) || !event.target.closest('#xmlSetPath')) return;
    const path = $('xmlPathInput').value;
    const refused = xmlPathError(path);
    if (refused) { $('xmlError').textContent = refused; $('xmlError').classList.remove('hidden'); return; }
    changeXml(xmlManualRequest(path));
  });
  $('xmlBlock').addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target.id === 'xmlPathInput') { event.preventDefault(); $('xmlSetPath').click(); }
  });
  async function pollDiagnostics() {
    try {
      const { body } = await call({ path: '/api/diagnostics' });
      $('diagnostics').innerHTML = renderDiagnostics(body.diagnostics);
    } catch { /* retried at the next tick */ }
  }
  async function pollLogs() {
    try {
      const { body } = await call({ path: logsPath(200) });
      const box = $('logEntries');
      const stick = box.scrollTop + box.clientHeight >= box.scrollHeight - 8;
      box.innerHTML = renderLogs(body.lines, $('logSearch').value);
      if (stick) box.scrollTop = box.scrollHeight;
    } catch { /* retried at the next tick */ }
  }
  async function loadClients() {
    try {
      const { body } = await call({ path: '/api/clients' });
      clients = body.clients || [];
      $('clientsOnline').textContent = String(clients.filter((c) => c.online).length);
      $('clientsTotal').textContent = String(clients.length);
      $('noClients').classList.toggle('hidden', clients.length > 0);
      if (!window.getSelection().toString()) $('clientsGrid').innerHTML = clients.map(renderClientCard).join('');
    } catch { /* retried at the next tick */ }
  }

  $('rebaselineBtn').addEventListener('click', async () => {
    const option = scopes.find((o) => scopeValue(o.scope) === $('scopeSelect').value);
    if (!option || !window.confirm(`Re-baseline ${scopeLabel(option.scope)}? Retained upstream results of the scope are discarded and rebuilt from the XML snapshot.`)) return;
    const button = $('rebaselineBtn');
    rebaselining = true;
    button.disabled = true;
    try {
      const { status, body } = await call(rebaselineRequest(option.scope));
      toast(renderRebaselineResult(rebaselineView(status, body)), $('rebaselineResult'));
    } catch (e) {
      toast(renderRebaselineResult(rebaselineView(0, null)).replace('Unexpected response 0', `Request failed: ${escapeHtml(e.message)}`), $('rebaselineResult'));
    } finally { rebaselining = false; drawRebaselineBtn(); }
    pollSources();
    pollDiagnostics();
  });

  $('newEventForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const name = $('newEventName').value;
    const problem = newEventNameError(name);
    if (problem) { toast(renderRebaselineResult({ ok: false, title: problem, lines: [], note: '' }), $('newEventResult')); return; }
    if (!window.confirm(`Start a new event "${name.trim()}"? It opens a new, empty store; the current event stays on disk but is no longer served.`)) return;
    try {
      const { status, body } = await call(newEventRequest(name));
      const view = newEventView(status, body);
      toast(renderRebaselineResult(view), $('newEventResult'));
      if (view.ok) { $('newEventName').value = ''; await loadEvent(); }
    } catch (e) {
      toast(renderRebaselineResult({ ok: false, title: `Request failed: ${e.message}`, lines: [], note: '' }), $('newEventResult'));
    }
  });

  // rename: the edit button opens the field; Save, "Use the name from XML" and Cancel close it
  const closeEventNameForm = () => { $('eventNameForm').classList.add('hidden'); $('eventNameEdit').classList.remove('hidden'); };
  $('eventNameEdit').addEventListener('click', () => {
    $('eventNameInput').value = $('eventNameSource').textContent === '(manual)' ? $('eventName').textContent : '';
    $('eventNameForm').classList.remove('hidden');
    $('eventNameEdit').classList.add('hidden');
    $('eventNameInput').focus();
  });
  $('eventNameCancel').addEventListener('click', closeEventNameForm);
  async function sendEventName(req) {
    try {
      const { status, body } = await call(req);
      const view = eventNameView(status, body);
      toast(renderRebaselineResult(view), $('eventNameResult'));
      if (view.ok) { closeEventNameForm(); await loadEventName(); }
    } catch (e) {
      toast(renderRebaselineResult({ ok: false, title: `Request failed: ${e.message}`, lines: [], note: '' }), $('eventNameResult'));
    }
  }
  $('eventNameForm').addEventListener('submit', (event) => {
    event.preventDefault();
    const problem = eventNameError($('eventNameInput').value);
    if (problem) { toast(renderRebaselineResult({ ok: false, title: problem, lines: [], note: '' }), $('eventNameResult')); return; }
    sendEventName(eventNameRequest($('eventNameInput').value));
  });
  $('eventNameFromXml').addEventListener('click', () => sendEventName(eventNameClearRequest()));

  $('logSearch').addEventListener('input', pollLogs);

  // clients
  const dialog = $('clientModal');
  let assetChanges = {};
  // The zones of the dialog: an existing override shows its preview; Clear (nothing on this board) and Use default (the server-wide setting) show none.
  const showClientAsset = (key, value, change) => {
    const dataUri = value === 'none' ? null : value;
    if (value === 'none' && !change) change = { stored: 'none' };
    const img = $(`modal-${key}-preview`);
    if (dataUri) { img.src = dataUri; img.classList.remove('hidden'); } else { img.classList.add('hidden'); img.removeAttribute('src'); }
    $(`modal-${key}-placeholder`).classList.toggle('hidden', Boolean(dataUri));
    $(`modal-${key}-zone`).classList.toggle('has-file', Boolean(dataUri));
    const text = clientAssetText(change || (dataUri ? { dataUri, width: img.naturalWidth || null, height: img.naturalHeight || null } : undefined));
    $(`modal-${key}-info`).textContent = change || !dataUri ? text.text : '';
    $(`modal-${key}-info`).classList.toggle('text-warning', text.warning);
  };
  async function chooseClientAsset(key, file) {
    const refused = imageTypeError(file.type);
    if (refused) { clientError(refused); return; }
    try {
      const { dataUri, size } = await prepareAssetFile(key, file);
      const change = { dataUri, width: size.width, height: size.height };
      assetChanges = clientAssetChange(assetChanges, key, change);
      showClientAsset(key, dataUri, change);
      clientError('');
    } catch (e) { clientError(`Failed to prepare the image: ${e.message}`); }
  }
  for (const key of ASSET_KEYS) {
    const zone = $(`modal-${key}-zone`);
    const file = $(`modal-${key}-file`);
    zone.addEventListener('click', () => file.click());
    zone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } });
    file.addEventListener('click', (e) => e.stopPropagation());
    file.addEventListener('change', () => { if (file.files && file.files[0]) chooseClientAsset(key, file.files[0]); file.value = ''; });
    zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('drag-over'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('drag-over'));
    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      zone.classList.remove('drag-over');
      if (e.dataTransfer.files && e.dataTransfer.files[0]) chooseClientAsset(key, e.dataTransfer.files[0]);
    });
  }
  $('modalAssets').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const key = button.dataset.key;
    const change = button.dataset.action === 'client-asset-clear' ? { clear: true } : { useDefault: true };
    assetChanges = clientAssetChange(assetChanges, key, change);
    showClientAsset(key, null, change);
  });
  const clientError = (msg) => { $('modalError').textContent = msg; $('modalError').classList.toggle('hidden', !msg); };
  $('clientsGrid').addEventListener('click', async (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const key = button.dataset.key;
    if (button.dataset.action === 'refresh-client') {
      await call({ method: 'POST', path: `/api/clients/${encodeURIComponent(key)}/refresh`, body: { reason: 'Admin triggered refresh' } });
      return;
    }
    const client = clients.find((c) => (c.configKey || c.ip) === key);
    const cfg = (client && client.serverConfig) || {};
    editing = key;
    $('modalClientKey').textContent = key;
    $('modalLabel').value = (client && client.label) || '';
    $('modalClientId').value = cfg.clientId || '';
    $('modalType').value = cfg.type || '';
    $('modalDisplayRows').value = cfg.displayRows || '';
    $('modalCustomTitle').value = cfg.customTitle || '';
    $('modalScrollToFinished').checked = cfg.scrollToFinished !== false;
    $('modalBrowseAfterHighlight').checked = cfg.browseAfterHighlight === true;
    $('modalShowClub').checked = cfg.showClub === true;
    $('modalShowNation').checked = cfg.showNation === true;
    clientError('');
    assetChanges = {};
    for (const k of ASSET_KEYS) showClientAsset(k, cfg.assets && cfg.assets[k]);
    dialog.showModal();
  });
  $('refreshAll').addEventListener('click', () => call({ method: 'POST', path: '/api/broadcast/refresh', body: { reason: 'Admin triggered refresh' } }));
  $('modalClose').addEventListener('click', () => dialog.close());
  $('modalSave').addEventListener('click', async () => {
    const label = $('modalLabel').value.trim();
    const form = { type: $('modalType').value, displayRows: $('modalDisplayRows').value, customTitle: $('modalCustomTitle').value, clientId: $('modalClientId').value,
      scrollToFinished: $('modalScrollToFinished').checked, browseAfterHighlight: $('modalBrowseAfterHighlight').checked,
      showClub: $('modalShowClub').checked, showNation: $('modalShowNation').checked };
    try {
      const current = clients.find((c) => (c.configKey || c.ip) === editing);
      if (label && label !== ((current && current.label) || '')) {
        const r = await call({ method: 'PUT', path: `/api/clients/${encodeURIComponent(editing)}/label`, body: { label } });
        if (r.status !== 200) { clientError(clientErrorText(r.status, r.body)); return; }
      }
      const r = await call(clientConfigRequest(editing, form, assetChanges));
      if (r.status !== 200) { clientError(clientErrorText(r.status, r.body)); return; }
      toast(`<div class="alert alert-success">Config saved and pushed to ${escapeHtml(r.body && r.body.pushedToSessions !== undefined ? r.body.pushedToSessions : 0)} session(s)</div>`, $('clientsResult'));
      $('clientsResult').classList.remove('hidden');
      dialog.close();
      loadClients();
    } catch (e) { clientError(`Failed: ${e.message}`); }
  });
  $('modalDelete').addEventListener('click', async () => {
    if (!window.confirm(`Delete the configuration of ${editing}?`)) return;
    const r = await call({ method: 'DELETE', path: `/api/clients/${encodeURIComponent(editing)}` });
    if (r.status !== 200) { clientError(clientErrorText(r.status, r.body)); return; }
    dialog.close();
    loadClients();
  });


  // default assets
  const readAsDataUri = (blob) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read the file'));
    reader.readAsDataURL(blob);
  });
  const loadImage = (src) => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode the image'));
    img.src = src;
  });
  const assetResultBox = (res) => {
    const box = $('assetsResult');
    box.textContent = res.message;
    box.className = `alert ${res.ok ? 'alert-success' : 'alert-error'}`;
  };
  const showAsset = (key, dataUri, width, height) => {
    const img = $(`${key}Preview`);
    img.src = dataUri;
    img.classList.remove('hidden');
    $(`${key}Placeholder`).classList.add('hidden');
    $(`${key}Zone`).classList.add('has-file');
    const size = dataUriSizeText(dataUri, width, height);
    $(`${key}Info`).textContent = size.text;
    $(`${key}Info`).classList.toggle('text-warning', size.warning);
  };
  /** A key that is not set shows the default graphic as it appears on the boards; "none" shows an empty zone. */
  const showDefaultOrNone = (key, value) => {
    const view = assetView(key, value);
    const img = $(`${key}Preview`);
    if (view.src) { img.src = view.src; img.classList.remove('hidden'); } else { img.classList.add('hidden'); img.removeAttribute('src'); }
    $(`${key}Placeholder`).classList.toggle('hidden', Boolean(view.src));
    $(`${key}Zone`).classList.remove('has-file');
    $(`${key}Info`).textContent = view.text;
    $(`${key}Info`).classList.remove('text-warning');
  };
  async function loadAssets() {
    try {
      const { body } = await call(assetsLoadRequest());
      const assets = (body && body.assets) || {};
      for (const key of ASSET_KEYS) {
        if (!assets[key] || assets[key] === 'none') { showDefaultOrNone(key, assets[key]); continue; }
        const img = await loadImage(assets[key]).catch(() => null);
        showAsset(key, assets[key], img && !assets[key].startsWith('data:image/svg') ? img.naturalWidth : null, img ? img.naturalHeight : null);
      }
    } catch { /* the cards stay as they were */ }
  }
  /** Type check, scale-down and re-encoding shared by the default assets and the client overrides. */
  async function prepareAssetFile(key, file) {
    const format = outputFormat(file.type);
    let dataUri = await readAsDataUri(file);
    let size = { width: null, height: null };
    if (!format.keep) {
      const img = await loadImage(dataUri);
      size = targetSize(key, img.naturalWidth, img.naturalHeight);
      const canvas = document.createElement('canvas');
      canvas.width = size.width;
      canvas.height = size.height;
      canvas.getContext('2d').drawImage(img, 0, 0, size.width, size.height);
      dataUri = canvas.toDataURL(format.type, format.quality);
    }
    return { dataUri, size };
  }
  async function processAssetFile(key, file) {
    const refused = imageTypeError(file.type);
    if (refused) { assetResultBox({ ok: false, message: refused }); return; }
    try {
      const { dataUri, size } = await prepareAssetFile(key, file);
      const { status, body } = await call(assetSaveRequest(key, dataUri));
      const res = assetResult('save', key, status, body, size);
      assetResultBox(res);
      if (res.ok) showAsset(key, dataUri, size.width, size.height);
    } catch (e) {
      assetResultBox({ ok: false, message: `Failed to save: ${e.message}` });
    }
  }
  async function loadAssetFromUrl(key) {
    const input = $(`${key}UrlInput`);
    const problem = assetUrlError(input.value);
    if (problem) { assetResultBox({ ok: false, message: problem }); return; }
    try {
      const response = await fetch(input.value.trim());
      if (!response.ok) throw new Error(`Failed to fetch image: ${response.status}`);
      const blob = await response.blob();
      if (imageTypeError(blob.type)) throw new Error('URL does not point to an image');
      input.value = '';
      await processAssetFile(key, new File([blob], 'image', { type: blob.type }));
    } catch (e) {
      assetResultBox({ ok: false, message: `Failed to load URL: ${e.message}` });
    }
  }
  async function clearAsset(key) {
    try {
      const { status, body } = await call(assetClearRequest(key));
      const res = assetResult('clear', key, status, body);
      assetResultBox(res);
      if (res.ok) showDefaultOrNone(key, 'none');
    } catch (e) {
      assetResultBox({ ok: false, message: `Failed to clear: ${e.message}` });
    }
  }
  async function useDefaultAsset(key) {
    try {
      const { status, body } = await call(assetDefaultRequest(key));
      const res = assetResult('default', key, status, body);
      assetResultBox(res);
      if (res.ok) showDefaultOrNone(key, null);
    } catch (e) {
      assetResultBox({ ok: false, message: `Failed to restore the default: ${e.message}` });
    }
  }
  for (const key of ASSET_KEYS) {
    const zone = $(`${key}Zone`);
    const file = $(`${key}File`);
    zone.addEventListener('click', () => file.click());
    zone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } });
    file.addEventListener('click', (e) => e.stopPropagation());
    file.addEventListener('change', () => { if (file.files && file.files[0]) processAssetFile(key, file.files[0]); file.value = ''; });
    zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('drag-over'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('drag-over'));
    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      zone.classList.remove('drag-over');
      if (e.dataTransfer.files && e.dataTransfer.files[0]) processAssetFile(key, e.dataTransfer.files[0]);
    });
    $(`${key}Preview`).addEventListener('click', (e) => {
      if (!previewEnlarges(key, new URL($(`${key}Preview`).src, location.href).pathname)) return;
      e.stopPropagation();
      $('assetLightboxTitle').textContent = assetLabel(key);
      $('assetLightboxImg').src = $(`${key}Preview`).src;
      $('assetLightbox').showModal();
    });
  }
  // Paste goes to the document, not to the focused zone (a non-editable element), so route it by focus, as the legacy page did.
  document.addEventListener('paste', (e) => {
    const key = ASSET_KEYS.find((k) => document.activeElement === $(`${k}Zone`));
    if (!key) return;
    const item = [...(e.clipboardData ? e.clipboardData.items : [])].find((i) => i.type.startsWith('image/'));
    const blob = item && item.getAsFile();
    if (blob) { e.preventDefault(); processAssetFile(key, blob); }
  });
  $('assetsGrid').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    if (button.dataset.action === 'asset-load') loadAssetFromUrl(button.dataset.key);
    else if (button.dataset.action === 'asset-clear') clearAsset(button.dataset.key);
    else if (button.dataset.action === 'asset-default') useDefaultAsset(button.dataset.key);
  });
  $('assetLightboxClose').addEventListener('click', () => $('assetLightbox').close());
  $('assetLightbox').addEventListener('click', (e) => { if (e.target === $('assetLightbox')) $('assetLightbox').close(); });

  let ticks = 0;
  const tick = () => {
    if (ticks++ % EVENT_EVERY_TICKS === 0) loadEvent().catch(() => undefined); // retried at its next turn
    pollSources(); pollDiagnostics(); pollLogs(); loadClients();
  };
  loadAssets();
  tick();
  setInterval(tick, POLL_MS);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startPage);
  else startPage();
}
