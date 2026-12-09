    /* ========================================================================
     * 面板：简历导入 / 岗位链接 / 面试轮次
     * ====================================================================== */

    /** 面板通用加载态：标题 + 说明 + 骨架。 */
    function PanelLoading(props) {
      const t = (props && props.t) || fallbackT;
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 9, color: 'rgba(244,221,170,.9)', fontSize: 13 } },
          h('span', { style: { width: 8, height: 8, borderRadius: 99, background: '#f4ddaa', animation: 'ir-pulse 1.4s ease-in-out infinite' } }),
          h('span', null, (props && props.title) || t('skeleton.loading')),
        ),
        props && props.hint ? h('p', { className: 'ir-note' }, props.hint) : null,
        h(Shimmer, { lines: props && props.lines ? props.lines : 4 }),
      );
    }

    /**
     * 长任务进度卡：显示“正在做什么 + 已完成/总数 + 已用时间”。
     * 数据来自宿主 state.task（出题 / 简历优化都会实时写盘），所以刷新页面也不会丢进度。
     */
    function TaskProgress(props) {
      const t = (props && props.t) || fallbackT;
      const task = props && props.task ? props.task : null;
      const [now, setNow] = React.useState(Date.now());

      React.useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
      }, []);

      if (!task) {
        return h('div', { style: { marginTop: 16 } },
          h(PanelLoading, {
            t: t,
            title: (props && props.placeholder) || t('task.working'),
            hint: props && props.hint,
            lines: 4,
          }));
      }

      const total = Math.max(0, toInt(task.total, 0));
      const done = Math.max(0, toInt(task.done, 0));
      const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
      const startedAt = toInt(task.startedAt, 0);
      const elapsed = startedAt > 0 ? Math.max(0, Math.round((now - startedAt) / 1000)) : 0;
      const clock = String(Math.floor(elapsed / 60)) + ':' + String(elapsed % 60).padStart(2, '0');

      return h('div', { className: 'ir-task' },
        h('div', { className: 'ir-taskTop' },
          h('span', { className: 'ir-taskDot' }),
          h('span', { className: 'ir-taskTitle' }, String(task.message || t('task.working'))),
          h('span', { className: 'ir-taskClock' }, h(IrIcon, { name: 'clock', size: 11 }), ' ' + clock),
        ),
        h('div', { className: 'ir-taskBar' },
          h('div', { className: 'ir-taskFill', style: { width: Math.max(4, pct) + '%' } })),
        h('div', { className: 'ir-taskMeta' },
          h('span', null, total > 0
            ? interpolate(t('task.progress'), { done: done, total: total })
            : t('task.preparing')),
          task.heading ? h('span', null, '· ' + String(task.heading)) : null,
        ),
        props && props.children ? props.children : null,
      );
    }

    function PanelHeadBlock(props) {
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 16 } },
        h('h3', { style: { margin: 0, fontSize: 14.5, fontWeight: 600, letterSpacing: '.04em', color: '#efe7d6' } }, (props && props.title) || ''),
        props && props.caption ? h('p', { className: 'ir-note' }, props.caption) : null,
      );
    }

    function isCompletedBridgeCapture(capture) {
      return Boolean(capture && typeof capture.id === 'string' && capture.id
        && capture.completedAt !== null && capture.completedAt !== undefined);
    }

    /** 简历导入面板。 */
    function ResumePanel(props) {
      const t = props.t || fallbackT;
      const state = props.state || {};
      const resume = state.resume || null;
      const busy = props.store && props.store.busy === 'resume';
      const [over, setOver] = React.useState(false);
      const [showPreview, setShowPreview] = React.useState(false);
      const [localMeta, setLocalMeta] = React.useState(null);

      /**
       * 选择简历文件。已有简历时先回退 resume（清空旧简历/岗位/轮次/作答/报告）。
       *
       * 文件输入框是**临时创建、挂在 body 上**的：input 一旦放在房间的 React 树里，
       * 选中文件后 busy 状态会让它被卸载，部分 Chromium/Electron 版本会在原生对话框
       * 收尾时卡住整个渲染进程。用独立 input 后，对话框生命周期与 React 无关。
       */
      function openPicker() {
        if (busy) return;
        diag('resume.pick start hasResume=' + (resume ? '1' : '0'));
        const actions = props.actions || {};
        const pre = resume && actions.resetStep ? actions.resetStep('resume') : Promise.resolve(null);
        Promise.resolve(pre).then((result) => {
          // 回退失败时保持原状（错误已走通知），不要用旧状态去覆盖。
          if (resume && actions.resetStep && !result) return;
          if (typeof document === 'undefined') return;
          const input = document.createElement('input');
          input.type = 'file';
          input.accept = '.pdf,.doc,.docx,.txt,.md';
          input.style.position = 'fixed';
          input.style.left = '-10000px';
          input.style.top = '0';
          input.style.opacity = '0';
          input.setAttribute('aria-hidden', 'true');
          function cleanup() {
            if (input.parentNode) input.parentNode.removeChild(input);
          }
          input.addEventListener('change', function () {
            const files = input.files;
            diag('resume.pick chosen count=' + (files ? files.length : 0));
            cleanup();
            acceptFiles(files);
          });
          document.body.appendChild(input);
          diag('resume.pick click');
          try { input.click(); } catch (err) { cleanup(); }
        }).catch(() => { /* 回退失败会走顶部通知，不再弹选择框 */ });
      }

      function acceptFiles(files) {
        const file = files && files[0];
        if (!file || busy) return;
        diag('resume.accept name=' + file.name + ' size=' + file.size);
        setLocalMeta({ name: file.name, size: file.size, ext: fileExt(file.name) });
        setShowPreview(false);
        if (props.actions && props.actions.uploadResume) props.actions.uploadResume(file);
      }

      function acceptFiles(files) {
        const file = files && files[0];
        if (!file || busy) return;
        setLocalMeta({ name: file.name, size: file.size, ext: fileExt(file.name) });
        setShowPreview(false);
        if (props.actions && props.actions.uploadResume) props.actions.uploadResume(file);
      }

      function onDrop(event) {
        event.preventDefault();
        setOver(false);
        if (event.dataTransfer && event.dataTransfer.files) acceptFiles(event.dataTransfer.files);
      }

      const dropZone = h('div', {
        className: 'ir-drop',
        role: 'button',
        tabIndex: busy ? -1 : 0,
        'data-over': over ? '1' : '0',
        'data-busy': busy ? '1' : '0',
        'aria-label': t('resume.drop'),
        onClick: openPicker,
        onKeyDown: (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            openPicker();
          }
        },
        onDragOver: (event) => {
          event.preventDefault();
          if (!over) setOver(true);
        },
        onDragEnter: (event) => {
          event.preventDefault();
          if (!over) setOver(true);
        },
        onDragLeave: () => setOver(false),
        onDrop: onDrop,
      },
        h('span', { className: 'ir-dropIcon' }, h(IrIcon, { name: 'upload', size: 32, strokeWidth: 1.3 })),
        h('span', { className: 'ir-dropTitle' }, over ? t('resume.dropActive') : t('resume.drop')),
        h('span', { className: 'ir-dropSub' }, t('resume.accept')),
        h('span', { className: 'ir-dropSub', style: { opacity: .72 } }, t('resume.dragHint')),
      );

      if (busy) {
        const percent = typeof props.store.uploadPercent === 'number' ? props.store.uploadPercent : 0;
        const title = percent > 0 && percent < 100
          ? t('resume.uploading') + ' ' + percent + '%'
          : t('resume.parsing');
        return h('div', null,
          h(PanelHeadBlock, { title: t('resume.title'), caption: t('resume.caption') }),
          h('div', { style: { marginBottom: 14 } }, dropZone),
          h(PanelLoading, { t: t, title: title, hint: t('resume.parsingHint'), lines: 5 }),
        );
      }

      if (!resume) {
        return h('div', null,
          h(PanelHeadBlock, { title: t('resume.title'), caption: t('resume.caption') }),
          dropZone,
          props.notice ? h('p', { className: 'ir-note', style: { marginTop: 12 } }, props.notice) : null,
        );
      }

      const chars = toInt(resume.chars, 0);
      const text = typeof resume.text === 'string' ? resume.text : '';
      const meta = localMeta && localMeta.name === resume.name ? localMeta : null;
      const rows = [
        { key: 'name', label: t('resume.name'), value: resume.name || '—' },
        { key: 'size', label: t('resume.size'), value: meta && meta.size ? fmtBytes(meta.size) : '—' },
        { key: 'chars', label: t('resume.chars'), value: interpolate(t('resume.charsValue'), { count: chars }) },
        { key: 'path', label: t('resume.path'), value: resume.path || '—' },
      ];

      return h('div', null,
        h(PanelHeadBlock, { title: t('resume.title'), caption: t('resume.caption') }),
        h('div', { className: 'ir-file' },
          h('span', { className: 'ir-fileIcon' }, (fileExt(resume.name) || 'doc').toUpperCase().slice(0, 4)),
          h('div', { className: 'ir-fileBody' },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
              h('span', { className: 'ir-fileName' }, resume.name || t('common.empty')),
              h('span', { className: 'ir-tag ir-tag--green' }, h(IrIcon, { name: 'check', size: 10 }), t('resume.imported')),
            ),
            h('div', { className: 'ir-fileMeta' },
              ...rows.map((row) => h('span', { key: row.key, style: { display: 'inline-flex', gap: 5, alignItems: 'baseline' } },
                h('span', { style: { opacity: .62 } }, row.label),
                h('span', { style: { color: '#e9e1cf' } }, row.value),
              )),
            ),
            h('div', { className: 'ir-filePath' }, resume.path || ''),
          ),
        ),
        h('div', { className: 'ir-btnRow', style: { marginTop: 14 } },
          h('button', { type: 'button', className: 'ir-btn ir-btn--sm', onClick: openPicker },
            h(IrIcon, { name: 'upload', size: 13 }), t('resume.replace')),
          h('button', {
            type: 'button',
            className: 'ir-btn ir-btn--sm ir-btn--ghost',
            onClick: () => setShowPreview((v) => !v),
          }, h(IrIcon, { name: 'resume', size: 13 }), showPreview ? t('resume.collapse') : t('resume.preview')),
        ),
        showPreview && text
          ? h('div', { className: 'ir-preview', style: { maxHeight: 360 } }, text)
          : null,
        !text ? h('p', { className: 'ir-note', style: { marginTop: 12 } }, t('error.EMPTY_TEXT')) : null,
      );
    }

    /** 岗位链接面板。 */
    function JobPanel(props) {
      const t = props.t || fallbackT;
      const rawStore = props.store || {};
      const sessionId = String(props.sessionId || rawStore.sessionId || '');
      const store = sessionScopedStore(rawStore, sessionId, rawStore.cwd || '');
      const state = matchesSession(rawStore, sessionId, rawStore.cwd || '') ? (props.state || {}) : {};
      const job = state.job || null;
      const analysis = (job && job.analysis) || null;
      const busy = store.busy === 'job';
      const jobError = store.stepErrors && store.stepErrors.job ? store.stepErrors.job : null;
      const [authPlatform, setAuthPlatform] = React.useState('none');
      const [url, setUrl] = React.useState(job && job.url ? String(job.url) : '');
      const [text, setText] = React.useState(job && job.jdText ? String(job.jdText) : '');
      const [showFocus, setShowFocus] = React.useState(false);
      const [pasteOpen, setPasteOpen] = React.useState(false);
      const [pasteText, setPasteText] = React.useState('');
      const [pasteHint, setPasteHint] = React.useState('');
      const submittedRef = React.useRef(false);
      const resetting = false;
      const cwd = String(rawStore.cwd || '');
      const [bridgeStatus, setBridgeStatus] = React.useState(null);
      const [bridgeInfo, setBridgeInfo] = React.useState(null);
      const [bridgeBusy, setBridgeBusy] = React.useState(false);
      const [bridgeMessage, setBridgeMessage] = React.useState('');
      const [bridgeError, setBridgeError] = React.useState('');
      const [bridgeCopied, setBridgeCopied] = React.useState(false);
      const bridgeScopeRef = React.useRef({ sessionId: sessionId, cwd: cwd });
      const lastCaptureIdRef = React.useRef('');

      // 粘贴的 JD 分析成功后自动收起弹窗。
      React.useEffect(() => {
        if (!pasteOpen || !submittedRef.current) return;
        if (busy || jobError || !analysis) return;
        submittedRef.current = false;
        setPasteOpen(false);
        setPasteText('');
      }, [pasteOpen, busy, jobError, analysis]);

      React.useEffect(() => {
        let active = true;
        const previous = bridgeScopeRef.current;
        const changed = previous.sessionId !== sessionId || previous.cwd !== cwd;
        if (changed && previous.sessionId && props.actions?.browserBridgeRevoke) {
          props.actions.browserBridgeRevoke(previous.sessionId, previous.cwd).catch(() => {});
          setBridgeStatus(null);
          setBridgeInfo(null);
          setBridgeMessage('');
          setBridgeError('');
          lastCaptureIdRef.current = '';
        }
        bridgeScopeRef.current = { sessionId: sessionId, cwd: cwd };
        const actions = props.actions || {};
        if (!sessionId || !actions.browserBridgeStatus) return () => { active = false; };
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        actions.browserBridgeStatus(sessionId, cwd, controller?.signal).then((status) => {
          if (active && status) setBridgeStatus(status);
        }).catch(() => {});
        return () => {
          active = false;
          try { controller?.abort(); } catch { /* ignore */ }
        };
      }, [sessionId, cwd, props.actions]);

      React.useEffect(() => {
        const actions = props.actions || {};
        if (!bridgeStatus || !(bridgeStatus.pending || bridgeStatus.paired || bridgeStatus.capturing) || !actions.browserBridgeStatus) return undefined;
        let active = true;
        let timer = null;
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        const poll = async () => {
          try {
            const status = await actions.browserBridgeStatus(sessionId, cwd, controller?.signal);
            if (!active || !status) return;
            const capture = status.latestCapture;
            if (isCompletedBridgeCapture(capture) && capture.id !== lastCaptureIdRef.current) {
              lastCaptureIdRef.current = capture.id;
              const refreshed = await actions.refresh();
              const freshState = refreshed?.state || refreshed?.data?.state || null;
              if (freshState?.job) {
                setUrl(String(freshState.job.url || ''));
                setText(String(freshState.job.jdText || ''));
              }
              if (capture.ok) {
                setBridgeMessage(t('job.bridgeImported'));
                setBridgeError('');
              } else {
                setBridgeError(capture.message || t('job.bridgeFailed'));
                setBridgeMessage('');
              }
            }
            if ((bridgeStatus.pending || bridgeStatus.paired || bridgeStatus.capturing)
              && !status.pending && !status.paired && !status.capturing && !status.latestCapture) {
              setBridgeMessage(t('job.bridgeExpired'));
            }
            setBridgeStatus(status);
            if (!status.pending && bridgeInfo) setBridgeInfo(null);
            if (status.pending || status.paired || status.capturing) timer = setTimeout(poll, 1200);
          } catch {
            if (active && (bridgeStatus.pending || bridgeStatus.paired || bridgeStatus.capturing)) timer = setTimeout(poll, 3000);
          }
        };
        timer = setTimeout(poll, 1200);
        return () => {
          active = false;
          if (timer !== null) clearTimeout(timer);
          try { controller?.abort(); } catch { /* ignore */ }
        };
      }, [bridgeStatus?.pending, bridgeStatus?.paired, bridgeStatus?.capturing, bridgeInfo?.expiresAt, sessionId, cwd, props.actions, t]);

      /**
       * Host 会在新岗位分析成功后一次性替换旧岗位与后续结果；失败时保留原进度。
       */
      function runAnalyze(payload) {
        const actions = props.actions || {};
        if (!actions.analyzeJob) return Promise.resolve(null);
        return actions.analyzeJob(payload);
      }

      function analyze() {
        if (busy || resetting) return;
        runAnalyze({ url: url, text: text });
      }

      function openPaste() {
        setPasteHint('');
        setPasteOpen(true);
      }

      function closeDialog() {
        if (props.actions && props.actions.dismissStepError) props.actions.dismissStepError('job');
        setPasteOpen(false);
        setPasteHint('');
      }

      function submitPaste() {
        const value = pasteText.trim();
        if (!value) {
          setPasteHint(t('job.pasteEmpty'));
          return;
        }
        setPasteHint('');
        submittedRef.current = true;
        runAnalyze({ text: value });
      }

      function retryFetch() {
        if (!job || !job.url) return;
        setPasteHint('');
        submittedRef.current = false;
        runAnalyze({ url: job.url });
      }

      async function createBridgePairing() {
        if (bridgeBusy || !props.actions?.browserBridgePairing) return;
        const platform = authPlatform === 'liepin' ? 'liepin' : 'boss';
        setBridgeBusy(true);
        setBridgeError('');
        setBridgeMessage('');
        setBridgeCopied(false);
        try {
          const result = await props.actions.browserBridgePairing(platform);
          if (!result?.code || !result?.origin || !Number.isFinite(Number(result.expiresAt))) throw new Error(t('job.bridgePairFail'));
          const info = {
            code: String(result.code),
            origin: String(result.origin),
            platform: result.platform === 'liepin' ? 'liepin' : platform,
            expiresAt: Number(result.expiresAt),
          };
          setBridgeInfo(info);
          setBridgeStatus({ pending: true, paired: false, capturing: false, platform: info.platform, pendingExpiresAt: info.expiresAt, latestCapture: null });
          setBridgeMessage('');
        } catch (error) {
          setBridgeError(error?.message || t('job.bridgePairFail'));
        } finally {
          setBridgeBusy(false);
        }
      }

      async function copyBridgeInfo() {
        if (!bridgeInfo) return;
        const value = JSON.stringify({ origin: bridgeInfo.origin, code: bridgeInfo.code, platform: bridgeInfo.platform });
        try {
          const clipboard = typeof globalThis !== 'undefined' ? globalThis.navigator?.clipboard : null;
          if (!clipboard?.writeText) throw new Error('clipboard unavailable');
          await clipboard.writeText(value);
          setBridgeCopied(true);
        } catch {
          setBridgeError(t('job.bridgeCopyManual'));
        }
      }

      async function revokeBridge() {
        if (!props.actions?.browserBridgeRevoke) return;
        setBridgeBusy(true);
        setBridgeError('');
        try {
          await props.actions.browserBridgeRevoke(sessionId, cwd);
          setBridgeInfo(null);
          setBridgeStatus(null);
          setBridgeMessage(t('job.bridgeDisconnected'));
          lastCaptureIdRef.current = '';
        } catch (error) {
          setBridgeError(error?.message || t('job.bridgeRevokeFail'));
        } finally {
          setBridgeBusy(false);
        }
      }

      const platformLoginUrl = authPlatform === 'boss'
        ? 'https://www.zhipin.com/web/user/?ka=header-login'
        : authPlatform === 'liepin'
          ? 'https://www.liepin.com/'
          : '';
      const bridgePairValue = bridgeInfo
        ? JSON.stringify({ origin: bridgeInfo.origin, code: bridgeInfo.code, platform: bridgeInfo.platform })
        : '';
      const bridgePlatformName = (authPlatform === 'liepin' ? '猎聘' : 'BOSS直聘');
      const bridgePanel = authPlatform === 'boss' || authPlatform === 'liepin' ? h('div', { className: 'ir-card', style: { marginBottom: 14, padding: '10px 12px' } },
        h('div', { className: 'ir-label' }, t('job.bridgeTitle')),
        h('p', { className: 'ir-note', style: { marginTop: 6 } }, interpolate(t('job.bridgePlatform'), { platform: bridgePlatformName })),
        h('p', { className: 'ir-note', style: { marginTop: 4 } }, t('job.bridgeInfo')),
        h('div', { className: 'ir-btnRow', style: { marginTop: 8 } },
          h('button', {
            type: 'button',
            className: 'ir-btn ir-btn--sm ir-btn--ghost',
            disabled: bridgeBusy || busy || resetting || bridgeStatus?.capturing,
            onClick: createBridgePairing,
          }, bridgeBusy ? t('job.bridgeWorking') : t('job.bridgePair')),
          bridgeStatus?.paired || bridgeStatus?.capturing || bridgeStatus?.pending
            ? h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--sm ir-btn--ghost',
              disabled: bridgeBusy || bridgeStatus?.capturing,
              onClick: revokeBridge,
            }, t('job.bridgeDisconnect'))
            : null,
        ),
        bridgeInfo
          ? h('div', { className: 'ir-field', style: { marginTop: 8 } },
            h('label', { className: 'ir-label', htmlFor: 'ir-job-bridge-info' }, t('job.bridgePairData')),
            h('textarea', { id: 'ir-job-bridge-info', className: 'ir-textarea', rows: 2, readOnly: true, value: bridgePairValue }),
            h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--sm ir-btn--ghost',
              onClick: copyBridgeInfo,
            }, bridgeCopied ? t('job.bridgeCopied') : t('job.bridgeCopy')),
          )
          : null,
        bridgeStatus?.pending ? h('p', { className: 'ir-note' }, t('job.bridgeWaiting')) : null,
        bridgeStatus?.paired ? h('p', { className: 'ir-note' }, t('job.bridgeConnected')) : null,
        bridgeStatus?.capturing ? h('p', { className: 'ir-note' }, t('job.bridgeCapturing')) : null,
        bridgeMessage ? h('p', { className: 'ir-note', role: 'status' }, bridgeMessage) : null,
        bridgeError ? h('p', { className: 'ir-note', role: 'alert', style: { color: 'var(--ir-danger, #ef6d7a)' } }, bridgeError) : null,
      ) : null;

      const form = h('div', null,
        h('div', { className: 'ir-field' },
          h('label', { className: 'ir-label', htmlFor: 'ir-job-platform' },
            h(IrIcon, { name: 'link', size: 12 }),
            h('span', null, t('job.platformLabel')),
          ),
          h('select', {
            id: 'ir-job-platform',
            className: 'ir-input',
            value: authPlatform,
            disabled: busy || resetting,
            'aria-describedby': platformLoginUrl ? 'ir-job-platform-help' : undefined,
            onChange: (event) => {
              const nextPlatform = event.target.value;
              if (bridgeStatus?.capturing) {
                // 正在分析时不让切换，避免把扩展提交的 JD 写到错误平台的面板上。
                setBridgeMessage(t('job.bridgeCapturing'));
                return;
              }
              if (bridgeStatus?.paired || bridgeStatus?.pending || bridgeInfo) {
                // 配对码与平台绑定：切换平台时作废旧配对，避免旧平台令牌继续可用。
                if (props.actions?.browserBridgeRevoke) props.actions.browserBridgeRevoke(sessionId, cwd).catch(() => {});
              }
              setAuthPlatform(nextPlatform);
              setBridgeInfo(null);
              setBridgeStatus(null);
              setBridgeError('');
              setBridgeMessage('');
              setBridgeCopied(false);
            },
          },
            h('option', { value: 'none' }, t('job.platformNone')),
            h('option', { value: 'boss' }, t('job.platformBoss')),
            h('option', { value: 'liepin' }, t('job.platformLiepin')),
          ),
        ),
        platformLoginUrl
          ? h('div', { className: 'ir-card', style: { marginBottom: 14, padding: '10px 12px' } },
            h('a', {
              className: 'ir-btn ir-btn--sm ir-btn--ghost',
              href: platformLoginUrl,
              target: '_blank',
              rel: 'noopener noreferrer',
            }, h(IrIcon, { name: 'link', size: 12 }), t('job.openLogin')),
            h('p', { id: 'ir-job-platform-help', className: 'ir-note', style: { marginTop: 8 } }, t('job.loginInfo')),
          )
          : null,
        bridgePanel,
        h(ExtensionCard, { t: t, store: props.store, actions: props.actions }),
        h('div', { className: 'ir-field' },
          h('label', { className: 'ir-label', htmlFor: 'ir-job-url' },
            h(IrIcon, { name: 'link', size: 12 }),
            h('span', null, t('job.urlLabel')),
            h('span', { className: 'ir-labelHint' }, t('common.optional')),
          ),
          h('input', {
            id: 'ir-job-url',
            className: 'ir-input',
            type: 'url',
            inputMode: 'url',
            placeholder: t('job.urlPlaceholder'),
            value: url,
            disabled: busy || resetting,
            onChange: (event) => setUrl(event.target.value),
          }),
        ),
        h('div', { className: 'ir-field' },
          h('label', { className: 'ir-label', htmlFor: 'ir-job-text' },
            h(IrIcon, { name: 'resume', size: 12 }),
            h('span', null, t('job.textLabel')),
          ),
          h('textarea', {
            id: 'ir-job-text',
            className: 'ir-textarea',
            placeholder: t('job.textPlaceholder'),
            value: text,
            disabled: busy || resetting,
            onChange: (event) => setText(event.target.value),
          }),
        ),
        h('div', { className: 'ir-btnRow' },
          h('button', {
            type: 'button',
            className: 'ir-btn ir-btn--gold',
            disabled: busy || resetting || (!url.trim() && !text.trim()),
            onClick: analyze,
          },
            h(IrIcon, { name: 'spark', size: 13 }),
            busy || resetting ? t('job.analyzing') : (analysis ? t('job.reanalyze') : t('job.analyze'))),
          h('span', { className: 'ir-note' }, t('job.caption')),
        ),
        busy
          ? h(TaskProgress, {
            t: t,
            task: state.task && state.task.kind === 'job' ? state.task : null,
            placeholder: t('job.analyzing'),
            hint: t('job.analyzingHint'),
          })
          : null,
      );

      const resultCard = analysis ? h('div', { style: { marginTop: 18 } },
        h(SectionHead, null, t('job.result')),
        h('div', { className: 'ir-card' },
          h('div', { className: 'ir-grid2', style: { marginBottom: 8 } },
            h(Kv, { label: t('job.company'), value: analysis.company, emptyText: t('common.none') }),
            h(Kv, { label: t('job.role'), value: analysis.role, emptyText: t('common.none') }),
            h(Kv, { label: t('job.seniority'), value: analysis.seniority, emptyText: t('common.none') }),
            h(Kv, { label: t('job.domain'), value: analysis.domain, emptyText: t('common.none') }),
          ),
          asArray(analysis.keywords).length
            ? h('div', { style: { marginTop: 10 } },
              h('div', { className: 'ir-label', style: { marginBottom: 6 } }, t('job.keywords')),
              h('div', { className: 'ir-tags' }, asArray(analysis.keywords).map((word, i) => h(Tag, { key: 'k' + i, tone: 'gold' }, String(word)))),
            )
            : null,
          asArray(analysis.mustHave).length
            ? h('div', { style: { marginTop: 12 } },
              h('div', { className: 'ir-label', style: { marginBottom: 6 } }, t('job.must')),
              h('ul', { className: 'ir-list' }, asArray(analysis.mustHave).map((item, i) => h('li', { key: 'm' + i, className: 'ir-li' }, String(item)))),
            )
            : null,
          asArray(analysis.niceToHave).length
            ? h('div', { style: { marginTop: 12 } },
              h('div', { className: 'ir-label', style: { marginBottom: 6 } }, t('job.nice')),
              h('div', { className: 'ir-tags' }, asArray(analysis.niceToHave).map((item, i) => h(Tag, { key: 'n' + i }, String(item)))),
            )
            : null,
          h('div', { style: { marginTop: 12 } },
            h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--sm ir-btn--ghost',
              onClick: () => setShowFocus((v) => !v),
            }, h(IrIcon, { name: 'layers', size: 12 }), t('job.roundFocus'), h('span', { style: { fontSize: 10, marginLeft: 2 } }, showFocus ? '▾' : '▸')),
            showFocus
              ? h('div', { className: 'ir-grid3', style: { marginTop: 10 } },
                [1, 2, 3].map((n) => h('div', { key: 'rf' + n, className: 'ir-card', style: { padding: '10px 12px' } },
                  h('div', { className: 'ir-label', style: { marginBottom: 6 } }, interpolate(t('job.roundN'), { n: n })),
                  asArray(analysis.roundFocus && analysis.roundFocus[String(n)]).length
                    ? h('ul', { className: 'ir-list' }, asArray(analysis.roundFocus[String(n)]).map((item, i) => h('li', { key: i, className: 'ir-li', style: { fontSize: 11.5 } }, String(item))))
                    : h('p', { className: 'ir-note' }, t('common.none')),
                )),
              )
              : null,
          ),
        ),
      ) : null;

      // 抓取失败（或用户主动粘贴）时，在面板内弹窗里补 JD 文本，而不是顶部横幅。
      const dialog = (jobError || pasteOpen) ? h(Modal, {
        t: t,
        icon: 'link',
        title: t('job.fallbackTitle'),
        subtitle: t('job.fallbackHint'),
        onClose: busy ? null : closeDialog,
      },
        jobError ? h('p', { className: 'ir-modalText' }, jobError.message) : null,
        jobError && jobError.code
          ? h('div', { className: 'ir-modalMeta' },
            h('span', { className: 'ir-modalMetaLabel' }, t('error.codeLabel')),
            h('code', { className: 'ir-modalCode' }, jobError.code))
          : null,
        h('div', { className: 'ir-field', style: { marginTop: 12 } },
          h('label', { className: 'ir-label', htmlFor: 'ir-job-paste' },
            h(IrIcon, { name: 'resume', size: 12 }),
            h('span', null, t('job.pasteLabel')),
          ),
          h('textarea', {
            id: 'ir-job-paste',
            className: 'ir-textarea ir-textarea--tall',
            placeholder: t('job.pastePlaceholder'),
            value: pasteText,
            disabled: busy,
            onChange: (event) => setPasteText(event.target.value),
          }),
        ),
        pasteHint ? h('p', { className: 'ir-note', style: { color: '#f0b8b3' } }, pasteHint) : null,
        h('div', { className: 'ir-modalFoot' },
          h('button', {
            type: 'button',
            className: 'ir-btn ir-btn--gold ir-btn--sm',
            disabled: busy || !pasteText.trim(),
            onClick: submitPaste,
          },
            h(IrIcon, { name: 'spark', size: 12 }),
            busy ? t('job.analyzing') : t('job.pasteSubmit')),
          job && job.url
            ? h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--sm ir-btn--ghost',
              disabled: busy,
              onClick: retryFetch,
            }, h(IrIcon, { name: 'link', size: 12 }), t('job.retryFetch'))
            : null,
          busy ? null : h('button', {
            type: 'button',
            className: 'ir-btn ir-btn--sm ir-btn--ghost',
            onClick: closeDialog,
          }, t('common.close')),
        ),
      ) : null;

      const manualPrompt = job && !analysis && !busy && !jobError ? h('div', { className: 'ir-card', style: { marginBottom: 14 } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 10 } },
          h(IrIcon, { name: 'spark', size: 15 }),
          h('div', { className: 'ir-fill' },
            h('div', { className: 'ir-h3', style: { margin: 0 } }, t('job.manualTitle')),
            h('p', { className: 'ir-note', style: { margin: '4px 0 0' } }, t('job.manualHint')),
          ),
          h('button', { type: 'button', className: 'ir-btn ir-btn--sm', onClick: openPaste },
            h(IrIcon, { name: 'resume', size: 12 }), t('job.manualAction')),
        ),
      ) : null;

      return h('div', null,
        h(PanelHeadBlock, { title: t('job.title'), caption: t('job.caption') }),
        manualPrompt,
        form,
        resultCard,
        dialog,
      );
    }

    const ROUND_DEFS = [
      { n: 1, name: 'rounds.r1Name', desc: 'rounds.r1Desc', focus: 'rounds.defaultFocus1' },
      { n: 2, name: 'rounds.r2Name', desc: 'rounds.r2Desc', focus: 'rounds.defaultFocus2' },
      { n: 3, name: 'rounds.r3Name', desc: 'rounds.r3Desc', focus: 'rounds.defaultFocus3' },
    ];

    function roundFocusList(analysis, n, t) {
      const list = asArray(analysis && analysis.roundFocus ? analysis.roundFocus[String(n)] : null).map(String).filter(Boolean);
      if (list.length) return list;
      return [t('rounds.defaultFocus' + n)];
    }

    /**
     * 插件设置卡片：参考答案上限 / 候选人画像字数。
     *
     * 这两项决定“一道题的参考答案写多长、画像写多细”，是用户装完插件最常想调的东西，
     * 所以放进界面而不是让他去改 profile 的 cordis.patch.yml（除了 DSH 不支持写回的情况）。
     */
    /**
     * 浏览器扩展卡片：插件装在别人电脑上时，扩展目录埋在 node_modules 深处，
     * 用户找不到也就没法"加载已解压的扩展程序"。这里给两条出口：
     * 下载 zip（解压即用），或复制到会话目录并把绝对路径显示出来。
     */
    function ExtensionCard(props) {
      const t = props.t || fallbackT;
      const store = props.store || {};
      const actions = props.actions || {};
      const busy = store.busy === 'extension';
      const [result, setResult] = React.useState(null);
      const [copied, setCopied] = React.useState(false);
      // defaultOpen 只给截图/演示场景用，正常使用默认收起。
      const [open, setOpen] = React.useState(Boolean(props.defaultOpen));

      /** base64 → 字节，用于在浏览器里直接触发下载。 */
      function base64ToBytes(text) {
        const binary = typeof atob === 'function' ? atob(text) : '';
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
        return bytes;
      }

      function saveZip(payload) {
        try {
          const blob = new Blob([base64ToBytes(String(payload.zipBase64 || ''))], { type: 'application/zip' });
          const url = URL.createObjectURL(blob);
          const anchor = document.createElement('a');
          anchor.href = url;
          anchor.download = String(payload.zipName || 'interview-room-extension.zip');
          document.body.appendChild(anchor);
          anchor.click();
          document.body.removeChild(anchor);
          setTimeout(() => URL.revokeObjectURL(url), 10000);
        } catch (err) {
          /* 下载失败不影响已经落盘的目录，路径仍然可用 */
        }
      }

      function run(download) {
        if (busy || !actions.exportExtension) return;
        actions.exportExtension().then((payload) => {
          if (!payload) return;
          setResult(payload);
          setCopied(false);
          if (download) saveZip(payload);
        });
      }

      function copyPath() {
        const value = result && result.path ? String(result.path) : '';
        if (!value) return;
        try {
          navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch (err) {
          /* 剪贴板不可用时用户仍可手动选中 */
        }
      }

      const pathText = result && result.path ? String(result.path) : '';
      const fileCount = result && Array.isArray(result.files) ? result.files.length : 0;

      return h('div', { className: 'ir-card', style: { marginTop: 14, padding: '10px 12px' } },
        h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 } },
          h('span', { className: 'ir-cardTitle', style: { margin: 0 } },
            h(IrIcon, { name: 'link', size: 13 }), t('extension.title')),
          h('button', {
            type: 'button',
            className: 'ir-btn ir-btn--sm ir-btn--ghost',
            onClick: () => setOpen((prev) => !prev),
          }, h(IrIcon, { name: 'chevronDown', size: 12, style: { transform: open ? 'rotate(180deg)' : 'none' } }),
            open ? t('extension.hide') : t('extension.show')),
        ),
        open
          ? h('div', { style: { marginTop: 10 } },
            h('p', { className: 'ir-note' }, t('extension.hint')),
            h('div', { className: 'ir-btnRow', style: { marginTop: 10 } },
              h('button', {
                type: 'button',
                className: 'ir-btn ir-btn--sm ir-btn--gold',
                disabled: busy,
                onClick: () => run(true),
              }, h(IrIcon, { name: 'download', size: 12 }), busy ? t('extension.working') : t('extension.download')),
              h('button', {
                type: 'button',
                className: 'ir-btn ir-btn--sm',
                disabled: busy,
                onClick: () => run(false),
              }, h(IrIcon, { name: 'archive', size: 12 }), t('extension.export')),
            ),
            pathText
              ? h('div', { style: { marginTop: 10 } },
                h('div', { className: 'ir-note' }, t('extension.pathLabel') + '（' + fileCount + ' 个文件）'),
                h('code', {
                  style: {
                    display: 'block',
                    marginTop: 4,
                    padding: '6px 8px',
                    borderRadius: 6,
                    background: 'var(--dsw-alias-bg-sunken, rgba(127,127,127,0.12))',
                    fontSize: 12,
                    wordBreak: 'break-all',
                    userSelect: 'all',
                  },
                }, pathText),
                h('div', { className: 'ir-btnRow', style: { marginTop: 8 } },
                  h('button', {
                    type: 'button',
                    className: 'ir-btn ir-btn--sm ir-btn--ghost',
                    onClick: copyPath,
                  }, copied ? t('extension.copied') : t('extension.copy')),
                  h('span', { className: 'ir-note' }, t('extension.loadHint')),
                ),
              )
              : null,
          )
          : null,
      );
    }

    function RoomSettingsCard(props) {
      const t = props.t || fallbackT;
      const store = props.store || {};
      const actions = props.actions || {};
      const current = store.settings || null;
      const configurable = !!(current && current.configurable);
      const [reference, setReference] = React.useState(current ? current.referenceMaxChars : 600);
      const [profileChars, setProfileChars] = React.useState(current ? current.profileChars : 2000);
      const [result, setResult] = React.useState(null);
      const [open, setOpen] = React.useState(Boolean(props.defaultOpen));
      const busy = store.busy === 'settings-save';

      // 宿主回传新的生效值（含别的窗口改的）时同步输入框。
      React.useEffect(() => {
        if (!current) return;
        setReference(current.referenceMaxChars);
        setProfileChars(current.profileChars);
      }, [current && current.referenceMaxChars, current && current.profileChars]);

      if (!current) return null;
      const dirty = toInt(reference, 0) !== current.referenceMaxChars || toInt(profileChars, 0) !== current.profileChars;

      function save() {
        setResult(null);
        const task = actions.saveSettings
          ? actions.saveSettings({ referenceMaxChars: toInt(reference, 600), profileChars: toInt(profileChars, 2000) })
          : Promise.resolve({ ok: false, message: '' });
        task.then((out) => setResult(out || null));
      }

      return h('div', { className: 'ir-card', style: { marginTop: 14, padding: '10px 12px' } },
        h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 } },
          h('span', { className: 'ir-cardTitle', style: { margin: 0 } },
            h(IrIcon, { name: 'sliders', size: 13 }), t('rounds.settingsTitle')),
          configurable ? null : h('span', { className: 'ir-tag' }, t('rounds.settingsReadonly')),
          h('button', {
            type: 'button',
            className: 'ir-btn ir-btn--sm ir-btn--ghost',
            onClick: () => setOpen((prev) => !prev),
          }, h(IrIcon, { name: 'chevronDown', size: 12, style: { transform: open ? 'rotate(180deg)' : 'none' } }),
            open ? t('rounds.settingsHide') : t('rounds.settingsShow')),
        ),
        open
          ? h('div', { style: { marginTop: 10 } },
            h('div', { className: 'ir-field' },
              h('label', { className: 'ir-label' }, t('rounds.settingsReference')),
              h('input', {
                className: 'ir-input',
                type: 'number',
                min: 200,
                max: 2000,
                step: 100,
                value: String(reference),
                disabled: !configurable || busy,
                onChange: (event) => setReference(clamp(toInt(event.target.value, 600), 200, 2000)),
              }),
              h('p', { className: 'ir-note', style: { marginTop: 4 } }, t('rounds.settingsReferenceHint')),
            ),
            h('div', { className: 'ir-field', style: { marginTop: 10 } },
              h('label', { className: 'ir-label' }, t('rounds.settingsProfile')),
              h('input', {
                className: 'ir-input',
                type: 'number',
                min: 600,
                max: 4000,
                step: 200,
                value: String(profileChars),
                disabled: !configurable || busy,
                onChange: (event) => setProfileChars(clamp(toInt(event.target.value, 2000), 600, 4000)),
              }),
              h('p', { className: 'ir-note', style: { marginTop: 4 } }, t('rounds.settingsProfileHint')),
            ),
            h('div', { className: 'ir-btnRow', style: { marginTop: 12 } },
              h('button', {
                type: 'button',
                className: 'ir-btn ir-btn--sm',
                disabled: !configurable || busy || !dirty,
                onClick: save,
              }, h(IrIcon, { name: 'check', size: 12 }), busy ? t('rounds.settingsSaving') : t('rounds.settingsSave')),
              h('span', { className: 'ir-note' },
                !configurable
                  ? t('rounds.settingsReadonly')
                  : (result && result.message ? result.message : t('rounds.settingsRestartHint'))),
            ),
          )
          : null,
      );
    }

    /** 面试轮次面板：选题 → 生成题目 → 全部/Top N → 开始面试。 */
    function RoundsPanel(props) {      const t = props.t || fallbackT;
      const state = props.state || {};
      const analysis = state.job && state.job.analysis ? state.job.analysis : null;
      const plan = state.plan || null;
      const questions = asArray(plan && plan.questions);
      const total = questions.length;
      const maxSelectable = plan && plan.maxSelectable ? Math.max(1, toInt(plan.maxSelectable, total || 1)) : Math.max(1, total || 1);
      const busyPlan = props.store && props.store.busy === 'plan';
      const busyStart = props.store && props.store.busy === 'start';
      const busyReset = props.store && props.store.busy === 'reset-step';
      // /plan 回传的 modelUsed：让用户核对切换模型后是否真的换了出题模型。
      const planModel = props.store && props.store.planModel ? props.store.planModel : null;
      const planModelText = planModel
        ? [planModel.provider, planModel.model].filter(Boolean).join(' / ')
        : '';

      const initialRounds = asArray(state.rounds).length ? asArray(state.rounds).map((n) => toInt(n, 0)) : [];
      const [selected, setSelected] = React.useState(initialRounds);
      const [mode, setMode] = React.useState(plan && plan.mode === 'top' ? 'top' : 'all');
      const [topN, setTopN] = React.useState(Math.min(3, Math.max(1, total || 3)));
      /** 生成前设置的题量：null = 全部（按职级/JD 自动算，上限 20）。 */
      const [planCount, setPlanCount] = React.useState(plan && Number.isFinite(plan.top) && plan.top > 0 ? plan.top : null);
      const [showPoints, setShowPoints] = React.useState(false);
      const [showProfile, setShowProfile] = React.useState(false);
      // 候选人画像：出题前通读整份简历生成，卡片可展开查看全文。
      const profile = state.resumeProfile && typeof state.resumeProfile.text === 'string' ? state.resumeProfile : null;

      // 每次都按最新的 state.rounds 同步勾选：回退/还原/换档后不保留上一次的选择。
      React.useEffect(() => {
        setSelected(asArray(state.rounds).map((n) => toInt(n, 0)).filter((n) => n > 0));
      }, [state.rounds]);

      React.useEffect(() => {
        if (total > 0) setTopN((prev) => Math.min(Math.max(prev, 1), maxSelectable));
      }, [total, maxSelectable]);

      function toggleRound(n) {
        setSelected((prev) => {
          const exists = prev.indexOf(n) >= 0;
          const next = exists ? prev.filter((x) => x !== n) : prev.concat([n]).sort();
          return next;
        });
      }

      /**
       * 生成题目。统一走 regeneratePlan：先回退 rounds（清题目/作答/报告/优化稿），
       * 再保存轮次并重新出题；首次生成时回退是空操作，行为一致。
       */
      function generate() {
        if (busyPlan || busyReset) return;
        if (!selected.length) return;
        if (planCount !== null && planCount < selected.length) return;
        const actions = props.actions || {};
        const run = actions.regeneratePlan || actions.generatePlan;
        if (run) run(selected, planCount);
      }

      /** 生成过程中“停止并直接面试”：先打断出题，再用已生成的题进入面试。 */
      function stopAndStart() {
        const actions = props.actions || {};
        const stopped = typeof actions.stopPlan === 'function' ? actions.stopPlan() : Promise.resolve(null);
        Promise.resolve(stopped).catch(() => null).then(() => {
          if (typeof actions.startInterview !== 'function') return null;
          return actions.startInterview({ mode: 'all', rounds: selected });
        }).then((envelope) => {
          if (envelope && typeof props.onEnterInterview === 'function') props.onEnterInterview();
        }).catch(() => { /* 失败由通知条/步骤弹窗提示 */ });
      }

      function startInterview() {
        if (busyStart) return;
        const payload = mode === 'top'
          ? { mode: 'top', n: clamp(topN, 1, maxSelectable), rounds: selected }
          : { mode: 'all', rounds: selected };
        if (props.actions && props.actions.startInterview) {
          Promise.resolve(props.actions.startInterview(payload)).then((envelope) => {
            if (envelope && typeof props.onEnterInterview === 'function') props.onEnterInterview();
          });
        }
      }

      const cards = ROUND_DEFS.map((def) => {
        const on = selected.indexOf(def.n) >= 0;
        const focus = roundFocusList(analysis, def.n, t).slice(0, 4);
        return h('button', {
          key: 'r' + def.n,
          type: 'button',
          className: 'ir-roundCard',
          'data-on': on ? '1' : '0',
          'aria-pressed': on ? 'true' : 'false',
          onClick: () => toggleRound(def.n),
        },
          h('span', { className: 'ir-roundTop' },
            h('span', { className: 'ir-roundNum' }, String(def.n)),
            h('span', { className: 'ir-roundName' }, t(def.name)),
            h('span', { className: 'ir-roundCheck' }, on ? '✓' : ''),
          ),
          h('span', { className: 'ir-roundDesc' }, t(def.desc)),
          h('span', { className: 'ir-focusList' },
            focus.map((item, i) => h('span', { key: i, className: 'ir-tag' }, String(item))),
          ),
        );
      });

      const planBlock = plan && total ? h('div', { style: { marginTop: 20 } },
        h(SectionHead, null, t('rounds.planTitle')),
        planModelText
          ? h('div', { className: 'ir-btnRow', style: { marginBottom: 10 } },
            h('span', { className: 'ir-tag ir-tag--gold' },
              h(IrIcon, { name: 'cpu', size: 10 }),
              interpolate(t('rounds.planModel'), { model: planModelText })),
          )
          : null,
        h('div', { className: 'ir-planTotal', style: { marginBottom: 12 } },
          h('span', { className: 'ir-big' }, String(total)),
          h('span', { style: { fontSize: 12, color: '#d8d2c4' } }, interpolate(t('rounds.planTotal'), { count: total })),
          h('span', { className: 'ir-note', style: { marginLeft: 'auto' } }, t('rounds.planHint')),
        ),
        h('div', { className: 'ir-btnRow', style: { marginBottom: 10 } },
          h('button', {
            type: 'button',
            className: 'ir-btn ir-btn--sm ir-btn--ghost',
            onClick: () => setShowPoints((v) => !v),
          }, h(IrIcon, { name: 'layers', size: 12 }), t(showPoints ? 'rounds.collapse' : 'rounds.expand')),
        ),
        h('div', { style: { maxHeight: 330, overflowY: 'auto', paddingRight: 4 } },
          questions.map((question, index) => h('div', { key: question.id || 'q' + index, className: 'ir-qRow' },
            h('span', { className: 'ir-qRank' }, String(index + 1)),
            h('div', { className: 'ir-qMain' },
              h('p', { className: 'ir-qText' }, String(question.question || '')),
              h('div', { className: 'ir-qMeta' },
                h('span', { className: 'ir-badge ir-badge--gold' }, interpolate(t('interview.roundBadge'), { n: question.round || 1 })),
                question.category ? h('span', { className: 'ir-badge' }, String(question.category)) : null,
                h('span', null, t('rounds.relevance')),
                h(Meter, { value: toInt(question.relevance, 0) }),
              ),
              showPoints && asArray(question.points).length
                ? h('div', { className: 'ir-tags', style: { marginTop: 4 } },
                  asArray(question.points).map((point, i) => h(Tag, { key: i }, String(point))))
                : null,
            ),
          )),
        ),
        h('div', { className: 'ir-card', style: { marginTop: 14 } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' } },
            h('span', { className: 'ir-seg' },
              h('button', {
                type: 'button',
                className: 'ir-segBtn',
                'data-on': mode === 'all' ? '1' : '0',
                onClick: () => setMode('all'),
              }, t('rounds.modeAll')),
              h('button', {
                type: 'button',
                className: 'ir-segBtn',
                'data-on': mode === 'top' ? '1' : '0',
                onClick: () => setMode('top'),
              }, t('rounds.modeTop')),
            ),
            h('span', { className: 'ir-spacer' }),
            h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--gold',
              disabled: busyStart,
              onClick: startInterview,
            }, h(IrIcon, { name: 'play', size: 12 }), busyStart ? t('rounds.starting') : t('rounds.start')),
          ),
          mode === 'top'
            ? h('div', { className: 'ir-sliderRow' },
              h('span', { className: 'ir-note', style: { flex: 'none' } }, interpolate(t('rounds.topN'), { n: clamp(topN, 1, maxSelectable) })),
              h('input', {
                className: 'ir-slider',
                type: 'range',
                min: 1,
                max: maxSelectable,
                value: clamp(topN, 1, maxSelectable),
                'aria-label': t('rounds.modeTop'),
                onChange: (event) => setTopN(clamp(toInt(event.target.value, 1), 1, maxSelectable)),
                style: { background: 'linear-gradient(90deg,#d9b26a ' + Math.round(((clamp(topN, 1, maxSelectable) - 1) / Math.max(1, maxSelectable - 1)) * 100) + '%,rgba(235,214,176,.16) 0%)' },
              }),
              h('span', { className: 'ir-sliderVal' }, String(clamp(topN, 1, maxSelectable)) + ' / ' + String(total)),
            )
            : null,
        ),
      ) : null;

      const activeBlock = state.active && asArray(state.active.questionIds).length
        ? h('div', { className: 'ir-card', style: { marginTop: 14, borderColor: 'rgba(217,178,106,.36)' } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' } },
            h('span', { className: 'ir-live', 'data-live': '1' }, h('span', { className: 'ir-liveDot' }), t('rounds.start')),
            h('span', { className: 'ir-note' }, interpolate(t('rounds.planTotal'), { count: asArray(state.active.questionIds).length })),
            h('span', { className: 'ir-spacer' }),
            h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--sm ir-btn--gold',
              onClick: () => { if (typeof props.onEnterInterview === 'function') props.onEnterInterview(); },
            }, h(IrIcon, { name: 'play', size: 11 }), t('interview.next')),
          ),
        )
        : null;

      const profileBlock = profile
        ? h('div', { className: 'ir-card', style: { marginBottom: 14, padding: '10px 12px' } },
          h('div', { className: 'ir-btnRow', style: { justifyContent: 'space-between', alignItems: 'center' } },
            h('span', { className: 'ir-tag ir-tag--gold' },
              h(IrIcon, { name: 'user', size: 10 }),
              interpolate(t('rounds.profileTitle'), { chars: toInt(profile.chars, 0) || (profile.text || '').length })),
            h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--sm ir-btn--ghost',
              onClick: () => setShowProfile((value) => !value),
            }, h(IrIcon, { name: 'layers', size: 12 }), t(showProfile ? 'rounds.collapse' : 'rounds.expand')),
          ),
          h('div', { className: 'ir-note', style: { marginTop: 6 } },
            profile.fallback ? t('rounds.profileFallback') : t('rounds.profileHint')),
          showProfile
            ? h('div', {
              style: {
                marginTop: 8,
                maxHeight: 260,
                overflowY: 'auto',
                whiteSpace: 'pre-wrap',
                fontSize: 12,
                lineHeight: 1.7,
                color: 'var(--ir-ink)',
                padding: '8px 10px',
                borderRadius: 8,
                border: '1px solid var(--ir-line-soft)',
              },
            }, profile.text)
            : null,
        )
        : null;

      return h('div', null,
        h(PanelHeadBlock, { title: t('rounds.title'), caption: t('rounds.caption') }),
        profileBlock,
        asArray(state.rounds).length ? h('div', { style: { marginBottom: 10 } },
          h('span', { className: 'ir-tag ir-tag--gold' }, interpolate(t('rounds.selected'), { count: asArray(state.rounds).length })),
        ) : null,
        h('div', { className: 'ir-grid3' }, cards),
        /* 生成前设置题量：全部（自动）或指定 N 题；指定时会严格按 N 生成，省时间也省次数。 */
        h('div', { className: 'ir-card', style: { marginTop: 14, padding: '10px 12px' } },
          h('div', { className: 'ir-btnRow', style: { alignItems: 'center', flexWrap: 'wrap' } },
            h('span', { className: 'ir-note', style: { flex: 'none' } }, t('rounds.planCountLabel')),
            h('span', { className: 'ir-seg' },
              h('button', {
                type: 'button',
                className: 'ir-segBtn',
                'data-on': planCount === null ? '1' : '0',
                disabled: busyPlan,
                onClick: () => setPlanCount(null),
              }, t('rounds.planCountAll')),
              h('button', {
                type: 'button',
                className: 'ir-segBtn',
                'data-on': planCount !== null ? '1' : '0',
                disabled: busyPlan,
                onClick: () => setPlanCount((prev) => prev ?? Math.max(1, selected.length || 1)),
              }, t('rounds.planCountTop')),
            ),
            planCount !== null
              ? h('input', {
                className: 'ir-input',
                type: 'number',
                min: 1,
                max: 20,
                value: String(planCount),
                disabled: busyPlan,
                style: { width: 72, flex: 'none', padding: '6px 8px', textAlign: 'center' },
                'aria-label': t('rounds.planCountTop'),
                onChange: (event) => setPlanCount(clamp(toInt(event.target.value, 1), 1, 20)),
              })
              : null,
            planCount !== null
              ? h('span', { className: 'ir-note', style: { flex: 'none' } }, interpolate(t('rounds.planCountHint'), { max: 20 }))
              : null,
          ),
          planCount !== null && planCount < selected.length
            ? h('p', { className: 'ir-note', style: { color: '#f0b8b3', margin: '8px 0 0' } },
              interpolate(t('rounds.planCountTooSmall'), { rounds: selected.length }))
            : null,
        ),
        h('div', { className: 'ir-btnRow', style: { marginTop: 14 } },
          h('button', {
            type: 'button',
            className: 'ir-btn ir-btn--gold',
            disabled: busyPlan || busyReset || !selected.length || (planCount !== null && planCount < selected.length),
            onClick: generate,
          }, h(IrIcon, { name: 'spark', size: 13 }),
            busyPlan ? t('rounds.generating') : (total ? t('rounds.regenerate') : t('rounds.generate'))),
          h('span', { className: 'ir-note' }, !selected.length ? t('rounds.needOne') : t('rounds.generatingHint')),
        ),
        busyPlan
          ? h(TaskProgress, {
            t: t,
            task: state.task && state.task.kind === 'plan' ? state.task : null,
            placeholder: t('rounds.generating'),
            hint: t('rounds.generatingHint'),
          })
          : null,
        busyPlan
          ? h('div', { className: 'ir-btnRow', style: { marginTop: 10 } },
            h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--sm ir-btn--ghost',
              onClick: stopAndStart,
            }, h(IrIcon, { name: 'stop', size: 12 }), t('rounds.stopAndStart')),
            h('span', { className: 'ir-note' }, t('rounds.stopHint')),
          )
          : null,
        h(RoomSettingsCard, { t: t, store: props.store, actions: props.actions }),
        activeBlock,
        planBlock,
        !plan && !busyPlan
          ? h('div', { style: { marginTop: 18 } },
            h(EmptyState, { t: t, icon: 'layers', title: t('rounds.missing'), text: t('rounds.missingHint') }))
          : null,
      );
    }