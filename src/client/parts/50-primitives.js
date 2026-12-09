    /* ========================================================================
     * 基础组件
     * ====================================================================== */
    const IR_ICON_PATHS = {
      mic: ['M12 4.2a3 3 0 0 1 3 3V12a3 3 0 0 1-6 0V7.2a3 3 0 0 1 3-3z', 'M5.2 11.4a6.8 6.8 0 0 0 13.6 0', 'M12 18.2V21'],
      micOff: ['M12 4.2a3 3 0 0 1 3 3V12a3 3 0 0 1-6 0V7.2a3 3 0 0 1 3-3z', 'M5.2 11.4a6.8 6.8 0 0 0 13.6 0', 'M12 18.2V21', 'M4 4l16 16'],
      upload: ['M12 16.5V4', 'M7 9l5-5 5 5', 'M4 17.5v1.7a1.3 1.3 0 0 0 1.3 1.3h13.4a1.3 1.3 0 0 0 1.3-1.3v-1.7'],
      link: ['M10.2 13.8a4.2 4.2 0 0 0 5.9 0l2.6-2.6a4.2 4.2 0 0 0-5.9-5.9L11.4 6.7', 'M13.8 10.2a4.2 4.2 0 0 0-5.9 0l-2.6 2.6a4.2 4.2 0 0 0 5.9 5.9l1.4-1.4'],
      layers: ['M12 3.2l8.6 4.8-8.6 4.8L3.4 8 12 3.2z', 'M3.4 12.6L12 17.4l8.6-4.8', 'M3.4 17L12 21.8l8.6-4.8'],
      trash: ['M4.6 7.2h14.8', 'M9.4 7.2V4.8h5.2v2.4', 'M6.4 7.2l.9 12.2a1.2 1.2 0 0 0 1.2 1.1h7a1.2 1.2 0 0 0 1.2-1.1l.9-12.2'],
      chart: ['M4 20.2V9.4', 'M10 20.2V3.8', 'M16 20.2v-6.4', 'M22 20.2H2'],
      wand: ['M12 3.4l1.7 4.4 4.4 1.7-4.4 1.7L12 15.6l-1.7-4.4L5.9 9.5l4.4-1.7L12 3.4z', 'M18.4 15.2l.9 2.3 2.3.9-2.3.9-.9 2.3-.9-2.3-2.3-.9 2.3-.9.9-2.3z'],
      close: ['M6.2 6.2l11.6 11.6', 'M17.8 6.2L6.2 17.8'],
      chevron: ['M9.2 5.8l6.2 6.2-6.2 6.2'],
      download: ['M12 3.8v11.4', 'M7 10.6l5 5 5-5', 'M4.6 20.2h14.8'],
      refresh: ['M20.2 12a8.2 8.2 0 1 1-2.4-5.8', 'M20.4 4.2v4.4h-4.4'],
      check: ['M4.6 12.4l4.9 4.9L19.6 6.8'],
      play: ['M8.4 5.2l10.4 6.8-10.4 6.8V5.2z'],
      stop: ['M7 7h10v10H7z'],
      clock: ['M12 3.4a8.6 8.6 0 1 0 0 17.2 8.6 8.6 0 0 0 0-17.2z', 'M12 7.2V12l3.4 2'],
      resume: ['M5 4.4A1.4 1.4 0 0 1 6.4 3h9.2L19 6.4V20a1.4 1.4 0 0 1-1.4 1.4H6.4A1.4 1.4 0 0 1 5 20V4.4z', 'M8 8.4h6.4', 'M8 12h8', 'M8 15.6h5'],
      target: ['M12 3.4a8.6 8.6 0 1 0 0 17.2 8.6 8.6 0 0 0 0-17.2z', 'M12 7.4a4.6 4.6 0 1 0 0 9.2 4.6 4.6 0 0 0 0-9.2z', 'M12 11.4a.6.6 0 1 0 0 1.2.6.6 0 0 0 0-1.2z'],
      alert: ['M12 3.6l8.8 15.6H3.2L12 3.6z', 'M12 9.2v4.6', 'M12 16.6v.8'],
      spark: ['M12 3.2l1.9 5.1 5.1 1.9-5.1 1.9L12 17.2l-1.9-5.1L5 10.2l5.1-1.9L12 3.2z'],
      send: ['M3.6 11.4L20.4 4l-6.6 16.6-3-6.6-7.2-2.6z', 'M11.4 14l9-10'],
      skip: ['M6 5.4l8 6.6-8 6.6V5.4z', 'M17.4 5.4v13.2'],
      cpu: ['M7.4 7.4h9.2v9.2H7.4z', 'M10 3.4v4', 'M14 3.4v4', 'M10 16.6v4', 'M14 16.6v4', 'M3.4 10h4', 'M3.4 14h4', 'M16.6 10h4', 'M16.6 14h4'],
      archive: ['M3.6 7.2h16.8v12.4a1.4 1.4 0 0 1-1.4 1.4H5a1.4 1.4 0 0 1-1.4-1.4V7.2z', 'M2.6 3.6h18.8v3.6H2.6z', 'M9.4 11.4h5.2', 'M9.4 15h5.2'],
      restore: ['M4 8.2V4.2m0 0h4m-4 0l3.4 3.4', 'M20 15.8A8 8 0 1 1 12 4a8 8 0 0 1 6.4 3.2', 'M12 8.4V12l2.6 1.6'],
      sun: ['M12 7.8a4.2 4.2 0 1 0 0 8.4 4.2 4.2 0 0 0 0-8.4z', 'M12 2.4v2.2', 'M12 19.4v2.2', 'M2.4 12h2.2', 'M19.4 12h2.2', 'M5.3 5.3l1.6 1.6', 'M17.1 17.1l1.6 1.6', 'M18.7 5.3l-1.6 1.6', 'M6.9 17.1L5.3 18.7'],
      moon: ['M20.4 14.6A8.8 8.8 0 0 1 9.4 3.6a8.8 8.8 0 1 0 11 11z'],
      user: ['M12 4.6a3.6 3.6 0 1 0 0 7.2 3.6 3.6 0 0 0 0-7.2z', 'M4.8 20.2a7.2 7.2 0 0 1 14.4 0'],
      sliders: ['M4.6 7.4h9', 'M18.2 7.4h1.2', 'M4.6 16.6h3.2', 'M12.4 16.6h7', 'M15.6 5v4.8', 'M9.8 14.2v4.8'],
      chevronDown: ['M6 9.4l6 6 6-6'],
    };

    function IrIcon(props) {
      const name = props && props.name ? props.name : 'spark';
      const size = props && props.size ? props.size : 16;
      const paths = IR_ICON_PATHS[name] || IR_ICON_PATHS.spark;
      const children = [];
      for (let i = 0; i < paths.length; i += 1) {
        children.push(h('path', { d: paths[i], key: 'p' + i }));
      }
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: props && props.strokeWidth ? props.strokeWidth : 1.6,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
        style: props && props.style ? props.style : undefined,
        className: props && props.className ? props.className : undefined,
      }, children);
    }

    /** 面板最外层错误边界：任何渲染异常都只坏掉一块，不炸掉整个会话。 */
    class IrErrorBoundary extends React.Component {
      constructor(props) {
        super(props);
        this.state = { error: null };
        this.reset = this.reset.bind(this);
      }

      static getDerivedStateFromError(error) {
        return { error: error || new Error('render error') };
      }

      componentDidCatch(error) {
        if (typeof console !== 'undefined' && console.error) {
          console.error('[interview-room] render error', error);
        }
      }

      reset() {
        this.setState({ error: null });
      }

      render() {
        if (!this.state.error) return this.props.children;
        const t = this.props.t || fallbackT;
        const message = this.state.error && this.state.error.message ? String(this.state.error.message) : '';
        return h('div', { className: 'ir-errorBox', role: 'alert' },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 9 } },
            h(IrIcon, { name: 'alert', size: 18, style: { color: '#d9a09a' } }),
            h('strong', { style: { fontSize: 13.5, color: '#f0c9c4' } }, t('error.panelCrashed')),
          ),
          message ? h('div', { className: 'ir-mono', style: { color: 'rgba(240,201,196,.72)', wordBreak: 'break-word' } }, message) : null,
          h('button', { type: 'button', className: 'ir-btn ir-btn--sm', onClick: this.reset }, t('common.retry')),
        );
      }
    }

    function Shimmer(props) {
      const count = props && props.lines ? props.lines : 3;
      const items = [];
      for (let i = 0; i < count; i += 1) {
        items.push(h('div', {
          key: 's' + i,
          className: 'ir-skel',
          style: { width: i === count - 1 ? '64%' : (i % 2 === 0 ? '100%' : '86%'), height: i === 0 ? 18 : 14 },
        }));
      }
      return h('div', { className: 'ir-skelStack', 'aria-hidden': 'true' }, items);
    }

    function InlineBanner(props) {
      const kind = props && (props.kind === 'info' || props.kind === 'success') ? props.kind : 'error';
      const icon = kind === 'info' ? 'spark' : kind === 'success' ? 'check' : 'alert';
      return h('div', { className: 'ir-banner' + (kind === 'error' ? '' : ' ir-banner--' + kind), role: kind === 'error' ? 'alert' : 'status' },
        h(IrIcon, { name: icon, size: 15 }),
        h('span', { className: 'ir-bannerText' }, props && props.text ? props.text : ''),
        props && props.action ? props.action : null,
        props && typeof props.onDismiss === 'function'
          ? h('button', {
            type: 'button',
            className: 'ir-iconBtn',
            style: { width: 22, height: 22, border: 'none', background: 'transparent' },
            onClick: props.onDismiss,
            'aria-label': (props.t || fallbackT)('common.dismiss'),
          }, h(IrIcon, { name: 'close', size: 13 }))
          : null,
      );
    }

    function NoticeStack(props) {
      const notices = asArray(props && props.notices);
      const notice = notices.length ? notices[notices.length - 1] : null;
      const t = (props && props.t) || fallbackT;
      if (!notice) return null;
      return h('div', { style: { marginBottom: 14 } },
        h(InlineBanner, {
          key: notice.id,
          kind: notice.kind,
          text: notice.text,
          t: t,
          onDismiss: () => { if (props && typeof props.onDismiss === 'function') props.onDismiss(notice.id); },
        }),
      );
    }

    function EmptyState(props) {
      const t = (props && props.t) || fallbackT;
      return h('div', { className: 'ir-empty' },
        h('div', { className: 'ir-emptyIcon' }, h(IrIcon, { name: (props && props.icon) || 'spark', size: 24 })),
        h('p', { className: 'ir-emptyTitle' }, (props && props.title) || t('common.emptyTitle')),
        props && props.text ? h('p', { className: 'ir-emptyText' }, props.text) : null,
        props && props.children ? props.children : null,
      );
    }

    function SectionHead(props) {
      return h('div', { className: 'ir-h3' }, (props && props.children) || h('span', null, props && props.title ? props.title : ''));
    }

    function Ring(props) {
      const value = Math.max(0, Math.min(100, Number(props && props.value) || 0));
      const size = (props && props.size) || 78;
      const stroke = (props && props.strokeWidth) || 6;
      const radius = (size - stroke) / 2;
      const circumference = 2 * Math.PI * radius;
      const offset = circumference * (1 - value / 100);
      const color = (props && props.color) || scoreColor(value);
      const center = size / 2;
      return h('div', { className: 'ir-ring' + (size <= 48 ? ' ir-ring--sm' : ''), style: { width: size, height: size } },
        h('svg', { width: size, height: size, viewBox: '0 0 ' + size + ' ' + size, 'aria-hidden': 'true' },
          h('circle', {
            cx: center, cy: center, r: radius, fill: 'none',
            stroke: 'rgba(235,214,176,.13)', strokeWidth: stroke,
          }),
          h('circle', {
            cx: center, cy: center, r: radius, fill: 'none',
            stroke: color, strokeWidth: stroke, strokeLinecap: 'round',
            strokeDasharray: circumference,
            strokeDashoffset: offset,
            transform: 'rotate(-90 ' + center + ' ' + center + ')',
            style: { transition: 'stroke-dashoffset .8s cubic-bezier(.22,.61,.36,1)' },
          }),
        ),
        h('div', { className: 'ir-ringVal' },
          h('span', { className: 'ir-ringNum' }, String(Math.round(value))),
          props && props.caption ? h('span', { className: 'ir-ringUnit' }, props.caption) : null,
        ),
      );
    }

    function BarRow(props) {
      const value = Math.max(0, Math.min(100, Number(props && props.value) || 0));
      return h('div', { className: 'ir-barRow' },
        h('span', { className: 'ir-barName', title: props && props.label ? String(props.label) : '' }, (props && props.label) || ''),
        h('span', { className: 'ir-barTrack' },
          h('span', { className: 'ir-barFill', style: { width: value + '%' } }),
        ),
        h('span', { className: 'ir-barVal' }, String(Math.round(value))),
      );
    }

    function Meter(props) {
      const value = Math.max(0, Math.min(100, Number(props && props.value) || 0));
      return h('span', { className: 'ir-meter' },
        h('span', { className: 'ir-meterTrack' }, h('span', { className: 'ir-meterFill', style: { width: value + '%' } })),
        h('span', { className: 'ir-meterVal' }, String(Math.round(value))),
      );
    }

    function Tag(props) {
      const tone = props && props.tone ? ' ir-tag--' + props.tone : '';
      return h('span', { className: 'ir-tag' + tone, title: props && props.title ? props.title : undefined },
        (props && props.icon) ? h(IrIcon, { name: props.icon, size: 11 }) : null,
        (props && props.children) || '',
      );
    }

    function Kv(props) {
      const empty = props && (props.value === undefined || props.value === null || props.value === '');
      return h('div', { className: 'ir-kv' },
        h('span', { className: 'ir-kvLabel' }, (props && props.label) || ''),
        h('span', { className: 'ir-kvValue', 'data-empty': empty ? '1' : '0', title: empty ? undefined : String(props.value) },
          empty ? ((props && props.emptyText) || '—') : String(props.value)),
      );
    }

    function ProgressDots(props) {
      const items = asArray(props && props.items);
      const current = props && props.current ? String(props.current) : '';
      const t = (props && props.t) || fallbackT;
      return h('div', { className: 'ir-dots', role: 'list' },
        items.map((item) => {
          const id = String(item.id);
          const isCurrent = id === current;
          const answered = !!(item.answered);
          return h('button', {
            key: id,
            type: 'button',
            className: 'ir-dot',
            'data-state': answered ? 'done' : (isCurrent ? 'current' : 'todo'),
            onClick: () => { if (props && typeof props.onSelect === 'function') props.onSelect(id); },
            'aria-label': (item.label || id) + (answered ? '（' + t('interview.answered') + '）' : ''),
            'aria-current': isCurrent ? 'step' : undefined,
            title: item.label || id,
          });
        }),
      );
    }

    /** 每秒刷新的时钟，用于房间内时间展示。 */
    function useNow(intervalMs) {
      const [now, setNow] = React.useState(() => Date.now());
      React.useEffect(() => {
        const id = setInterval(() => setNow(Date.now()), intervalMs || 1000);
        return () => clearInterval(id);
      }, [intervalMs]);
      return now;
    }

    /** 只读的会话时间线展示（开始时间 → 已用时长）。 */
    function useElapsed(startedAt) {
      const now = useNow(1000);
      if (!startedAt) return '';
      const start = typeof startedAt === 'number' ? startedAt : Date.parse(startedAt);
      if (!Number.isFinite(start)) return '';
      return fmtElapsed(start, now);
    }

    /* ========================================================================
     * 弹窗与模型选择
     * ====================================================================== */

    /**
     * 房间内嵌弹窗。Esc 在 window 捕获阶段处理并阻断冒泡，
     * 避免同时触发房间自身的 Esc 关闭（房间监听 document 捕获阶段）。
     */
    function Modal(props) {
      const t = (props && props.t) || fallbackT;
      const onClose = props && typeof props.onClose === 'function' ? props.onClose : null;
      React.useEffect(() => {
        function onKey(event) {
          if (!event || !onClose) return;
          if (event.key !== 'Escape') return;
          if (event.preventDefault) event.preventDefault();
          if (event.stopPropagation) event.stopPropagation();
          onClose();
        }
        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
          window.addEventListener('keydown', onKey, true);
        }
        return () => {
          if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
            window.removeEventListener('keydown', onKey, true);
          }
        };
      }, [onClose]);

      const title = props && props.title ? props.title : t('error.stepTitle');
      return h('div', {
        className: 'ir-modalBackdrop',
        role: 'presentation',
        onMouseDown: (event) => {
          if (onClose && event && event.target === event.currentTarget) onClose();
        },
      },
        h('div', {
          className: 'ir-modal' + (props && props.wide ? ' ir-modal--wide' : ''),
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': title,
        },
          h('div', { className: 'ir-modalHead' },
            h('span', { className: 'ir-modalIcon' }, h(IrIcon, { name: (props && props.icon) || 'alert', size: 17 })),
            h('div', { className: 'ir-fill' },
              h('strong', { className: 'ir-modalTitle' }, title),
              props && props.subtitle ? h('p', { className: 'ir-modalSubtitle' }, props.subtitle) : null
            ),
            onClose
              ? h('button', {
                type: 'button',
                className: 'ir-iconBtn',
                'aria-label': t('common.close'),
                title: t('common.close'),
                onClick: onClose,
              }, h(IrIcon, { name: 'close', size: 14 }))
              : null
          ),
          h('div', { className: 'ir-modalBody' }, props && props.children)
        )
      );
    }

    /** 步骤失败弹窗：失败原因 + 错误码 + 重试。 */
    function StepErrorDialog(props) {
      const t = (props && props.t) || fallbackT;
      const error = props && props.error ? props.error : {};
      const code = error.code ? String(error.code) : '';
      const message = error.message ? String(error.message) : t('error.banner');
      const busy = !!(props && props.busy);
      const onRetry = props && typeof props.onRetry === 'function' ? props.onRetry : null;
      const onClose = props && typeof props.onClose === 'function' ? props.onClose : null;

      return h(Modal, {
        t: t,
        icon: 'alert',
        title: props && props.title ? props.title : t('error.stepTitle'),
        subtitle: props && props.hint ? props.hint : t('error.stepHint'),
        onClose: onClose,
      },
        h('p', { className: 'ir-modalText' }, message),
        code
          ? h('div', { className: 'ir-modalMeta' },
            h('span', { className: 'ir-modalMetaLabel' }, t('error.codeLabel')),
            h('code', { className: 'ir-modalCode' }, code)
          )
          : null,
        props && props.children ? props.children : null,
        h('div', { className: 'ir-modalFoot' },
          onRetry
            ? h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--gold ir-btn--sm',
              disabled: busy,
              onClick: onRetry,
            },
              h(IrIcon, { name: 'refresh', size: 12 }),
              busy ? t('common.loading') : t('error.retryStep')
            )
            : null,
          onClose
            ? h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--sm ir-btn--ghost',
              onClick: onClose,
            }, t('common.close'))
            : null
        )
      );
    }

    /** 模型名只显示最后一段，例如 deepseek-ai/deepseek-v4 → deepseek-v4。 */
    function modelShortName(current) {
      if (!current) return '';
      const id = current.model || current.id || '';
      if (!id) return '';
      const text = String(id);
      const parts = text.split('/');
      return parts[parts.length - 1] || text;
    }

    /** 房间右上角模型胶囊：显示当前模型，点开可切换。 */
    function ModelPill(props) {
      const t = (props && props.t) || fallbackT;
      const current = props && props.current ? props.current : null;
      const models = props && props.models ? props.models : null;
      const providers = asArray(models && models.providers);
      const busy = props && props.busy ? String(props.busy) : '';
      const error = props && props.error ? String(props.error) : '';
      const [open, setOpen] = React.useState(false);
      const [menuPos, setMenuPos] = React.useState(null);
      const rootRef = React.useRef(null);
      const btnRef = React.useRef(null);
      // 菜单通过 portal 挂到 body，避免被房间的卡片/滚动容器压住。
      const menuRef = React.useRef(null);
      const loadedRef = React.useRef(false);

      // 用 fixed 定位把菜单挂到视口，避免被房间的 header/主体层级裁切。
      const placeMenu = React.useCallback(() => {
        const node = btnRef.current;
        if (!node || typeof node.getBoundingClientRect !== 'function') return;
        const rect = node.getBoundingClientRect();
        const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
        const width = Math.min(300, Math.max(220, vw - 24));
        const left = Math.max(8, Math.min(rect.left, vw - width - 8));
        setMenuPos({ top: Math.round(rect.bottom + 8), left: Math.round(left), width: width });
      }, []);

      React.useEffect(() => {
        function onDown(event) {
          if (!open) return;
          const target = event && event.target;
          const node = rootRef.current;
          const menu = menuRef.current;
          const inPill = !!(node && target && typeof node.contains === 'function' && node.contains(target));
          const inMenu = !!(menu && target && typeof menu.contains === 'function' && menu.contains(target));
          if (!inPill && !inMenu) setOpen(false);
        }
        if (typeof document !== 'undefined' && document.addEventListener) {
          document.addEventListener('mousedown', onDown, true);
        }
        return () => {
          if (typeof document !== 'undefined' && document.removeEventListener) {
            document.removeEventListener('mousedown', onDown, true);
          }
        };
      }, [open]);

      React.useEffect(() => {
        if (!open) {
          setMenuPos(null);
          return;
        }
        placeMenu();
        function onViewport() {
          placeMenu();
        }
        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
          window.addEventListener('resize', onViewport);
          // 捕获阶段监听滚动，房间内部任意容器滚动时也能跟随按钮。
          window.addEventListener('scroll', onViewport, true);
        }
        return () => {
          if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
            window.removeEventListener('resize', onViewport);
            window.removeEventListener('scroll', onViewport, true);
          }
        };
      }, [open, placeMenu]);

      React.useEffect(() => {
        if (!open || loadedRef.current) return;
        loadedRef.current = true;
        if (props && typeof props.onLoad === 'function') props.onLoad();
      }, [open]);

      const name = modelShortName(current) || t('model.unknown');
      const loading = busy === 'models';
      const list = providers.length
        ? providers.map((provider) => h('div', { className: 'ir-modelGroup', key: String(provider.id || provider.name || '') },
          h('p', { className: 'ir-modelGroupName' }, provider.name || provider.id || ''),
          asArray(provider.models).map((model) => {
            const active = !!(current
              && String(current.provider) === String(provider.id)
              && String(current.model) === String(model.id));
            return h('button', {
              key: String(model.id || model.name || ''),
              type: 'button',
              className: 'ir-modelItem',
              'data-on': active ? '1' : '0',
              role: 'option',
              'aria-selected': active ? 'true' : 'false',
              disabled: busy === 'model',
              onClick: () => {
                if (props && typeof props.onSelect === 'function') {
                  props.onSelect({ provider: provider.id, model: model.id });
                }
                setOpen(false);
              },
            },
              h('span', { className: 'ir-modelItemName' }, model.name || model.id || ''),
              active ? h(IrIcon, { name: 'check', size: 12 }) : null
            );
          })
        ))
        : null;

      const menuStyle = menuPos
        ? {
          position: 'fixed',
          top: menuPos.top + 'px',
          left: menuPos.left + 'px',
          width: menuPos.width + 'px',
          right: 'auto',
          // 高于房间（ROOM_Z）本身，portal 到 body 后不会被任何卡片压住。
          zIndex: ROOM_Z + 20,
        }
        : { position: 'fixed', top: '0px', left: '0px', visibility: 'hidden', zIndex: ROOM_Z + 20 };

      const menu = open
        ? h('div', {
          className: 'ir-modelMenu',
          // portal 到 body 后脱离 .ir-room 作用域，主题只能靠属性带过去
          'data-theme': props && props.theme === 'light' ? 'light' : 'dark',
          ref: menuRef,
          role: 'listbox',
          'aria-label': t('model.current'),
          style: menuStyle,
        },
          h('div', { className: 'ir-modelMenuHead' },
            h('span', { className: 'ir-modelMenuTitle' }, t('model.current')),
            h('button', {
              type: 'button',
              className: 'ir-iconBtn ir-iconBtn--sm',
              title: t('common.refresh'),
              onClick: () => {
                loadedRef.current = true;
                if (props && typeof props.onLoad === 'function') props.onLoad();
              },
            }, h(IrIcon, { name: 'refresh', size: 11 }))
          ),
          error
            ? h('p', { className: 'ir-modelError' }, error)
            : null,
          loading
            ? h('div', { className: 'ir-modelLoading' },
              h('span', { className: 'ir-pillDot', 'data-live': '1' }),
              h('span', null, t('model.loading'))
            )
            : (list || h('p', { className: 'ir-note' }, t('model.empty')))
        )
        : null;

      // 胶囊在 header 里，卡片会盖住 fixed 菜单：挂到 body 上彻底脱离层级竞争。
      const menuLayer = menu && typeof document !== 'undefined' && ReactDOM && typeof ReactDOM.createPortal === 'function'
        ? ReactDOM.createPortal(menu, document.body)
        : menu;

      return h('div', { className: 'ir-model', ref: rootRef },
        h('button', {
          type: 'button',
          className: 'ir-modelBtn',
          ref: btnRef,
          title: t('model.switch'),
          'aria-haspopup': 'listbox',
          'aria-expanded': open ? 'true' : 'false',
          onClick: () => {
            if (!open) placeMenu();
            setOpen(!open);
          },
        },
          h(IrIcon, { name: 'cpu', size: 13 }),
          h('span', { className: 'ir-modelDot', 'data-live': current ? '1' : '0' }),
          h('span', { className: 'ir-modelName' }, name),
          h(IrIcon, { name: 'chevron', size: 11, className: 'ir-modelChev' })
        ),
        menuLayer
      );
    }
