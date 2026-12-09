/**
 * Typed errors for the documents module.
 *
 * Every user-facing failure must be an Error with:
 *   - `code`    machine readable enum (see codes below)
 *   - `message` Chinese, directly displayable in the UI
 *   - optional `meta` payload for the host (e.g. isScanned)
 *
 * Codes:
 *   EXTRACT_UNSUPPORTED   file type not supported / .doc needs saving as .docx
 *   EXTRACT_EMPTY         nothing readable extracted (scanned PDF, image)
 *   EXTRACT_CORRUPT       file container is broken (bad zip / bad pdf)
 *   EXTRACT_ENCRYPTED     password protected / DRM protected
 *   EXTRACT_EMPTY_FILE    zero byte upload
 *   RESUME_FORMAT_UNSUPPORTED  writeResume got an unknown target format
 *   DOCX_WRITE_FAILED     docx package could not be produced/written
 *   PDF_RENDER_UNAVAILABLE  no Edge/Chrome installed
 *   PDF_RENDER_FAILED       browser exited non-zero / could not spawn
 *   PDF_RENDER_TIMEOUT      browser exceeded the 90s budget
 *   PDF_RENDER_EMPTY        browser produced no / an invalid PDF
 *   PDF_RENDER_INVALID      bad input to renderHtmlToPdf
 */

/**
 * @param {string} code
 * @param {string} message Chinese message shown to the user.
 * @param {object} [extra] extra enumerable fields (meta, cause, ...).
 * @returns {Error & { code: string, meta?: any }}
 */
export function documentError(code, message, extra) {
  const err = new Error(message);
  err.name = 'DocumentError';
  err.code = code;
  if (extra && typeof extra === 'object') Object.assign(err, extra);
  return err;
}

/**
 * True when `err` is one of our typed document errors.
 * @param {unknown} err
 */
export function isDocumentError(err) {
  return Boolean(err && typeof err === 'object' && typeof /** @type {any} */ (err).code === 'string' &&
    /** @type {any} */ (err).name === 'DocumentError');
}
