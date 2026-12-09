    /* ========================================================================
     * 跨槽位总线 + 两个入口（会话头部胶囊、输入区工具条）
     * ------------------------------------------------------------------------
     * 头部胶囊、输入区工具条和全屏房间分属三个 React 根，宿主之间不共享状态，
     * 因此用一个模块级极简 pub/sub 传递「房间是否打开 / 当前步骤 / 是否答题中」。
     * 它只保存 UI 意图，不保存业务数据（业务数据始终以 /state 为准）。
     * ====================================================================== */
    const ROOM_PANELS = ['resume', 'job', 'rounds', 'report', 'optimize'];
    const STEP_KEYS = ['resume', 'job', 'rounds', 'interview', 'report', 'optimize'];

    const roomBus = (function createRoomBus() {
      let snapshot = {
        open: false,
        panel: 'resume',
        sessionId: '',
        stage: '',
        live: false,
        requestAt: 0,
        answered: 0,
        total: 0,
      };
      const listeners = [];
      return {
        get() {
          return snapshot;
        },
        set(patch) {
          const next = Object.assign({}, snapshot, patch || {});
          if (next.open === snapshot.open
            && next.panel === snapshot.panel
            && next.sessionId === snapshot.sessionId
            && next.stage === snapshot.stage
            && next.live === snapshot.live
            && next.requestAt === snapshot.requestAt
            && next.answered === snapshot.answered
            && next.total === snapshot.total) {
            return snapshot;
          }
          snapshot = next;
          const copy = listeners.slice();
          for (let i = 0; i < copy.length; i += 1) {
            try { copy[i](snapshot); } catch (err) { /* 单个订阅者异常不影响其它 */ }
          }
          return snapshot;
        },
        subscribe(listener) {
          listeners.push(listener);
          return function unsubscribe() {
            const index = listeners.indexOf(listener);
            if (index >= 0) listeners.splice(index, 1);
          };
        },
      };
    })();

    function useRoomBus() {
      const [snapshot, setSnapshot] = React.useState(() => roomBus.get());
      React.useEffect(() => roomBus.subscribe(setSnapshot), []);
      return snapshot;
    }

    /* 同一会话只自动进入一次：用户手动关掉后不再反复拉起 */
    const autoOpenedSessions = {};

    function requestRoomOpen(sessionId, panel) {
      const target = ROOM_PANELS.indexOf(panel) >= 0 ? panel : 'resume';
      roomBus.set({
        open: true,
        panel: target,
        sessionId: sessionId || '',
        requestAt: Date.now(),
      });
    }

    function stageStepIndex(stage) {
      switch (stage) {
        case 'job': return 1;
        case 'rounds': return 2;
        case 'planned':
        case 'interviewing': return 3;
        case 'scored': return 4;
        case 'optimized': return 5;
        default: return 0;
      }
    }

    function readAgentPreset(props) {
      if (!props) return undefined;
      if (typeof props.useProjection === 'function') {
        try {
          const projected = props.useProjection('agentPreset');
          if (projected !== undefined && projected !== null) return projectionId(projected, 2);
        } catch (err) { /* 投影不存在时忽略 */ }
      }
      const direct = props.agentPreset
        || (props.session && props.session.agentPreset)
        || (props.sessionState && props.sessionState.agentPreset)
        || (props.conversation && props.conversation.agentPreset);
      return projectionId(direct, 2);
    }

    /* ------------------------------------------------------------ 预设门禁 */

    const PRESET_ID = 'interview-room';
    /** 插件自身上下文，供组件访问 client 服务（如 uiWorkspace）。 */
    let pluginCtx = null;
    const gateApi = createInterviewApi();
    const presenceCache = new Map();

    /**
     * 判定当前会话是否处于「面试直通室」预设。
     * 优先读槽位注入/投影，取不到时回落到宿主 /presence（服务端权威），
     * 避免客户端猜错预设导致入口整体不渲染。
     */
    function useInterviewGate(props) {
      const sessionId = resolveSessionId(props) || '';
      const hint = readAgentPreset(props) || '';
      const [presence, setPresence] = React.useState(() => (sessionId ? presenceCache.get(sessionId) || null : null));

      React.useEffect(() => {
        if (hint || !sessionId) return undefined;
        const cached = presenceCache.get(sessionId);
        if (cached) {
          setPresence(cached);
          return undefined;
        }
        let alive = true;
        gateApi.presence(sessionId).then((reply) => {
          const value = {
            presetId: reply && typeof reply.presetId === 'string' ? reply.presetId : '',
            enabled: !!(reply && reply.enabled),
          };
          presenceCache.set(sessionId, value);
          if (alive) setPresence(value);
        }).catch(() => {
          const value = { presetId: '', enabled: false };
          presenceCache.set(sessionId, value);
          if (alive) setPresence(value);
        });
        return () => { alive = false; };
      }, [hint, sessionId]);

      let interview = false;
      if (hint) interview = presetIsInterview(hint);
      else if (presence) interview = presetIsInterview(presence.presetId || undefined) || presence.enabled === true;
      return { sessionId: sessionId, interview: interview, resolved: !!(hint || presence) };
    }

    /** 空会话英雄区入口：新会话一建立就能看到「进入面试直通室」。 */
    function HeroEntry(props) {
      const t = pickT(props);
      const gate = useInterviewGate(props);
      if (!gate.interview) return null;
      return h(React.Fragment, null,
        h(StyleSheet, { scope: 'shell', css: SHELL_CSS }),
        h('button', {
          type: 'button',
          className: 'ir-heroEntry',
          title: t('pill.open'),
          onClick: () => requestRoomOpen(gate.sessionId, 'resume'),
        },
          h(IrIcon, { name: 'spark', size: 13, strokeWidth: 1.8 }),
          h('span', null, t('pill.label')),
        ),
      );
    }

    /**
     * 常驻入口（root 作用域，任何页面都能看到）：
     * 会话尚未建立（Hero 草稿态）时槽位不会给 sessionId，用户就没有任何入口，
     * 所以这里放一枚低调的金色悬浮按钮：已选中本预设的会话直接开门；
     * 否则以「面试直通室」预设开一个新会话。
     */
    function PresetLauncher(props) {
      const t = pickT(props);
      const gate = useInterviewGate(props);
      const [busy, setBusy] = React.useState(false);

      const enter = React.useCallback(() => {
        if (gate.sessionId) {
          requestRoomOpen(gate.sessionId, 'resume');
          return;
        }
        const ui = pluginCtx && typeof pluginCtx.get === 'function' ? pluginCtx.get('uiWorkspace') : undefined;
        if (!ui || typeof ui.startSession !== 'function') return;
        setBusy(true);
        try {
          ui.startSession(undefined, { agentPreset: PRESET_ID });
        } finally {
          setTimeout(() => setBusy(false), 1200);
        }
      }, [gate.sessionId]);

      return h(React.Fragment, null,
        h(StyleSheet, { scope: 'shell', css: SHELL_CSS }),
        h('button', {
          type: 'button',
          className: 'ir-fab',
          'data-busy': busy ? '1' : '0',
          title: t('pill.open'),
          'aria-label': t('pill.label'),
          onClick: enter,
        },
          h(IrIcon, { name: 'spark', size: 16, strokeWidth: 1.9 }),
          h('span', { className: 'ir-fabLabel' }, t('pill.label')),
        ),
      );
    }

    const BAR_ITEMS = [
      { key: 'resume', panel: 'resume', label: 'bar.resume', icon: 'resume' },
      { key: 'job', panel: 'job', label: 'bar.job', icon: 'link' },
      { key: 'rounds', panel: 'rounds', label: 'bar.rounds', icon: 'layers' },
      { key: 'report', panel: 'report', label: 'bar.report', icon: 'chart' },
      { key: 'optimize', panel: 'optimize', label: 'bar.optimize', icon: 'wand' },
    ];

    function HeaderPill(props) {
      const t = pickT(props);
      const bus = useRoomBus();
      const gate = useInterviewGate(props);

      /* 选中「面试直通室」后主页面直接进入面试界面：无需点击、也不跳转新会话。
       * 只有当前会话就绪（sessionId 已知）才自动开门。 */
      React.useEffect(() => {
        const id = gate.sessionId || '';
        if (!gate.interview || !id) return;
        if (autoOpenedSessions[id]) return;
        autoOpenedSessions[id] = true;
        requestRoomOpen(id, 'resume');
      }, [gate.interview, gate.sessionId]);

      if (!gate.interview) return null;

      const sessionId = gate.sessionId || '';
      const live = !!bus.live && (!bus.sessionId || !sessionId || bus.sessionId === sessionId);
      const title = live ? t('pill.live') : t('pill.open');

      return h(React.Fragment, null,
        h(StyleSheet, { scope: 'shell', css: SHELL_CSS }),
        h('button', {
          type: 'button',
          className: 'ir-pill',
          'data-live': live ? '1' : '0',
          title: title,
          'aria-label': title,
          onClick: () => requestRoomOpen(sessionId, 'resume'),
        },
          h('span', { className: 'ir-pillGlyph' }, h(IrIcon, { name: 'resume', size: 13, strokeWidth: 1.7 })),
          h('span', { className: 'ir-pillLabel' }, t('pill.label')),
          h('span', { className: 'ir-pillDot', 'data-live': live ? '1' : '0' }),
        ),
      );
    }

    function ComposerBar(props) {
      const t = pickT(props);
      const bus = useRoomBus();
      const gate = useInterviewGate(props);
      const sessionId = gate.sessionId;
      if (!sessionId || !gate.interview) return null;
      const stepIndex = stageStepIndex(bus.stage);

      const chips = BAR_ITEMS.map((item) => {
        const active = bus.open && bus.panel === item.panel;
        return h('button', {
          key: item.key,
          type: 'button',
          className: 'ir-chip',
          'data-active': active ? '1' : '0',
          title: t(item.label),
          'aria-label': t(item.label),
          onClick: () => requestRoomOpen(sessionId, item.panel),
        },
          h(IrIcon, { name: item.icon, size: 12 }),
          h('span', null, t(item.label)),
        );
      });

      const rail = STEP_KEYS.map((key, index) => h('span', {
        key: key,
        className: 'ir-railMiniStep',
        'data-state': index < stepIndex ? 'done' : (index === stepIndex ? 'current' : 'todo'),
      }, t('stage.' + key)));

      return h(React.Fragment, null,
        h(StyleSheet, { scope: 'shell', css: SHELL_CSS }),
        h('div', { className: 'ir-bar', role: 'toolbar', 'aria-label': t('bar.label') },
          h('span', { className: 'ir-barLabel' },
            h('span', { className: 'ir-barGlyph' }, h(IrIcon, { name: 'spark', size: 12, strokeWidth: 1.8 })),
            h('span', null, t('bar.label')),
          ),
          chips,
          h('div', { className: 'ir-railMini', 'aria-hidden': 'true' }, rail),
        ),
      );
    }
