    /* ========================================================================
     * 插件装配
     * ====================================================================== */

    /**
     * 安全注册槽位：优先 slots.inject(owner, cb)，回调返回值由宿主自动清理；
     * 宿主没有 inject 时退回直接 register，并捕获异常避免整个插件崩掉。
     */
    function mountSlot(ctx, name, id, order, Component) {
      /* 会话作用域槽位由宿主以 inject(sessionId) 回填 props；不声明 inject 时
       * 组件拿到的是空对象，sessionId/preset 都取不到，会导致整体不渲染。 */
      const spec = {
        name: name,
        id: id,
        order: order,
        locale: NS,
        inject: (sessionId) => ({ sessionId: sessionId }),
      };
      try {
        if (ctx && ctx.slots && typeof ctx.slots.inject === 'function') {
          ctx.slots.inject(name, () => ctx.slots.register(spec, Component));
          return;
        }
        if (ctx && ctx.slots && typeof ctx.slots.register === 'function') {
          ctx.slots.register(spec, Component);
        }
      } catch (error) {
        try {
          console.warn('[interview-room] 槽位注册失败：' + name, error);
        } catch (logError) {
          /* 忽略控制台不可用 */
        }
      }
    }

    function apply(ctx) {
      moduleT = makeT(ctx);
      pluginCtx = ctx;

      try {
        if (ctx && ctx.locale && typeof ctx.locale.register === 'function') {
          ctx.effect(() => ctx.locale.register(NS, { zh: zh, en: en }), 'interview-room: dictionaries');
        }
      } catch (error) {
        try { console.warn('[interview-room] 词典注册失败', error); } catch (logError) { /* 忽略 */ }
      }

      /* 进入会话头部：金色胶囊入口 */
      mountSlot(ctx, 'conversation.session.header.utilities', 'interview-room', 40, HeaderPill);
      /* 输入框下方：玻璃工具条 */
      mountSlot(ctx, 'conversation.composer.dock', 'interview-room-bar', 30, ComposerBar);
      /* 空会话英雄区：右侧快捷入口（新会话一建好就能看到） */
      mountSlot(ctx, 'conversation.hero.options', 'interview-room-hero', 60, HeroEntry);
      /* 全屏房间 */
      mountSlot(ctx, 'shell.overlay', 'interview-room-room', 60, InterviewRoom);
    }
