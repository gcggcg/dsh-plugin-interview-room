    /* ========================================================================
     * 全屏房间
     * ====================================================================== */

    const PANEL_KEYS = ['resume', 'job', 'rounds', 'interview', 'report', 'optimize'];

    /* 主题偏好存在浏览器本地：默认深色，用户切到浅色后下次打开仍保持。 */
    const THEME_KEY = 'interview-room.theme';

    function readStoredTheme() {
      try {
        const value = window.localStorage.getItem(THEME_KEY);
        if (value === 'light' || value === 'dark') return value;
      } catch { /* 隐私模式下 localStorage 可能不可用 */ }
      return 'dark';
    }

    function storeTheme(theme) {
      try {
        window.localStorage.setItem(THEME_KEY, theme);
      } catch { /* 存不了也不影响当前会话 */ }
    }

    /**
     * 归档抽屉：列表 → 详情。详情里能回看岗位/简历/轮次/答题/评分/优化，
     * 并能直接下载当时生成的报告文件。
     */
    function ArchiveDrawer(props) {
      const t = props.t || fallbackT;
      const actions = props.actions || {};
      const store = props.store || {};
      const [detail, setDetail] = React.useState(null);
      const [detailLoading, setDetailLoading] = React.useState(false);
      const [detailError, setDetailError] = React.useState('');
      /* 删除是破坏性操作：先点删除键，再在列表上方二次确认。 */
      const [pendingDelete, setPendingDelete] = React.useState(null);
      const [deleting, setDeleting] = React.useState(false);

      const loadList = React.useCallback(() => {
        if (typeof actions.loadArchives === 'function') actions.loadArchives();
      }, [actions]);

      React.useEffect(() => { loadList(); }, [loadList]);

      const archives = asArray(store.archives);
      const creating = store.busy === 'archive';
      const listLoading = store.busy === 'archives' && !archives.length;
      const listError = store.archivesError ? String(store.archivesError) : '';

      /** 二次确认后真正删除：成功则关掉确认条，并同步刷新列表/详情。 */
      function confirmDelete() {
        if (!pendingDelete || typeof actions.removeArchive !== 'function') return;
        const target = pendingDelete;
        setDeleting(true);
        Promise.resolve(actions.removeArchive(target.id)).then((ok) => {
          setDeleting(false);
          if (!ok) return;
          setPendingDelete(null);
          if (detail && detail.id === target.id) setDetail(null);
          loadList();
        }).catch(() => setDeleting(false));
      }

      function openDetail(item) {
        if (!item) return;
        setDetailLoading(true);
        setDetailError('');
        const request = typeof actions.fetchArchive === 'function' ? actions.fetchArchive(item.id) : Promise.resolve(null);
        Promise.resolve(request).then((data) => {
          if (!data) {
            setDetailError(t('archive.error'));
            setDetailLoading(false);
            return;
          }
          setDetail(data);
          setDetailLoading(false);
        }).catch((err) => {
          setDetailError(errorInfo(err).message);
          setDetailLoading(false);
        });
      }

      let body;
      if (detail) {
        const reportFiles = pickArtifactFiles(detail.state && detail.state.report, detail.files);
        const meta = [
          [t('archive.job'), detail.jobTitle || '—'],
          [t('archive.resume'), detail.resumeName || '—'],
          [t('archive.rounds'), asArray(detail.state && detail.state.rounds).join(' / ') || '—'],
          [t('archive.answered'), (toInt(detail.answered, 0)) + ' / ' + (toInt(detail.questions, 0))],
          [t('archive.createdAt'), detail.createdAt ? fmtDate(detail.createdAt) : '—'],
          [t('archive.stage'), detail.stage ? t('stage.' + detail.stage) : '—'],
        ];
        const downloadItems = [];
        if (reportFiles.md) downloadItems.push(['md', reportFiles.md]);
        if (reportFiles.html) downloadItems.push(['html', reportFiles.html]);
        if (reportFiles.pdf) downloadItems.push(['pdf', reportFiles.pdf]);
        const optimizedFile = detail.state && detail.state.optimized && detail.state.optimized.file;
        if (optimizedFile) downloadItems.push(['optimized', optimizedFile]);
        body = h('div', { className: 'ir-archiveDetail' },
          h('div', { className: 'ir-btnRow' },
            h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--sm ir-btn--ghost',
              onClick: () => { setDetail(null); setDetailError(''); },
            }, h(IrIcon, { name: 'chevron', size: 11, style: { transform: 'rotate(180deg)' } }), t('archive.back')),
            h('span', { className: 'ir-spacer' }),
            detail.overallScore !== undefined && detail.overallScore !== null
              ? h(Tag, { tone: 'gold' }, interpolate(t('archive.score'), { score: toInt(detail.overallScore, 0) }))
              : null,
          ),
          h('p', { className: 'ir-h3', style: { margin: '2px 0 0' } }, detail.name || detail.id || ''),
          h('div', { className: 'ir-archiveMetaGrid' },
            meta.map(([label, value]) => h('div', { className: 'ir-kv', key: label },
              h('span', null, label), h('strong', null, String(value))))),
          downloadItems.length
            ? h('div', { className: 'ir-archiveFoot' },
              downloadItems.map(([format, path]) => h('button', {
                key: format,
                type: 'button',
                className: 'ir-btn ir-btn--sm',
                onClick: () => { if (actions.openArtifact) actions.openArtifact(path); },
              }, h(IrIcon, { name: 'download', size: 11 }),
                format === 'optimized' ? t('archive.optimized') : format.toUpperCase())))
            : h('p', { className: 'ir-note' }, t('archive.noFiles')),
        );
      } else if (detailLoading) {
        body = h(PanelLoading, { t: t, title: t('archive.loading'), lines: 4 });
      } else if (detailError) {
        body = h('div', null,
          h(InlineBanner, { kind: 'error', text: detailError, onDismiss: null, t: t }),
          h('div', { className: 'ir-btnRow', style: { marginTop: 10 } },
            h('button', { type: 'button', className: 'ir-btn ir-btn--sm', onClick: loadList },
              h(IrIcon, { name: 'refresh', size: 11 }), t('common.retry'))),
        );
      } else {
        body = h('div', { className: 'ir-archiveDetail' },
          h('div', { className: 'ir-btnRow' },
            h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--sm ir-btn--gold',
              disabled: creating,
              onClick: () => {
                if (typeof actions.createArchive !== 'function') return;
                Promise.resolve(actions.createArchive()).then(() => loadList());
              },
            }, h(IrIcon, { name: creating ? 'refresh' : 'archive', size: 12 }),
              creating ? t('archive.creating') : t('archive.create')),
            h('span', { className: 'ir-spacer' }),
            h('button', { type: 'button', className: 'ir-btn ir-btn--sm ir-btn--ghost', onClick: loadList },
              h(IrIcon, { name: 'refresh', size: 11 }), t('common.refresh')),
          ),
          listError ? h(InlineBanner, { kind: 'error', text: listError, onDismiss: null, t: t }) : null,
          pendingDelete
            ? h('div', { className: 'ir-archiveConfirm' },
              h(IrIcon, { name: 'trash', size: 12 }),
              h('span', { className: 'ir-archiveConfirmText' },
                interpolate(t('archive.deleteConfirm'), { name: pendingDelete.name || pendingDelete.id || '' })),
              h('span', { className: 'ir-spacer' }),
              h('button', {
                type: 'button',
                className: 'ir-btn ir-btn--sm ir-btn--ghost',
                disabled: deleting,
                onClick: () => setPendingDelete(null),
              }, t('common.cancel')),
              h('button', {
                type: 'button',
                className: 'ir-btn ir-btn--sm ir-btn--danger',
                disabled: deleting,
                onClick: confirmDelete,
              }, h(IrIcon, { name: deleting ? 'refresh' : 'trash', size: 11 }),
                deleting ? t('archive.deleting') : t('archive.delete')))
            : null,
          listLoading
            ? h(PanelLoading, { t: t, title: t('archive.loading'), lines: 3 })
            : archives.length
              ? h('div', { className: 'ir-archiveList' },
                archives.map((item, index) => h('div', {
                  key: String(item.id || index),
                  className: 'ir-archiveRow',
                },
                  h('button', {
                    type: 'button',
                    className: 'ir-archiveItem',
                    onClick: () => openDetail(item),
                  },
                    h(IrIcon, { name: 'archive', size: 14 }),
                    h('span', { className: 'ir-archiveMain' },
                      h('span', { className: 'ir-archiveName' }, item.name || item.id || ''),
                      h('span', { className: 'ir-archiveMeta' },
                        [item.jobTitle || '', item.createdAt ? fmtDate(item.createdAt) : ''].filter(Boolean).join(' · '))),
                    h('span', { className: 'ir-archiveScore' },
                      item.overallScore !== undefined && item.overallScore !== null ? String(item.overallScore) : ''),
                    h(IrIcon, { name: 'chevron', size: 12 }),
                  ),
                  /* 单独一颗删除键，避免和“点开详情”的整卡点击互相干扰。 */
                  h('button', {
                    type: 'button',
                    className: 'ir-archiveDel',
                    title: t('archive.deleteHint'),
                    'aria-label': t('archive.deleteHint'),
                    disabled: deleting && pendingDelete && pendingDelete.id === item.id,
                    onClick: () => setPendingDelete(item),
                  }, h(IrIcon, { name: 'trash', size: 12 })),
                )))
              : h(EmptyState, { t: t, icon: 'archive', title: t('archive.empty'), text: t('archive.emptyHint') }),
        );
      }

      return h(Modal, {
        t: t,
        wide: true,
        icon: 'archive',
        title: t('archive.title'),
        subtitle: t('archive.caption'),
        onClose: props.onClose,
      }, body);
    }

    /**
     * 房间根组件。注册在 shell.overlay，常驻挂载；只有 bus.open 为真时才 portal
     * 到 document.body，关闭后彻底移除，不干扰宿主布局。
     */
    function InterviewRoom(props) {
      const t = pickT(props);
      const bus = useRoomBus();
      const sessionId = bus.sessionId || resolveSessionId(props) || '';
      const merged = React.useMemo(() => Object.assign({}, props, { sessionId: sessionId }), [props, sessionId]);
      const room = useInterviewRoom(merged);
      const rawStore = room.store;
      const sessionDataMatches = matchesSession(rawStore, sessionId, room.cwd);
      const store = sessionScopedStore(rawStore, sessionId, room.cwd);
      const actions = room.actions;

      const [panel, setPanel] = React.useState('resume');
      const [confirmRestore, setConfirmRestore] = React.useState(false);
      const [archiveOpen, setArchiveOpen] = React.useState(false);
      const [theme, setTheme] = React.useState(readStoredTheme);
      const toggleTheme = React.useCallback(() => {
        setTheme((prev) => {
          const next = prev === 'light' ? 'dark' : 'light';
          storeTheme(next);
          return next;
        });
      }, []);
      React.useEffect(() => {
        setConfirmRestore(false);
        setArchiveOpen(false);
      }, [sessionId, room.cwd]);
      const containerRef = React.useRef(null);
      const openedAt = React.useRef(0);

      const state = store.state;
      const active = state && state.active ? state.active : null;
      const stage = state && state.stage ? String(state.stage) : 'idle';
      const stageIndex = stageStepIndex(stage);
      const report = state && state.report ? state.report : null;
      const isLive = !!(active && !report);
      const now = useNow(1000);
      const elapsed = useElapsed(active && active.startedAt);

      const questionIds = asArray(active && active.questionIds);
      const answers = (state && state.answers) || {};
      let total = questionIds.length;
      if (!total) {
        const plan = state && state.plan ? state.plan : null;
        total = asArray(plan && plan.questions).length;
      }
      let answered = 0;
      questionIds.forEach((id) => {
        const answer = answers[String(id)];
        if (answer && nonEmpty(answer.text)) answered += 1;
      });

      React.useEffect(() => {
        roomBus.set({
          sessionId: sessionId,
          stage: stage,
          live: isLive,
          answered: answered,
          total: total,
        });
      }, [sessionId, stage, isLive, answered, total]);

      React.useEffect(() => {
        if (!bus.open) return;
        if (nonEmpty(bus.panel) && PANEL_KEYS.indexOf(bus.panel) >= 0) setPanel(bus.panel);
        if (!openedAt.current || Date.now() - openedAt.current > 1500) openedAt.current = Date.now();
      }, [bus.open, bus.requestAt]);

      React.useEffect(() => {
        if (bus.open) actions.refresh();
      }, [bus.open, actions]);

      // 打开房间时顺带拉一次可选模型（失败只记在 store.modelsError，由胶囊菜单展示）。
      React.useEffect(() => {
        if (!bus.open) return;
        if (typeof actions.loadModels === 'function') actions.loadModels();
      }, [bus.open, actions]);

      React.useEffect(() => {
        if (!bus.open) return undefined;
        const body = document.body;
        const previousOverflow = body.style.overflow;
        const previousPadding = body.style.paddingRight;
        const scrollbar = typeof window !== 'undefined' && window.innerWidth
          ? Math.max(0, window.innerWidth - (document.documentElement ? document.documentElement.clientWidth : 0))
          : 0;
        body.style.overflow = 'hidden';
        if (scrollbar > 0) body.style.paddingRight = scrollbar + 'px';
        return () => {
          body.style.overflow = previousOverflow;
          body.style.paddingRight = previousPadding;
        };
      }, [bus.open]);

      React.useEffect(() => {
        if (!bus.open) return undefined;
        const node = containerRef.current;
        const previous = typeof document !== 'undefined' ? document.activeElement : null;
        function onKeyDown(event) {
          if (!event) return;
          if (event.key === 'Escape') {
            if (event.stopPropagation) event.stopPropagation();
            if (event.preventDefault) event.preventDefault();
            close();
            return;
          }
          if (event.key !== 'Tab' || !node) return;
          const focusables = node.querySelectorAll(
            'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
          );
          if (!focusables.length) {
            if (event.preventDefault) event.preventDefault();
            if (node.focus) node.focus();
            return;
          }
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          const current = document.activeElement;
          if (!node.contains(current)) {
            if (event.preventDefault) event.preventDefault();
            if (first.focus) first.focus();
            return;
          }
          if (event.shiftKey && current === first) {
            if (event.preventDefault) event.preventDefault();
            if (last.focus) last.focus();
          } else if (!event.shiftKey && current === last) {
            if (event.preventDefault) event.preventDefault();
            if (first.focus) first.focus();
          }
        }
        document.addEventListener('keydown', onKeyDown, true);
        if (node && node.focus) {
          try { node.focus(); } catch (err) { /* 忽略聚焦失败 */ }
        }
        return () => {
          document.removeEventListener('keydown', onKeyDown, true);
          try {
            if (previous && previous.focus) previous.focus();
          } catch (err) { /* 忽略聚焦失败 */ }
        };
      }, [bus.open]);

      function close() {
        setConfirmRestore(false);
        setArchiveOpen(false);
        roomBus.set({ open: false });
      }

      function doRestore() {
        setConfirmRestore(false);
        setArchiveOpen(false);
        setPanel('resume');
        if (typeof actions.reset === 'function') actions.reset();
      }

      if (!bus.open) return null;

      // 完成态以数据为准：有对应产物即视为已完成，stage 只决定“当前步”高亮。
      const evidence = [
        !!(state && state.resume && (state.resume.name || state.resume.path)),
        !!(state && state.job && state.job.analysis),
        !!(asArray(state && state.rounds).length && state && state.plan && asArray(state.plan.questions).length),
        Object.keys(answers || {}).length > 0,
        !!(state && state.report),
        !!(state && state.optimized),
      ];
      const doneCount = evidence.filter(Boolean).length;
      const progressPct = Math.max(0, Math.min(100, Math.round((doneCount / STEP_KEYS.length) * 100)));

      const rail = h('nav', { className: 'ir-rail', 'aria-label': t('room.flow') },
        h('p', { className: 'ir-railTitle' }, t('room.flow')),
        STEP_KEYS.map((key, index) => {
          // 完成态只认产物，不认上一次的 stage：还原/步骤回退后不会再残留“已完成”。
          const done = !!evidence[index];
          const current = index === stageIndex;
          return h('button', {
            key: key,
            type: 'button',
            className: 'ir-step',
            'data-done': done ? '1' : '0',
            'data-current': current ? '1' : '0',
            'aria-current': current ? 'step' : undefined,
            onClick: () => setPanel(key),
          },
            h('span', { className: 'ir-stepNum' }, done ? h(IrIcon, { name: 'check', size: 11 }) : String(index + 1)),
            h('span', { className: 'ir-stepBody' },
              h('span', { className: 'ir-stepName' }, t('stage.' + key)),
              h('span', { className: 'ir-stepState' },
                done ? t('rail.statusDone') : (current ? t('rail.statusActive') : t('rail.statusTodo'))),
            ),
          );
        }),
        h('div', { className: 'ir-railCard' },
          h('div', { className: 'ir-kv' }, h('span', null, t('room.live')), h('strong', null, isLive ? t('room.liveText') : t('room.idleText'))),
          h('div', { className: 'ir-kv' }, h('span', null, t('context.progress')), h('strong', null, answered + ' / ' + total)),
          h('div', { className: 'ir-kv' }, h('span', null, t('context.elapsed')), h('strong', null, elapsed || '00:00')),
        ),
        h('p', { className: 'ir-note', style: { padding: '0 4px', marginTop: 10 } }, t('room.shortcut')),
      );

      const job = (state && state.job) || {};
      const analysis = job.analysis && typeof job.analysis === 'object' ? job.analysis : {};
      const keywords = asArray(analysis.keywords).slice(0, 6);
      const resume = (state && state.resume) || {};
      const speech = normalizeSpeech(store.speech || {});
      const rounds = asArray(state && state.rounds);

      const aside = h('aside', { className: 'ir-side', 'aria-label': t('room.liveContext') },
        h('div', { className: 'ir-card' },
          h('p', { className: 'ir-cardTitle' }, t('context.job')),
          (analysis.role || job.title) ? h('div', null,
            h('p', { className: 'ir-p', style: { margin: '0 0 2px', color: '#efe7d6', fontWeight: 600 } }, String(analysis.role || job.title || '')),
            analysis.company ? h('p', { className: 'ir-note', style: { margin: 0 } }, String(analysis.company)) : null,
          ) : h('p', { className: 'ir-note', style: { margin: 0 } }, t('context.noJob')),
          keywords.length
            ? h('div', { className: 'ir-tags', style: { marginTop: 8 } },
              keywords.map((item, index) => h(Tag, { key: 'kw' + index, tone: 'gold' }, String(item))))
            : null,
        ),
        h('div', { className: 'ir-card' },
          h('p', { className: 'ir-cardTitle' }, t('context.resume')),
          resume.name
            ? h('div', null,
              h('p', { className: 'ir-p', style: { margin: '0 0 2px', color: '#efe7d6', fontWeight: 600 } }, String(resume.name)),
              h('p', { className: 'ir-note', style: { margin: 0 } },
                interpolate(t('resume.charsValue'), { count: toInt(resume.chars, 0) })),
            )
            : h('p', { className: 'ir-note', style: { margin: 0 } }, t('context.noResume')),
          rounds.length
            ? h('div', { className: 'ir-tags', style: { marginTop: 8 } },
              rounds.map((round) => h(Tag, { key: 'rd' + round }, interpolate(t('report.roundN'), { n: round }))))
            : null,
        ),
        h('div', { className: 'ir-card' },
          h('p', { className: 'ir-cardTitle' }, t('context.progress')),
          h('div', { className: 'ir-kv' }, h('span', null, t('context.progress')),
            h('strong', null, interpolate(t('context.progressOf'), { done: answered, total: total }))),
          h(Meter, { value: total ? Math.round((answered / total) * 100) : 0 }),
          stage !== 'idle'
            ? h('p', { className: 'ir-note', style: { marginTop: 8 } },
              h('span', { className: 'ir-badge' }, t('stage.' + (STEP_KEYS[stageIndex] || 'resume'))))
            : null,
        ),
        h('div', { className: 'ir-card' },
          h('p', { className: 'ir-cardTitle' }, t('context.voice')),
          h('div', { className: 'ir-kv' },
            h('span', null, h(IrIcon, { name: speech.available === false ? 'micOff' : 'mic', size: 12 })),
            h('strong', { style: { color: speech.available === false ? '#c58b8b' : '#d9b26a' } },
              speech.available === false ? t('context.voiceOff') : (speech.available === true ? t('context.voiceOn') : t('context.voiceProbing'))),
          ),
          speech.available === false
            ? h('p', { className: 'ir-voiceHint', style: { marginTop: 6 } }, speech.hint || t('interview.voiceUnavailable'))
            : null,
        ),
      );

      let panelNode = null;
      const panelProps = {
        t: t,
        sessionId: sessionId,
        store: store,
        state: state,
        files: store.files,
        progress: store.progress,
        speech: store.speech,
        actions: actions,
        onOpenPanel: setPanel,
        onEnterInterview: () => setPanel('interview'),
      };
      if (panel === 'resume') panelNode = h(ResumePanel, panelProps);
      else if (panel === 'job') panelNode = h(JobPanel, panelProps);
      else if (panel === 'rounds') panelNode = h(RoundsPanel, panelProps);
      else if (panel === 'interview') panelNode = h(InterviewPanel, panelProps);
      else if (panel === 'report') panelNode = h(ReportPanel, panelProps);
      else panelNode = h(OptimizePanel, panelProps);

      const loading = !state && !store.error;
      let stageBody;
      if (!sessionId) {
        stageBody = h(EmptyState, { t: t, icon: 'alert', title: t('room.noSession'), text: t('pill.open') },
          h('button', { type: 'button', className: 'ir-btn', style: { marginTop: 8 }, onClick: close }, t('room.close')),
        );
      } else if (loading) {
        stageBody = h(PanelLoading, { t: t, title: t('room.loading'), hint: t('skeleton.loading'), lines: 7 });
      } else if (!state && store.error) {
        stageBody = h(EmptyState, { t: t, icon: 'alert', title: t('room.loadFailed'), text: String(store.error.message || '') },
          h('button', {
            type: 'button',
            className: 'ir-btn ir-btn--gold',
            style: { marginTop: 8 },
            onClick: () => actions.refresh(),
          }, h(IrIcon, { name: 'refresh', size: 12 }), t('common.retry')),
        );
      } else {
        // 步骤级失败用面板内弹窗承接（带错误码与重试），不遮住整块内容。
        const stepErrors = store.stepErrors || {};
        let stepDialog = null;
        if (panel === 'rounds' && stepErrors.plan) {
          stepDialog = h(StepErrorDialog, {
            t: t,
            error: stepErrors.plan,
            busy: store.busy === 'plan',
            title: t('rounds.title'),
            onRetry: () => {
              if (actions.dismissStepError) actions.dismissStepError('plan');
              if (actions.generatePlan) actions.generatePlan(asArray(state && state.rounds));
            },
            onClose: () => { if (actions.dismissStepError) actions.dismissStepError('plan'); },
          });
        } else if (panel === 'report' && stepErrors.report) {
          stepDialog = h(StepErrorDialog, {
            t: t,
            error: stepErrors.report,
            busy: store.busy === 'report',
            title: t('report.title'),
            onRetry: () => {
              if (actions.dismissStepError) actions.dismissStepError('report');
              if (actions.generateReport) actions.generateReport();
            },
            onClose: () => { if (actions.dismissStepError) actions.dismissStepError('report'); },
          });
        } else if (panel === 'optimize' && stepErrors.optimize) {
          stepDialog = h(StepErrorDialog, {
            t: t,
            error: stepErrors.optimize,
            busy: store.busy === 'optimize',
            title: t('optimize.title'),
            onRetry: () => {
              if (actions.dismissStepError) actions.dismissStepError('optimize');
              if (actions.optimize) actions.optimize();
            },
            onClose: () => { if (actions.dismissStepError) actions.dismissStepError('optimize'); },
          });
        }
        stageBody = h(React.Fragment, null,
          h(IrErrorBoundary, { t: t, key: sessionId + ':' + panel }, panelNode),
          stepDialog,
        );
      }

      const banner = store.error && state
        ? h(InlineBanner, { kind: 'error', text: String(store.error.message || t('error.banner')), onDismiss: null, t: t })
        : null;

      const restoreDialog = sessionDataMatches && confirmRestore
        ? h(Modal, {
          t: t,
          icon: 'restore',
          title: t('room.restoreTitle'),
          subtitle: t('room.restoreHint'),
          onClose: () => setConfirmRestore(false),
        },
          h('p', { className: 'ir-modalText' }, t('room.restoreText')),
          h('div', { className: 'ir-modalFoot' },
            h('button', { type: 'button', className: 'ir-btn ir-btn--gold', onClick: doRestore },
              h(IrIcon, { name: 'restore', size: 12 }), t('room.restoreConfirm')),
            h('button', { type: 'button', className: 'ir-btn ir-btn--ghost', onClick: () => setConfirmRestore(false) }, t('common.cancel')),
          ),
        )
        : null;

      const archiveDrawer = sessionDataMatches && archiveOpen
        ? h(ArchiveDrawer, {
          key: sessionId + ':' + room.cwd,
          t: t,
          store: store,
          actions: actions,
          onClose: () => setArchiveOpen(false),
        })
        : null;

      const strip = h('div', { className: 'ir-strip' },
        STEP_KEYS.map((key, index) => h('button', {
          key: 'strip-' + key,
          type: 'button',
          className: 'ir-chip',
          'data-active': panel === key ? '1' : '0',
          'data-done': evidence[index] ? '1' : '0',
          onClick: () => setPanel(key),
        }, t('stage.' + key))),
      );

      const tree = h('div', {
        ref: containerRef,
        className: 'ir-room',
        'data-theme': theme,
        role: 'dialog',
        'aria-modal': 'true',
        'aria-labelledby': 'ir-room-title',
        tabIndex: -1,
        onMouseDown: (event) => { if (event && event.target === event.currentTarget) close(); },
      },
        h(StyleSheet, { scope: 'room', css: ROOM_CSS }),
        h(StyleSheet, { scope: 'shell', css: SHELL_CSS }),
        h('div', { className: 'ir-spot', 'aria-hidden': 'true' }),
        h('header', { className: 'ir-top' },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 } },
            h('span', { className: 'ir-brandGlyph', 'aria-hidden': 'true' }, h(IrIcon, { name: 'target', size: 18 })),
            h('div', { style: { minWidth: 0 } },
              h('h2', { id: 'ir-room-title', className: 'ir-title' }, t('room.title')),
              h('p', { className: 'ir-subtitle' }, t('room.subtitle')),
            ),
          ),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' } },
            store.versionInfo && store.versionInfo.stale
              ? h('span', {
                className: 'ir-stale',
                title: `${t('room.staleHint')}（运行中 ${store.versionInfo.version} → 磁盘 ${store.versionInfo.diskVersion}）`,
              }, t('room.staleBadge'))
              : null,
            h(ModelPill, {
              t: t,
              theme: theme,
              current: store.modelCurrent || (store.models && store.models.current) || null,
              models: store.models,
              busy: store.busy,
              error: store.modelsError,
              onLoad: () => { if (typeof actions.loadModels === 'function') actions.loadModels(); },
              onSelect: (payload) => { if (typeof actions.selectModel === 'function') actions.selectModel(payload); },
            }),
            h('span', { className: 'ir-live', 'data-live': isLive ? '1' : '0' },
              h('span', { className: 'ir-liveDot' }),
              isLive ? t('room.liveText') : t('room.idleText')),
            h('span', { className: 'ir-clock', title: t('room.clock') }, fmtClock(now instanceof Date ? now : new Date(now))),
            store.versionInfo && store.versionInfo.version
              ? h('span', { className: 'ir-ver', title: t('room.versionHint') }, `v${store.versionInfo.version}`)
              : null,
            h('button', {
              type: 'button',
              className: 'ir-iconBtn',
              title: theme === 'light' ? t('room.themeToDark') : t('room.themeToLight'),
              'aria-label': theme === 'light' ? t('room.themeToDark') : t('room.themeToLight'),
              'aria-pressed': theme === 'light' ? 'true' : 'false',
              onClick: toggleTheme,
            }, h(IrIcon, { name: theme === 'light' ? 'moon' : 'sun', size: 14 })),
            h('button', {
              type: 'button',
              className: 'ir-iconBtn',
              title: t('room.archiveHint'),
              'aria-label': t('room.archive'),
              onClick: () => setArchiveOpen(true),
            }, h(IrIcon, { name: 'archive', size: 14 })),
            h('button', {
              type: 'button',
              className: 'ir-iconBtn',
              title: t('room.restoreHint'),
              'aria-label': t('room.restore'),
              onClick: () => setConfirmRestore(true),
            }, h(IrIcon, { name: 'restore', size: 14 })),
            h('button', {
              type: 'button',
              className: 'ir-iconBtn',
              title: t('room.closeHint'),
              'aria-label': t('room.close'),
              onClick: close,
            }, h(IrIcon, { name: 'close', size: 15 })),
          ),
        ),
        h('div', { className: 'ir-topBar', 'aria-hidden': 'true' },
          h('div', { className: 'ir-topBarFill', style: { width: progressPct + '%' } }),
        ),
        strip,
        h(NoticeStack, { notices: store.notices, onDismiss: actions.dismissNotice, t: t }),
        restoreDialog,
        archiveDrawer,
        banner,
        h('div', { className: 'ir-body' },
          rail,
          h('main', { className: 'ir-stage' },
            h('div', { className: 'ir-stageBody' }, stageBody),
          ),
          aside,
        ),
        h('footer', { className: 'ir-foot' },
          h('span', null, t('room.footnote')),
          h('span', { className: 'ir-spacer' }),
          h('span', { className: 'ir-footSep' }, t('room.live')),
          h('span', { className: 'ir-clock' }, fmtClock(now instanceof Date ? now : new Date(now))),
        ),
      );

      const createPortal = ReactDOM && typeof ReactDOM.createPortal === 'function'
        ? ReactDOM.createPortal
        : null;
      if (createPortal && typeof document !== 'undefined' && document.body) {
        return createPortal(tree, document.body);
      }
      return tree;
    }
