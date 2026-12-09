    /* ========================================================================
     * 状态层：reducer + hooks
     * ------------------------------------------------------------------------
     * 设计取舍：
     *  - 房间状态全部走 useReducer，乐观更新（选轮次、作答提交）先落本地再等宿主
     *    回包，宿主失败则通过 notice 明确告知且不做静默回滚。
     *  - 每个异步动作都经过 run()，统一维护 busy 标记与错误提示，避免面板里散落
     *    try/catch 造成 React 树崩溃。
     *  - 宿主返回的信封结构不完全一样（/state 带 state/files/progress/speech，
     *    其它动作可能直接回 state），normalizeEnvelope 负责抹平。
     * ====================================================================== */
    let noticeSeq = 0;

    function makeNotice(kind, text, code, hint, tag) {
      noticeSeq += 1;
      return {
        id: 'n' + noticeSeq,
        kind: kind === 'info' || kind === 'success' ? kind : 'error',
        text: String(text || ''),
        code: code ? String(code) : '',
        hint: hint || '',
        tag: tag ? String(tag) : '',
        at: Date.now(),
      };
    }

    function pushNotice(prev, notice) {
      if (!notice) return prev;
      // 房间顶部只保留最新一条，避免归档、模型切换等操作叠出多条横幅。
      return Object.assign({}, prev, { notices: [notice] });
    }

    /** 把宿主 / 网络错误转成 NoticeStack 可直接消费的条目（带本地化文案）。 */
    function noticeForError(error) {
      const info = errorInfo(error);
      const translate = typeof moduleT === 'function' ? moduleT : fallbackT;
      let text = '';
      const key = ERROR_KEYS[info.code];
      if (key) {
        const label = translate(key);
        if (label !== key) text = label;
      }
      if (!nonEmpty(text)) text = nonEmpty(info.message) ? info.message : translate('error.banner');
      return makeNotice('error', text, info.code, '');
    }

    /** 语音设置块：宿主默认关闭，只有用户显式启用并填齐配置时 ready 才为真。 */
    function normalizeSpeechSettings(raw) {
      if (!raw || typeof raw !== 'object') return null;
      return {
        enabled: raw.enabled === true,
        baseUrl: raw.baseUrl ? String(raw.baseUrl) : '',
        model: raw.model ? String(raw.model) : '',
        hasKey: raw.hasKey === true,
        keyHint: raw.keyHint ? String(raw.keyHint) : '',
        ready: raw.ready === true,
      };
    }

    function normalizeSpeech(raw) {
      if (!raw || typeof raw !== 'object') return null;
      const available = raw.available === true ? true : raw.available === false ? false : undefined;
      const settings = normalizeSpeechSettings(raw.settings);
      return {
        available: available,
        hint: raw.hint ? String(raw.hint) : '',
        model: raw.model ? String(raw.model) : (settings ? settings.model : ''),
        language: raw.language ? String(raw.language) : '',
        providers: asArray(raw.providers),
        settings: settings,
        checkedAt: Date.now(),
      };
    }

    /** 插件配置块：两个数值 + 当前 DSH 环境是否允许在界面里保存。 */
    function normalizeRoomSettings(raw) {
      if (!raw || typeof raw !== 'object') return null;
      return {
        referenceMaxChars: toInt(raw.referenceMaxChars, 600),
        profileChars: toInt(raw.profileChars, 2000),
        configurable: raw.configurable === true,
      };
    }

    function looksLikeRoomState(value) {      if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
      if (typeof value.stage === 'string') return true;
      if (value.resume && (value.job || value.plan || value.rounds)) return true;
      return false;
    }

    /** 把任意动作返回信封归一为 { state, files, progress, speech, settings }。 */
    function normalizeEnvelope(envelope) {
      const out = { state: null, files: null, progress: null, speech: null, settings: null };
      if (!envelope || typeof envelope !== 'object') return out;
      const source = envelope.data && typeof envelope.data === 'object' && looksLikeRoomState(envelope.data) ? envelope.data : envelope;

      if (looksLikeRoomState(source.state)) out.state = source.state;
      else if (looksLikeRoomState(source)) out.state = source;

      if (source.files && typeof source.files === 'object') out.files = source.files;
      if (source.progress && typeof source.progress === 'object') out.progress = source.progress;
      if (source.versionInfo && typeof source.versionInfo === 'object') out.versionInfo = source.versionInfo;
      if (source.settings && typeof source.settings === 'object') out.settings = normalizeRoomSettings(source.settings);

      if (source.speech && typeof source.speech === 'object') out.speech = normalizeSpeech(source.speech);
      else if (source.available !== undefined || source.hint !== undefined) out.speech = normalizeSpeech(source);

      return out;
    }

    // 这些步骤失败时由对应面板弹窗承接（带重试），顶部通知条不再重复播报。
    const STEP_ERROR_KEYS = ['job', 'plan', 'report', 'optimize', 'answer'];

    const INITIAL_ROOM_STATE = {
      sessionId: '',
      cwd: '',
      status: 'idle', // idle | loading | ready | error
      state: null,
      files: null,
      progress: null,
      speech: null,
      settings: null,
      error: null,
      busy: '',
      busyAt: 0,
      notices: [],
      stepErrors: {},
      models: null,
      modelCurrent: null,
      modelsError: '',
      // /plan 回传的 modelUsed，用于在轮次面板核对“出题模型”是否真的换了。
      planModel: null,
      archives: null,
      archivesError: '',
      loadedAt: 0,
    };

    function createInitialRoomState(sessionId, cwd) {
      return Object.assign({}, INITIAL_ROOM_STATE, { sessionId: sessionId || '', cwd: cwd || '' });
    }

    function mergeRoomState(prev, incoming) {
      if (!incoming) return prev;
      // 保留本地乐观写入但宿主尚未返回的作答，防止刷新把用户刚提交的内容抹掉
      const base = prev || incoming;
      const next = Object.assign({}, base, incoming);
      if (prev && prev.answers && incoming.answers) {
        next.answers = Object.assign({}, prev.answers, incoming.answers);
      }
      return next;
    }

    function matchesSession(current, sessionId, cwd) {
      return !!current && current.sessionId === sessionId && current.cwd === cwd;
    }

    function dispatchForSession(dispatch, sessionRef, sessionId, cwd, action) {
      if (!action) return false;
      if (action.type !== 'session:set' && !matchesSession(sessionRef && sessionRef.current, sessionId, cwd)) return false;
      dispatch(action);
      return true;
    }

    function sessionScopedStore(current, sessionId, cwd) {
      if (matchesSession(current, sessionId, cwd)) return current;
      return Object.assign({}, current || {}, {
        sessionId: sessionId || '',
        cwd: cwd || '',
        status: 'idle',
        state: null,
        files: null,
        progress: null,
        speech: null,
        settings: null,
        error: null,
        versionInfo: null,
        modelsError: '',
        notices: [],
        busy: '',
        busyAt: 0,
        uploadPercent: 0,
        stepErrors: {},
        planModel: null,
        archives: null,
        archivesError: '',
        loadedAt: 0,
      });
    }

    function interviewRoomReducer(prev, action) {
      const act = action || {};
      switch (act.type) {
        case 'session:set': {
          const sessionId = act.sessionId || '';
          const cwd = act.cwd || '';
          if (sessionId === prev.sessionId && cwd === prev.cwd) return prev;
          return Object.assign({}, prev, {
            sessionId: sessionId,
            cwd: cwd,
            status: 'idle',
            state: null,
            files: null,
            progress: null,
            speech: null,
            settings: null,
            error: null,
            versionInfo: null,
            modelsError: '',
            notices: [],
            busy: '',
            busyAt: 0,
            uploadPercent: 0,
            stepErrors: {},
            planModel: null,
            archives: null,
            archivesError: '',
            loadedAt: 0,
          });
        }
        case 'load:start':
          return Object.assign({}, prev, {
            status: prev.state ? 'ready' : 'loading',
            error: null,
          });
        case 'load:ok': {
          const speech = act.speech || prev.speech;
          // 步骤回退/还原时宿主回传的是完整快照，必须整体覆盖，
          // 否则 mergeRoomState 会把上一轮的作答“救”回来。
          const state = act.replace ? (act.state || prev.state) : mergeRoomState(prev.state, act.state);
          return Object.assign({}, prev, {
            status: 'ready',
            state: state,
            files: act.files || prev.files,
            progress: act.progress || prev.progress,
            versionInfo: act.versionInfo || prev.versionInfo,
            speech: speech,
            settings: act.settings || prev.settings,
            error: null,
            loadedAt: Date.now(),
          });
        }
        case 'load:err':
          return Object.assign({}, prev, {
            status: prev.state ? 'ready' : 'error',
            error: act.error || null,
          });
        case 'busy':
          return Object.assign({}, prev, {
            busy: act.key || '',
            busyAt: act.key ? (prev.busyAt || Date.now()) : 0,
            uploadPercent: act.key === prev.busy ? prev.uploadPercent : 0,
          });
        case 'upload:progress':
          return Object.assign({}, prev, { uploadPercent: Math.max(0, Math.min(100, toInt(act.percent, 0))) });
        case 'notice':
          return pushNotice(prev, act.notice);
        case 'notice:dismiss': {
          const rest = (prev.notices || []).filter((item) => item.id !== act.id);
          return Object.assign({}, prev, { notices: rest });
        }
        case 'speech':
          return Object.assign({}, prev, { speech: act.speech || prev.speech });
        case 'settings':
          return Object.assign({}, prev, { settings: act.settings || prev.settings });
        case 'rounds:optimistic':
          return Object.assign({}, prev, {
            state: Object.assign({}, prev.state || {}, { rounds: act.rounds || [] }),
          });
        case 'answer:optimistic': {
          const state = prev.state || {};
          const answers = Object.assign({}, state.answers || {});
          const prevAnswer = answers[act.questionId] || {};
          answers[act.questionId] = Object.assign({}, prevAnswer, {
            text: act.text,
            at: Date.now(),
            input: act.input || 'text',
            pending: true,
          });
          return Object.assign({}, prev, { state: Object.assign({}, state, { answers: answers }) });
        }
        case 'answer:ok': {
          const state = prev.state || {};
          const answers = Object.assign({}, state.answers || {});
          const prevAnswer = answers[act.questionId] || {};
          answers[act.questionId] = Object.assign({}, prevAnswer, {
            text: act.text != null ? act.text : prevAnswer.text,
            input: act.input || prevAnswer.input || 'text',
            at: prevAnswer.at || Date.now(),
            pending: false,
            score: act.score || prevAnswer.score,
          });
          return Object.assign({}, prev, { state: Object.assign({}, state, { answers: answers }) });
        }
        case 'answer:err': {
          const state = prev.state || {};
          const answers = Object.assign({}, state.answers || {});
          const prevAnswer = answers[act.questionId];
          if (prevAnswer) answers[act.questionId] = Object.assign({}, prevAnswer, { pending: false, failed: true });
          return Object.assign({}, prev, { state: Object.assign({}, state, { answers: answers }) });
        }
        case 'step:error': {
          const key = String(act.key || '');
          if (!key) return prev;
          const info = act.error || {};
          const stepErrors = Object.assign({}, prev.stepErrors || {});
          stepErrors[key] = {
            code: info.code ? String(info.code) : '',
            message: info.message ? String(info.message) : '',
            at: Date.now(),
          };
          return Object.assign({}, prev, { stepErrors: stepErrors });
        }
        case 'step:clear': {
          const key = String(act.key || '');
          if (!key || !prev.stepErrors || !prev.stepErrors[key]) return prev;
          const stepErrors = Object.assign({}, prev.stepErrors);
          delete stepErrors[key];
          return Object.assign({}, prev, { stepErrors: stepErrors });
        }
        case 'models:ok':
          return Object.assign({}, prev, {
            models: act.models || prev.models || null,
            modelCurrent: act.current || prev.modelCurrent || null,
            modelsError: '',
          });
        case 'plan:model':
          return Object.assign({}, prev, { planModel: act.modelUsed || null });
        case 'models:err':
          return Object.assign({}, prev, {
            modelsError: act.message ? String(act.message) : 'models_failed',
          });
        case 'patch:state':
          if (!act.patch || typeof act.patch !== 'object') return prev;
          return Object.assign({}, prev, { state: mergeRoomState(prev.state, act.patch) });
        case 'archives:ok':
          return Object.assign({}, prev, {
            archives: asArray(act.archives),
            archivesError: '',
          });
        case 'archives:err':
          return Object.assign({}, prev, {
            archivesError: act.message ? String(act.message) : 'archives_failed',
          });
        default:
          return prev;
      }
    }

    function resolveCwd(props) {
      if (!props) return '';
      const direct = props.cwd || props.workingDirectory || props.projectPath || props.projectRoot;
      if (typeof direct === 'string' && direct) return direct;
      const session = props.session || props.sessionState || {};
      if (session && typeof session.cwd === 'string' && session.cwd) return session.cwd;
      if (session && session.meta && typeof session.meta.cwd === 'string') return session.meta.cwd;
      const conversation = props.conversation || {};
      if (typeof conversation.cwd === 'string' && conversation.cwd) return conversation.cwd;
      return '';
    }

    /**
     * 房间 store hook。返回 { store, api, actions }。
     * 组件只消费 actions，不直接碰 api，方便测试时替换。
     */
    function useInterviewRoom(props) {
      const sessionId = resolveSessionId(props) || '';
      // 工作目录没有直接透传时，尝试用宿主的 cwd projection 兜底。
      // useProjection 是 hook，必须无条件在顶层调用，不能塞进 resolveCwd 里。
      let projectedCwd = '';
      if (typeof props.useProjection === 'function') {
        try {
          projectedCwd = projectionId(props.useProjection('cwd'), 0);
        } catch (err) {
          projectedCwd = '';
        }
      }
      const cwd = resolveCwd(props) || projectedCwd;
      const api = React.useMemo(() => createInterviewApi(), []);
      const [store, dispatchRaw] = React.useReducer(interviewRoomReducer, undefined, () => createInitialRoomState(sessionId, cwd));
      const abortRef = React.useRef(null);
      const sessionRef = React.useRef({ sessionId: sessionId, cwd: cwd });
      // 同步记录最新作用域：旧请求在新会话切换后返回时，不能污染新会话状态。
      sessionRef.current = { sessionId: sessionId, cwd: cwd };
      const dispatch = React.useCallback((action) => {
        dispatchForSession(dispatchRaw, sessionRef, sessionId, cwd, action);
      }, [dispatchRaw, sessionId, cwd]);

      React.useEffect(() => {
        dispatch({ type: 'session:set', sessionId: sessionId, cwd: cwd });
      }, [sessionId, cwd, dispatch]);

      const load = React.useCallback((options) => {
        if (!sessionId) return Promise.resolve(null);
        const opts = options || {};
        if (abortRef.current) {
          try { abortRef.current.abort(); } catch (err) { /* 忽略 */ }
        }
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        abortRef.current = controller;
        const signal = controller ? controller.signal : undefined;

        dispatch({ type: 'load:start' });
        return api.state(sessionId, cwd, signal).then((envelope) => {
          const norm = normalizeEnvelope(envelope);
          let speech = norm.speech;
          if (!speech && envelope && envelope.speech) speech = normalizeSpeech(envelope.speech);
          dispatch({ type: 'load:ok', state: norm.state, files: norm.files, progress: norm.progress, versionInfo: norm.versionInfo, speech: speech, settings: norm.settings });
          return envelope;
        }).catch((err) => {
          if (err && err.code === 'aborted') return null;
          dispatch({ type: 'load:err', error: errorInfo(err) });
          if (opts.notify !== false) dispatch({ type: 'notice', notice: noticeForError(err) });
          return null;
        });
      }, [api, sessionId, cwd]);

      const mutate = React.useCallback((key, call, options) => {
        const opts = options || {};
        if (!sessionId) {
          dispatch({ type: 'notice', notice: makeNotice('error', '未能解析当前会话，请从会话内重新打开面试直通室。', 'no_session') });
          return Promise.resolve(null);
        }
        dispatch({ type: 'busy', key: key });
        if (opts.optimistic) dispatch(opts.optimistic);

        /*
         * 出题 / 优化可能跑几十秒到几分钟：这两个动作期间轮询宿主状态，
         * 把 state.task 里的“第几轮第几题 / 第几段”实时显示出来。
         */
        let pollTimer = null;
        if ((key === 'plan' || key === 'optimize' || key === 'job' || key === 'report') && typeof setInterval === 'function') {
          pollTimer = setInterval(() => {
            api.state(sessionId, cwd).then((envelope) => {
              const snapshot = normalizeEnvelope(envelope);
              const next = snapshot.state;
              if (!next) return;
              const patch = { task: next.task || null };
              /* 出题时把已生成的题目也同步过来，用户能边等边看到题目在增加。 */
              if (key === 'plan' && next.plan && Array.isArray(next.plan.questions)) patch.plan = next.plan;
              dispatch({ type: 'patch:state', patch: patch });
            }).catch(() => { /* 轮询失败静默，主请求仍在进行 */ });
          }, 1200);
        }
        const stopPoll = () => {
          if (pollTimer !== null) {
            clearInterval(pollTimer);
            pollTimer = null;
          }
        };

        return Promise.resolve().then(() => call(sessionId, cwd)).then((envelope) => {
          stopPoll();
          const norm = normalizeEnvelope(envelope);
          if (opts.answer) {
            const score = extractAnswerScore(envelope, opts.answer.questionId);
            dispatch({
              type: 'answer:ok',
              questionId: opts.answer.questionId,
              text: opts.answer.text,
              input: opts.answer.input,
              score: score,
            });
          }
          if (norm.state) {
            dispatch({
              type: 'load:ok',
              state: norm.state,
              files: norm.files,
              progress: norm.progress,
              speech: norm.speech, versionInfo: norm.versionInfo,
            });
          } else if (norm.speech) {
            dispatch({ type: 'speech', speech: norm.speech });
          }
          // 宿主若只回业务字段（如 /optimize 只回 optimized），也要让界面收敛到完成态。
          if (key === 'optimize' && envelope && envelope.optimized && !(norm.state && norm.state.optimized)) {
            dispatch({ type: 'patch:state', patch: { optimized: envelope.optimized } });
          }
          if (envelope && envelope.stage && !norm.state) {
            dispatch({ type: 'patch:state', patch: { stage: envelope.stage } });
          }
          dispatch({ type: 'busy', key: '' });
          if (STEP_ERROR_KEYS.indexOf(key) >= 0) dispatch({ type: 'step:clear', key: key });
          return envelope;
        }).catch((err) => {
          stopPoll();
          if (err && err.code === 'aborted') {
            dispatch({ type: 'busy', key: '' });
            return null;
          }
          if (opts.answer) dispatch({ type: 'answer:err', questionId: opts.answer.questionId });
          // 步骤级失败交给面板内弹窗（带重试），避免与顶部通知重复。
          if (STEP_ERROR_KEYS.indexOf(key) >= 0) {
            dispatch({ type: 'step:error', key: key, error: errorInfo(err) });
          } else {
            dispatch({ type: 'notice', notice: noticeForError(err) });
          }
          dispatch({ type: 'busy', key: '' });
          return null;
        });
      }, [api, sessionId, cwd]);

      const actions = React.useMemo(() => {
        // 用 self 互相引用兄弟 action（selectModel → loadModels、regeneratePlan → resetStep）。
        const self = {
          refresh: () => load({ notify: false }),
          browserBridgePairing: (platform) => api.browserBridgePairing(sessionId, cwd, platform),
          browserBridgeStatus: (targetSessionId, targetCwd, signal) => api.browserBridgeStatus(targetSessionId || sessionId, targetCwd || cwd, signal),
          browserBridgeRevoke: (targetSessionId, targetCwd, signal) => api.browserBridgeRevoke(targetSessionId || sessionId, targetCwd || cwd, signal),
          dismissNotice: (id) => dispatch({ type: 'notice:dismiss', id: id }),

          /** 关闭某个步骤的错误弹窗。 */
          dismissStepError: (key) => dispatch({ type: 'step:clear', key: key }),

          /** 读取可选模型列表；失败只记录在 store.modelsError，不弹顶部通知。 */
          loadModels: () => {
            if (!sessionId) return Promise.resolve(null);
            dispatch({ type: 'busy', key: 'models' });
            return api.models(sessionId, cwd).then((envelope) => {
              const current = envelope && envelope.current ? envelope.current : null;
              const models = {
                current: current,
                providers: asArray(envelope && envelope.providers),
              };
              dispatch({ type: 'models:ok', current: current, models: models });
              dispatch({ type: 'busy', key: '' });
              return models;
            }).catch((err) => {
              dispatch({ type: 'models:err', message: errorInfo(err).message || '' });
              dispatch({ type: 'busy', key: '' });
              return null;
            });
          },

          /** 切换当前会话使用的模型。 */
          selectModel: (payload) => {
            const provider = payload && payload.provider ? String(payload.provider) : '';
            const model = payload && payload.model ? String(payload.model) : '';
            if (!sessionId || !provider || !model) return Promise.resolve(null);
            dispatch({ type: 'busy', key: 'model' });
            return api.setModel(sessionId, cwd, { provider: provider, model: model }).then((envelope) => {
              const current = envelope && envelope.current ? envelope.current : { provider: provider, model: model };
              dispatch({ type: 'models:ok', current: current });
              const short = model.split('/').pop() || model;
              const say = moduleT || fallbackT;
              dispatch({ type: 'notice', notice: makeNotice('info', interpolate(say('model.updated'), { model: short }), '', '', 'model') });
              // 宿主现在会校验并回传真正生效的 current：再拉一次清单，胶囊立刻对齐服务端。
              return self.loadModels().then((models) => {
                dispatch({ type: 'busy', key: '' });
                return (models && models.current) || current;
              });
            }).catch((err) => {
              dispatch({ type: 'models:err', message: errorInfo(err).message || '' });
              dispatch({ type: 'busy', key: '' });
              return null;
            });
          },

          uploadResume: (file) => {
            if (!file) return Promise.resolve(null);
            if (file.size > MAX_FILE_BYTES) {
              dispatch({ type: 'notice', notice: makeNotice('error', '文件超过 25MB 上限，请压缩后重试。', 'file_too_large') });
              return Promise.resolve(null);
            }
            const ext = fileExt(file.name);
            if (RESUME_EXTS.indexOf(ext) < 0) {
              dispatch({ type: 'notice', notice: makeNotice('error', '仅支持 PDF / Word / TXT / Markdown 简历。', 'bad_ext') });
              return Promise.resolve(null);
            }
            /* 分片上传：每个请求 1MB，避免大请求体把渲染进程卡死，并回报真实进度。 */
            return mutate('resume', (sid, dir) => api.uploadResumeFile(sid, dir, file, (percent) => {
              dispatch({ type: 'upload:progress', percent: percent });
            }));
          },

          analyzeJob: (payload) => {
            const url = payload && payload.url ? String(payload.url).trim() : '';
            const text = payload && payload.text ? String(payload.text).trim() : '';
            if (!url && !text) {
              dispatch({ type: 'notice', notice: makeNotice('error', '请粘贴岗位链接，或直接粘贴 JD 文本。', 'job_empty') });
              return Promise.resolve(null);
            }
            return mutate('job', (sid, dir) => api.job(sid, dir, { url: url || undefined, text: text || undefined }));
          },

          saveRounds: (rounds) => {
            const list = asArray(rounds).map((n) => toInt(n, 0)).filter((n) => n >= 1 && n <= 3);
            if (!list.length) {
              dispatch({ type: 'notice', notice: makeNotice('error', '请至少选择一个面试轮次。', 'rounds_empty') });
              return Promise.resolve(null);
            }
            return mutate('rounds', (sid, dir) => api.rounds(sid, dir, list), {
              optimistic: { type: 'rounds:optimistic', rounds: list },
            });
          },

          /**
           * 回退单个步骤：resume|job|rounds|report|optimize。
           * 宿主回传完整快照（state/files/progress/speech），直接 load:ok 覆盖，
           * 不再重复拉 /state；随后清掉该步骤的失败弹窗。
           */
          resetStep: (step) => {
            const key = String(step || '').trim();
            if (!sessionId || !key) return Promise.resolve(null);
            dispatch({ type: 'busy', key: 'reset-step' });
            return api.resetStep(sessionId, cwd, key).then((envelope) => {
              const norm = normalizeEnvelope(envelope);
              if (norm.state) {
                dispatch({
                  type: 'load:ok',
                  state: norm.state,
                  files: norm.files || null,
                  progress: norm.progress || null,
                  speech: norm.speech, versionInfo: norm.versionInfo,
                  replace: true,
                });
              }
              dispatch({ type: 'step:clear', key: 'job' });
              dispatch({ type: 'step:clear', key: 'plan' });
              dispatch({ type: 'step:clear', key: 'report' });
              dispatch({ type: 'step:clear', key: 'optimize' });
              dispatch({ type: 'step:clear', key: 'answer' });
              // 题目被清空后，「出题模型」也必须跟着消失。
              if (key === 'rounds') dispatch({ type: 'plan:model', modelUsed: null });
              dispatch({ type: 'busy', key: '' });
              return norm;
            }).catch((err) => {
              dispatch({ type: 'busy', key: '' });
              dispatch({ type: 'notice', notice: noticeForError(err) });
              return null;
            });
          },

          generatePlan: (rounds, top) => {
            const list = asArray(rounds).map((n) => toInt(n, 0)).filter((n) => n >= 1 && n <= 3);
            const topValue = top === null || top === undefined ? undefined : toInt(top, 0);
            return mutate('plan', (sid, dir) => api.plan(sid, dir, list.length ? list : undefined, topValue)).then((envelope) => {
              // 记下真正出题用的模型，轮次面板据此显示「出题模型：…」。
              if (envelope && envelope.modelUsed) {
                dispatch({ type: 'plan:model', modelUsed: envelope.modelUsed });
              }
              // 部分轮次失败但已有题目：不报错，只提示可以补齐。
              const failed = envelope && Array.isArray(envelope.failedRounds) ? envelope.failedRounds : [];
              if (failed.length) {
                const say = moduleT || fallbackT;
                dispatch({
                  type: 'notice',
                  notice: makeNotice('info', say('plan.partial').replace('{rounds}', failed.map((n) => '第 ' + n + ' 轮').join('、')), 'PLAN/PARTIAL'),
                });
              }
              return envelope;
            });
          },

          /** 重新生成题目：先回退 rounds（清题目/作答/报告/优化稿），再保存轮次并重新出题。 */
          regeneratePlan: (rounds, top) => {
            const list = asArray(rounds).map((n) => toInt(n, 0)).filter((n) => n >= 1 && n <= 3);
            return self.resetStep('rounds').then((result) => {
              if (!result) return null;
              return api.rounds(sessionId, cwd, list).then((envelope) => {
                const norm = normalizeEnvelope(envelope);
                if (norm.state) {
                  dispatch({
                    type: 'load:ok',
                    state: norm.state,
                    files: norm.files || null,
                    progress: norm.progress || null,
                    speech: norm.speech, versionInfo: norm.versionInfo,
                    replace: true,
                  });
                }
                return self.generatePlan(list, top);
              }).catch((err) => {
                dispatch({ type: 'notice', notice: noticeForError(err) });
                return null;
              });
            });
          },

          /** 停止正在进行的出题：立即返回，已生成的题目保留。 */
          stopPlan: () => api.planStop(sessionId, cwd).catch((err) => {
            dispatch({ type: 'notice', notice: noticeForError(err) });
            return null;
          }),

          startInterview: (payload) => mutate('start', (sid, dir) => api.start(sid, dir, payload || { mode: 'all' })),

          submitAnswer: (payload) => {
            const data = payload || {};
            const questionId = data.questionId;
            const text = String(data.text || '');
            if (!questionId) return Promise.resolve(null);
            if (!text.trim()) {
              dispatch({ type: 'notice', notice: makeNotice('error', '答案还是空的，写几句再提交吧。', 'answer_empty') });
              return Promise.resolve(null);
            }
            return mutate('answer', (sid, dir) => api.answer(sid, dir, {
              questionId: questionId,
              text: text,
              input: data.input === 'voice' ? 'voice' : 'text',
            }), {
              answer: { questionId: questionId, text: text, input: data.input === 'voice' ? 'voice' : 'text' },
              optimistic: { type: 'answer:optimistic', questionId: questionId, text: text, input: data.input || 'text' },
            });
          },

          /**
           * 全部提交：把界面上所有非空作答一次性交给宿主逐题评分。
           * 逐题提交容易漏题——只点最后一题的「提交」，前面的答案就停在草稿里，报告按未作答算。
           * @param {{ answers?: Record<string, string> }} payload - 题目 id → 答案文本。
           * @returns {Promise<object>} 宿主结果。
           */
          submitAllAnswers: (payload) => {
            const raw = payload && payload.answers && typeof payload.answers === 'object' ? payload.answers : {};
            const answers = {};
            Object.keys(raw).forEach((id) => {
              const text = String(raw[id] || '').trim();
              if (text !== '') answers[id] = text;
            });
            const ids = Object.keys(answers);
            if (ids.length === 0) {
              dispatch({ type: 'notice', notice: makeNotice('error', '还没有任何作答内容，先写几题再全部提交。', 'answer_empty') });
              return Promise.resolve(null);
            }
            ids.forEach((id) => {
              dispatch({ type: 'answer:optimistic', questionId: id, text: answers[id], input: 'text' });
            });
            return mutate('answer', (sid, dir) => api.answerAll(sid, dir, answers)).then((result) => {
              if (result === null || result === undefined) return result;
              const scored = Array.isArray(result.scored) ? result.scored.length : 0;
              const failed = Array.isArray(result.failed) ? result.failed : [];
              const skipped = Array.isArray(result.skipped) ? result.skipped.length : 0;
              const extra = failed.length > 0
                ? `，${failed.length} 题评分失败（${failed[0].message}）`
                : '';
              dispatch({
                type: 'notice',
                notice: makeNotice('success',
                  `已批量评分 ${scored} 题${skipped > 0 ? `，跳过 ${skipped} 题未作答` : ''}${extra}。`,
                  'answer_all'),
              });
              return result;
            });
          },

          generateReport: () => mutate('report', (sid, dir) => api.report(sid, dir)),
          optimize: () => mutate('optimize', (sid, dir) => api.optimize(sid, dir)),

          transcribe: (recording) => {
            if (!recording || !recording.audioBase64) {
              dispatch({ type: 'notice', notice: makeNotice('error', '没有录到声音，请靠近麦克风重试。', 'audio_empty') });
              return Promise.resolve(null);
            }
            return mutate('transcribe', (sid, dir) => api.transcribe(sid, dir, {
              audioBase64: recording.audioBase64,
              mime: recording.mime,
              language: 'zh',
            }));
          },

          probeSpeech: () => {
            dispatch({ type: 'busy', key: 'speech' });
            return api.speech(sessionId, cwd).then((envelope) => {
              const norm = normalizeEnvelope(envelope);
              const speech = norm.speech || (envelope && envelope.speech ? normalizeSpeech(envelope.speech) : null);
              if (speech) dispatch({ type: 'speech', speech: speech });
              dispatch({ type: 'busy', key: '' });
              return speech;
            }).catch((err) => {
              dispatch({ type: 'busy', key: '' });
              // 探测失败不等于不可用，交给界面保持“可尝试”状态并提示
              dispatch({ type: 'notice', notice: noticeForError(err) });
              return null;
            });
          },

          /**
           * 保存插件配置（参考答案上限 / 画像字数）。
           * 宿主写入 profile 的配置层后会重启插件，因此这里只负责提交与就地刷新；
           * 始终 resolve 成 { ok, message }，方便卡片内联展示。
           */
          saveSettings: (next) => {
            if (!sessionId) {
              dispatch({ type: 'notice', notice: makeNotice('error', '未能解析当前会话，请从会话内重新打开面试直通室。', 'no_session') });
              return Promise.resolve({ ok: false, message: '' });
            }
            const say = moduleT || fallbackT;
            dispatch({ type: 'busy', key: 'settings-save' });
            return api.settingsSave(sessionId, cwd, next).then((envelope) => {
              const norm = normalizeEnvelope(envelope);
              if (norm.settings) dispatch({ type: 'settings', settings: norm.settings });
              dispatch({ type: 'busy', key: '' });
              dispatch({ type: 'notice', notice: makeNotice('info', say('rounds.settingsSaved'), 'settings_saved', '') });
              return { ok: true, message: say('rounds.settingsSaved') };
            }).catch((err) => {
              dispatch({ type: 'busy', key: '' });
              const info = errorInfo(err);
              // 保存成功后宿主会重启插件，请求可能被重启掐断：这种“网络层失败”按已保存处理。
              if (info.code === 'network' || info.code === 'timeout') {
                return { ok: true, message: say('rounds.settingsSaved') };
              }
              let message = nonEmpty(info.message) ? String(info.message) : '';
              const key = ERROR_KEYS[info.code];
              if (key) {
                const label = say(key);
                if (label !== key) message = label;
              }
              return { ok: false, message: message || say('rounds.settingsSaveFail') };
            });
          },

          /**
           * 保存语音设置（用户自助配置，默认关闭）。
           * 成功后就地更新 speech 块并重拉一次房间状态，让麦克风可用性立刻生效；
           * 始终 resolve 成 { ok, message }，方便弹窗内联展示而不用理解宿主错误码。
           */
          saveSpeechSettings: (settings) => {
            if (!sessionId) {
              dispatch({ type: 'notice', notice: makeNotice('error', '未能解析当前会话，请从会话内重新打开面试直通室。', 'no_session') });
              return Promise.resolve({ ok: false, message: '' });
            }
            const say = moduleT || fallbackT;
            dispatch({ type: 'busy', key: 'speech-config' });
            return api.speechConfig(sessionId, cwd, settings).then((envelope) => {
              const norm = normalizeEnvelope(envelope);
              const speech = norm.speech || (envelope && envelope.speech ? normalizeSpeech(envelope.speech) : null);
              if (speech) dispatch({ type: 'speech', speech: speech });
              dispatch({ type: 'busy', key: '' });
              dispatch({ type: 'notice', notice: makeNotice('info', say('speech.saved'), 'speech_saved', '') });
              // 宿主已经回了新 settings，但再拉一次 /state 才能同步 available/hint。
              return load({ notify: false }).then(() => ({ ok: true, message: say('speech.saved') }));
            }).catch((err) => {
              dispatch({ type: 'busy', key: '' });
              dispatch({ type: 'notice', notice: noticeForError(err) });
              const info = errorInfo(err);
              let message = nonEmpty(info.message) ? String(info.message) : '';
              const key = ERROR_KEYS[info.code];
              if (key) {
                const label = say(key);
                if (label !== key) message = label;
              }
              return { ok: false, message: message || say('speech.saveFail') };
            });
          },

          /**
           * 测试语音连接。宿主的失败也是 HTTP 200 + result.ok=false，
           * 这里统一归一为 { ok, message, models, modelAvailable }。
           */
          testSpeechSettings: (settings) => {
            return api.speechTest(sessionId, cwd, settings).then((envelope) => {
              const result = envelope && envelope.result && typeof envelope.result === 'object' ? envelope.result : (envelope || {});
              return {
                ok: result.ok === true,
                message: nonEmpty(result.message) ? String(result.message) : '',
                models: asArray(result.models),
                modelAvailable: result.modelAvailable === true,
              };
            }).catch((err) => {
              const info = errorInfo(err);
              return {
                ok: false,
                message: nonEmpty(info.message) ? String(info.message) : '',
                models: [],
                modelAvailable: false,
              };
            });
          },

          openArtifact: (relativePath) => api.openArtifact(sessionId, cwd, relativePath),
          artifactUrl: (relativePath) => api.artifactUrl(sessionId, cwd, relativePath),

          /** 一键还原：清空当前会话的房间数据，回到全新状态。 */
          reset: () => {
            dispatch({ type: 'busy', key: 'reset' });
            return api.reset(sessionId, cwd).then((envelope) => {
              const norm = normalizeEnvelope(envelope);
              if (norm.state) {
                dispatch({ type: 'load:ok', state: norm.state, files: norm.files || null, progress: norm.progress || null, speech: norm.speech, versionInfo: norm.versionInfo, replace: true });
              } else {
                dispatch({ type: 'load:start' });
              }
              dispatch({ type: 'step:clear', key: 'job' });
              dispatch({ type: 'step:clear', key: 'plan' });
              dispatch({ type: 'step:clear', key: 'report' });
              dispatch({ type: 'step:clear', key: 'optimize' });
              dispatch({ type: 'step:clear', key: 'answer' });
              dispatch({ type: 'plan:model', modelUsed: null });
              dispatch({ type: 'busy', key: '' });
              // 宿主没回 state 时主动再拉一次，避免界面停在“加载中”。
              return norm.state ? envelope : load({ notify: false });
            }).catch((err) => {
              dispatch({ type: 'busy', key: '' });
              dispatch({ type: 'notice', notice: noticeForError(err) });
              return null;
            });
          },

          /** 拉取当前会话的历史归档列表。 */
          loadArchives: () => {
            dispatch({ type: 'busy', key: 'archives' });
            return api.archives(sessionId, cwd).then((envelope) => {
              dispatch({ type: 'archives:ok', archives: envelope && envelope.archives });
              dispatch({ type: 'busy', key: '' });
              return asArray(envelope && envelope.archives);
            }).catch((err) => {
              dispatch({ type: 'archives:err', message: errorInfo(err).message });
              dispatch({ type: 'busy', key: '' });
              return null;
            });
          },

          /** 把当前成果保存为一条归档。 */
          createArchive: () => {
            dispatch({ type: 'busy', key: 'archive' });
            return api.archive(sessionId, cwd).then((envelope) => {
              const archive = envelope && envelope.archive ? envelope.archive : null;
              dispatch({ type: 'busy', key: '' });
              if (archive) {
                dispatch({ type: 'notice', notice: makeNotice('info', '已归档：' + (archive.name || archive.id || ''), 'archived', '') });
              }
              return archive;
            }).catch((err) => {
              dispatch({ type: 'busy', key: '' });
              dispatch({ type: 'notice', notice: noticeForError(err) });
              return null;
            });
          },

          /** 读取一条归档的完整快照（含 state/files），不写入房间 store。 */
          fetchArchive: (id) => {
            dispatch({ type: 'busy', key: 'archive-detail' });
            return api.archiveGet(sessionId, cwd, id).then((envelope) => {
              dispatch({ type: 'busy', key: '' });
              return envelope && envelope.archive ? envelope.archive : null;
            }).catch((err) => {
              dispatch({ type: 'busy', key: '' });
              dispatch({ type: 'notice', notice: noticeForError(err) });
              return null;
            });
          },
          /** 删除一条归档，成功后就地刷新列表。 */
          removeArchive: (id) => {
            const target = String(id || '');
            if (!target) return Promise.resolve(false);
            dispatch({ type: 'busy', key: 'archive-delete' });
            return api.archiveDelete(sessionId, cwd, target).then((envelope) => {
              dispatch({ type: 'busy', key: '' });
              dispatch({ type: 'notice', notice: makeNotice('info', '已删除归档：' + target, 'archiveDeleted', '') });
              return true;
            }).catch((err) => {
              dispatch({ type: 'busy', key: '' });
              dispatch({ type: 'notice', notice: noticeForError(err) });
              return false;
            }).then((ok) => {
              /* 宿主只回删除结果，列表再拉一次，保证与磁盘一致。 */
              self.loadArchives();
              return ok;
            });
          },
          /**
           * 导出浏览器扩展：宿主复制一份到会话目录并回传 zip 的 base64。
           * 界面拿到结果后自己决定"下载 zip"还是"显示路径"。
           * @returns {Promise<object|null>} 信封 { path, files, zipBase64, zipName }。
           */
          exportExtension: () => {
            dispatch({ type: 'busy', key: 'extension' });
            return api.exportExtension(sessionId, cwd).then((envelope) => {
              dispatch({ type: 'busy', key: '' });
              return envelope && envelope.path ? envelope : null;
            }).catch((err) => {
              dispatch({ type: 'busy', key: '' });
              dispatch({ type: 'notice', notice: noticeForError(err) });
              return null;
            });
          },
        };
        return self;
      }, [api, sessionId, cwd, load, mutate]);

      React.useEffect(() => {
        if (sessionId) load({ notify: false });
        return () => {
          if (abortRef.current) {
            try { abortRef.current.abort(); } catch (err) { /* 忽略 */ }
          }
        };
      }, [sessionId, load]);

      return { store: store, api: api, actions: actions, sessionId: sessionId, cwd: cwd, dispatch: dispatch };
    }

    /** /answer 的返回可能是 {score} / {answer:{score}} / {feedback}，逐个兜住。 */
    function extractAnswerScore(envelope, questionId) {
      if (!envelope || typeof envelope !== 'object') return null;
      const direct = envelope.score || envelope.feedback || envelope.evaluation;
      if (direct && typeof direct === 'object') return direct;
      if (envelope.answer && typeof envelope.answer === 'object') {
        const inner = envelope.answer.score || envelope.answer.feedback || envelope.answer.evaluation;
        if (inner && typeof inner === 'object') return inner;
        if (envelope.answer.total !== undefined) return envelope.answer;
      }
      const state = envelope.state;
      if (looksLikeRoomState(state) && state.answers && state.answers[questionId]) {
        return state.answers[questionId].score || null;
      }
      return null;
    }
