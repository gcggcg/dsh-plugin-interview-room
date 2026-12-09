    /* ========================================================================
     * 面板：评分报告 / 简历优化
     * ====================================================================== */

    function pickArtifactFiles(report, files) {
      const out = { md: '', html: '', pdf: '' };
      const keys = ['md', 'html', 'pdf'];
      const direct = report && report.files && typeof report.files === 'object' ? report.files : null;
      const nested = files && files.report && typeof files.report === 'object' ? files.report : null;
      const loose = files && typeof files === 'object' ? files : null;
      for (let i = 0; i < keys.length; i += 1) {
        const key = keys[i];
        if (direct && nonEmpty(direct[key])) out[key] = direct[key];
        else if (nested && nonEmpty(nested[key])) out[key] = nested[key];
        else if (loose && nonEmpty(loose[key])) out[key] = loose[key];
      }
      return out;
    }

    function pickPlanQuestions(state) {
      const plan = state && state.plan ? state.plan : null;
      const questions = asArray(plan && plan.questions);
      const active = state && state.active ? state.active : null;
      const ids = asArray(active && active.questionIds).map(String);
      if (!ids.length) return questions;
      const map = {};
      for (let i = 0; i < questions.length; i += 1) map[String(questions[i].id)] = questions[i];
      const out = [];
      for (let i = 0; i < ids.length; i += 1) {
        if (map[ids[i]]) out.push(map[ids[i]]);
      }
      return out.length ? out : questions;
    }

    function answerScore(answer) {
      if (!answer || !answer.score) return null;
      return answer.score;
    }

    function scoreOf(answer) {
      const score = answerScore(answer);
      if (!score) return null;
      const value = typeof score.total === 'number' ? score.total : Number(score.total);
      return Number.isFinite(value) ? clamp(value, 0, 100) : null;
    }

    function dimensionEntries(score) {
      const dims = score && score.dimensions && typeof score.dimensions === 'object' ? score.dimensions : {};
      const out = [];
      for (const key of Object.keys(dims)) {
        const value = Number(dims[key]);
        if (Number.isFinite(value)) out.push({ name: key, value: clamp(value, 0, 100) });
      }
      return out;
    }

    function AnswerBlock(props) {
      const t = props.t || fallbackT;
      const value = props.value;
      const empty = !nonEmpty(value);
      return h('div', { className: 'ir-block' },
        h('p', { className: 'ir-blockTitle' }, props.title || ''),
        h('p', { className: 'ir-quote' + (empty ? ' ir-quote--muted' : '') }, empty ? (props.emptyText || t('report.noAnswerText')) : value),
      );
    }

    function AnswerAccordion(props) {
      const t = props.t || fallbackT;
      const question = props.question || {};
      const answer = props.answer || null;
      const score = answerScore(answer);
      const total = scoreOf(answer);
      const open = !!props.open;

      return h('div', { className: 'ir-acc', 'data-open': open ? '1' : '0' },
        h('button', {
          type: 'button',
          className: 'ir-accHead',
          'aria-expanded': open ? 'true' : 'false',
          onClick: () => { if (typeof props.onToggle === 'function') props.onToggle(question.id); },
        },
          h('span', { className: 'ir-accChev' }, h(IrIcon, { name: 'chevron', size: 11 })),
          h('span', { className: 'ir-accQ' }, String(question.question || '')),
          question.round ? h('span', { className: 'ir-badge' }, interpolate(t('report.roundN'), { n: question.round })) : null,
          total !== null
            ? h('span', { className: 'ir-badge ir-badge--gold' }, String(Math.round(total)) + ' ' + t('common.points'))
            : h('span', { className: 'ir-badge' }, t('report.noAnswerText')),
        ),
        open
          ? h('div', { className: 'ir-accBody' },
            h('div', { className: 'ir-grid2', style: { gap: 10 } },
              h(AnswerBlock, { t: t, title: t('report.myAnswer'), value: answer && answer.text, emptyText: t('report.noAnswerText') }),
              h(AnswerBlock, { t: t, title: t('report.reference'), value: question.reference, emptyText: t('common.none') }),
            ),
            total !== null
              ? h('div', { className: 'ir-block', style: { display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap' } },
                h(Ring, { value: total, size: 56, strokeWidth: 5, caption: t('report.score') }),
                h('div', { className: 'ir-dims', style: { minWidth: 200 } },
                  dimensionEntries(score).map((dim) => h('div', { key: dim.name, className: 'ir-dimRow' },
                    h('span', { className: 'ir-dimName' }, dim.name),
                    h('span', { className: 'ir-meterTrack', style: { flex: 1 } }, h('span', { className: 'ir-meterFill', style: { width: dim.value + '%' } })),
                    h('span', { className: 'ir-dimVal' }, String(Math.round(dim.value))),
                  )),
                ),
              )
              : null,
            (score && asArray(score.hit).length) || (score && asArray(score.miss).length)
              ? h('div', { className: 'ir-grid2', style: { gap: 10, marginTop: 2 } },
                h('div', { className: 'ir-block', style: { marginTop: 8 } },
                  h('p', { className: 'ir-blockTitle' }, t('report.hitPoints')),
                  h('div', { className: 'ir-tags' }, asArray(score && score.hit).map((item, i) => h(Tag, { key: 'h' + i, tone: 'green' }, String(item)))),
                ),
                h('div', { className: 'ir-block', style: { marginTop: 8 } },
                  h('p', { className: 'ir-blockTitle' }, t('report.missPoints')),
                  h('div', { className: 'ir-tags' }, asArray(score && score.miss).map((item, i) => h(Tag, { key: 'x' + i, tone: 'rose' }, String(item)))),
                ),
              )
              : null,
            score && nonEmpty(score.betterAnswer)
              ? h(AnswerBlock, { t: t, title: t('interview.reference'), value: score.betterAnswer })
              : null,
            score && asArray(score.advice).length
              ? h('div', { className: 'ir-block' },
                h('p', { className: 'ir-blockTitle' }, t('report.advice')),
                h('ul', { className: 'ir-list' }, asArray(score.advice).map((item, i) => h('li', { key: 'a' + i, className: 'ir-li' }, String(item)))),
              )
              : null,
            score && nonEmpty(score.advice) && typeof score.advice === 'string'
              ? h(AnswerBlock, { t: t, title: t('report.advice'), value: score.advice })
              : null,
          )
          : null,
      );
    }

    /** 评分报告面板。 */
    function ReportPanel(props) {
      const t = props.t || fallbackT;
      const state = props.state || {};
      const report = state.report || null;
      const busy = props.store && props.store.busy === 'report';
      const questions = pickPlanQuestions(state);
      const answers = state.answers || {};
      const answeredCount = questions.filter((q) => answers[String(q.id)] && nonEmpty(answers[String(q.id)].text)).length;
      const artifact = pickArtifactFiles(report, props.files);
      const [openIds, setOpenIds] = React.useState([]);
      // 重新生成报告时先回退 report（只清报告+优化稿，保留作答），再重新生成。
      const [resetting, setResetting] = React.useState(false);

      function generateReport() {
        if (busy || resetting) return;
        const actions = props.actions || {};
        if (!actions.generateReport) return;
        if (!report || !actions.resetStep) {
          actions.generateReport();
          return;
        }
        setResetting(true);
        actions.resetStep('report').then((result) => {
          setResetting(false);
          if (result) actions.generateReport();
        }).catch(() => setResetting(false));
      }

      function toggle(id) {
        const key = String(id);
        setOpenIds((prev) => (prev.indexOf(key) >= 0 ? prev.filter((x) => x !== key) : prev.concat([key])));
      }

      function expandAll() {
        setOpenIds(questions.map((q) => String(q.id)));
      }

      function collapseAll() {
        setOpenIds([]);
      }

      function download(kind) {
        const path = artifact[kind];
        if (!path) {
          if (props.actions && props.actions.openArtifact) { /* 无文件时不跳转 */ }
          return;
        }
        if (props.actions && props.actions.openArtifact) props.actions.openArtifact(path);
      }

      const exportRow = h('div', { className: 'ir-export' },
        h('span', { className: 'ir-exportLabel' }, t('report.export')),
        h('button', { type: 'button', className: 'ir-btn ir-btn--sm', disabled: !artifact.md, onClick: () => download('md') },
          h(IrIcon, { name: 'download', size: 12 }), t('report.exportMd')),
        h('button', { type: 'button', className: 'ir-btn ir-btn--sm', disabled: !artifact.html, onClick: () => download('html') },
          h(IrIcon, { name: 'download', size: 12 }), t('report.exportHtml')),
        h('button', { type: 'button', className: 'ir-btn ir-btn--sm', disabled: !artifact.pdf, onClick: () => download('pdf') },
          h(IrIcon, { name: 'download', size: 12 }), t('report.exportPdf')),
        (!artifact.md && !artifact.html && !artifact.pdf) ? h('span', { className: 'ir-note' }, t('optimize.noFile')) : null,
      );

      if (busy) {
        const task = state.task && state.task.kind === 'report' ? state.task : null;
        return h('div', null,
          h(PanelHeadBlock, { title: t('report.title'), caption: t('report.caption') }),
          h(TaskProgress, {
            t: t,
            task: task,
            placeholder: t('report.generating'),
            hint: t('report.generatingHint'),
          }),
        );
      }

      if (!report) {
        return h('div', null,
          h(PanelHeadBlock, { title: t('report.title'), caption: t('report.caption') }),
          h(EmptyState, { t: t, icon: 'chart', title: t('report.noReport'), text: t('report.noReportHint') },
            h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--gold',
              style: { marginTop: 6 },
              disabled: answeredCount === 0 || resetting,
              onClick: generateReport,
            }, h(IrIcon, { name: 'spark', size: 13 }), t('report.generate')),
            h('span', { className: 'ir-note' }, interpolate(t('report.answeredN'), { n: answeredCount }) + (answeredCount === 0 ? ' · ' + t('report.needAnswers') : '')),
          ),
        );
      }

      const overall = clamp(toInt(report.overallScore, 0), 0, 100);
      const match = clamp(toInt(report.matchScore, 0), 0, 100);
      const roundScores = report.roundScores && typeof report.roundScores === 'object' ? report.roundScores : {};
      const roundKeys = Object.keys(roundScores);

      return h('div', null,
        h(PanelHeadBlock, { title: t('report.title'), caption: t('report.caption') }),
        h('div', { className: 'ir-card', style: { marginBottom: 14 } },
          h('div', { className: 'ir-fbHead' },
            h(Ring, { value: overall, size: 84, strokeWidth: 7, caption: t('report.overall') }),
            h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8, minWidth: 190, flex: 1 } },
              h('div', { style: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' } },
                h('span', { className: 'ir-label' }, t('report.match')),
                h('span', { className: 'ir-big', style: { fontSize: 22 } }, String(match)),
                h(Meter, { value: match }),
              ),
              h('div', { className: 'ir-tags' },
                h(Tag, { tone: 'gold' }, interpolate(t('report.answeredN'), { n: answeredCount })),
                report.createdAt ? h(Tag, null, interpolate(t('report.generatedAt'), { time: fmtTime(Number(report.createdAt)) || fmtDate(Number(report.createdAt)) })) : null,
              ),
            ),
          ),
          nonEmpty(report.summary) ? h('p', { className: 'ir-p', style: { marginTop: 12 } }, report.summary) : null,
        ),
        roundKeys.length
          ? h('div', null,
            h(SectionHead, null, t('report.roundScores')),
            h('div', { className: 'ir-card' },
              roundKeys.map((key) => h(BarRow, {
                key: 'rs' + key,
                label: interpolate(t('report.roundN'), { n: key }),
                value: clamp(toInt(roundScores[key], 0), 0, 100),
              })),
            ),
          )
          : null,
        (asArray(report.strengths).length || asArray(report.risks).length)
          ? h('div', { className: 'ir-grid2', style: { marginTop: 4 } },
            h('div', { style: { marginTop: 16 } },
              h(SectionHead, null, t('report.strengths')),
              h('div', { className: 'ir-tags' }, asArray(report.strengths).map((item, i) => h(Tag, { key: 's' + i, tone: 'green' }, String(item)))),
            ),
            h('div', { style: { marginTop: 16 } },
              h(SectionHead, null, t('report.risks')),
              h('div', { className: 'ir-tags' }, asArray(report.risks).map((item, i) => h(Tag, { key: 'r' + i, tone: 'rose' }, String(item)))),
            ),
          )
          : null,
        asArray(report.suggestions).length
          ? h('div', null,
            h(SectionHead, null, t('report.suggestions')),
            h('ul', { className: 'ir-list' }, asArray(report.suggestions).map((item, i) => {
              const title = item && item.title ? String(item.title) : '';
              const detail = item && item.detail ? String(item.detail) : '';
              const priority = item && item.priority ? String(item.priority) : '';
              return h('li', { key: 'sg' + i, className: 'ir-li' },
                priority ? h('span', { className: 'ir-tag ir-tag--gold', style: { marginRight: 6 } }, priority) : null,
                h('strong', { style: { color: '#efe7d6' } }, title),
                detail ? h('span', { style: { color: 'rgba(214,208,193,.86)' } }, '：' + detail) : null,
              );
            })),
          )
          : null,
        asArray(report.learningPlan).length
          ? h('div', null,
            h(SectionHead, null, t('report.learning')),
            h('ul', { className: 'ir-list' }, asArray(report.learningPlan).map((item, i) => h('li', { key: 'lp' + i, className: 'ir-li' },
              h('strong', { style: { color: '#efe7d6' } }, String(item.topic || '')),
              item.why ? h('span', null, ' · ' + String(item.why)) : null,
              item.how ? h('span', { style: { color: 'rgba(217,178,106,.86)' } }, ' → ' + String(item.how)) : null,
            ))),
          )
          : null,
        h('div', { style: { marginTop: 20 } },
          h(SectionHead, null, t('report.detail')),
          h('div', { className: 'ir-btnRow', style: { marginBottom: 9 } },
            h('button', { type: 'button', className: 'ir-btn ir-btn--sm ir-btn--ghost', onClick: expandAll }, t('report.expandAll')),
            h('button', { type: 'button', className: 'ir-btn ir-btn--sm ir-btn--ghost', onClick: collapseAll }, t('report.collapseAll')),
          ),
          questions.length
            ? questions.map((question) => h(AnswerAccordion, {
              key: String(question.id),
              t: t,
              question: question,
              answer: answers[String(question.id)] || null,
              open: openIds.indexOf(String(question.id)) >= 0,
              onToggle: toggle,
            }))
            : h('p', { className: 'ir-note' }, t('rounds.missing')),
        ),
        h('div', { style: { marginTop: 20 } },
          h(SectionHead, null, t('report.export')),
          exportRow,
          h('div', { className: 'ir-btnRow', style: { marginTop: 10 } },
            h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--sm',
              disabled: busy || resetting,
              onClick: generateReport,
            }, h(IrIcon, { name: 'refresh', size: 12 }), resetting ? t('report.regenerating') : t('report.regenerate')),
            h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--sm ir-btn--gold',
              onClick: () => { if (typeof props.onOpenPanel === 'function') props.onOpenPanel('optimize'); },
            }, h(IrIcon, { name: 'wand', size: 12 }), t('optimize.title')),
          ),
        ),
      );
    }

    /** 简历优化面板。 */
    function OptimizePanel(props) {
      const t = props.t || fallbackT;
      const state = props.state || {};
      const optimized = state.optimized || null;
      const report = state.report || null;
      const busy = props.store && props.store.busy === 'optimize';
      const changes = asArray(optimized && optimized.changes);
      // 优化是最慢的一步，超过 150 秒给出「继续等待 / 重试」的软提示，避免像卡死。
      const nowTick = useNow(5000);
      const [keepWaiting, setKeepWaiting] = React.useState(false);
      const busyAt = props.store && props.store.busyAt ? props.store.busyAt : 0;
      const waited = busy && busyAt ? Math.max(0, Math.floor((nowTick - busyAt) / 1000)) : 0;
      const slow = busy && waited >= 150;
      React.useEffect(() => {
        if (!busy) setKeepWaiting(false);
      }, [busy]);

      const compare = optimized && optimized.compare && typeof optimized.compare === 'object' ? optimized.compare : {};
      const filePath = optimized && nonEmpty(optimized.file) ? optimized.file : '';

      function download(path) {
        if (!path) return;
        if (props.actions && props.actions.openArtifact) props.actions.openArtifact(path);
      }

      // 重新优化时先回退 optimize（只清优化稿与对比文件），再重新生成。
      const [resetting, setResetting] = React.useState(false);

      function runOptimize() {
        if (busy || resetting) return;
        const actions = props.actions || {};
        if (!actions.optimize) return;
        if (!optimized || !actions.resetStep) {
          actions.optimize();
          return;
        }
        setResetting(true);
        actions.resetStep('optimize').then((result) => {
          setResetting(false);
          if (result) actions.optimize();
        }).catch(() => setResetting(false));
      }

      if (busy) {
        const task = state.task && state.task.kind === 'optimize' ? state.task : null;
        const draftSections = task && task.draft && Array.isArray(task.draft.sections) ? task.draft.sections : [];
        return h('div', null,
          h(PanelHeadBlock, { title: t('optimize.title'), caption: t('optimize.caption') }),
          h(TaskProgress, {
            t: t,
            task: task,
            placeholder: t('optimize.generating'),
            hint: t('optimize.generatingHint'),
          },
            /* 已改写的板块实时列出来，让等待过程可见而不是只有转圈。 */
            draftSections.length
              ? h('div', { className: 'ir-taskList' },
                draftSections.slice(-6).map((section, index) => h('div', {
                  key: 'draft' + index,
                  className: 'ir-taskItem',
                },
                  h('span', { className: 'ir-taskItemTitle' }, String(section && section.heading ? section.heading : t('optimize.section'))),
                  h('span', { className: 'ir-taskItemCount' }, String(asArray(section && section.lines).length)),
                )),
              )
              : null,
          ),
          slow && !keepWaiting
            ? h('div', { className: 'ir-slowHint', style: { marginTop: 14 } },
              h('span', null, interpolate(t('optimize.slowHint'), { seconds: waited })),
              h('span', { className: 'ir-spacer' }),
              h('button', {
                type: 'button',
                className: 'ir-btn ir-btn--sm',
                onClick: () => setKeepWaiting(true),
              }, t('optimize.keepWaiting')),
              h('button', {
                type: 'button',
                className: 'ir-btn ir-btn--sm ir-btn--gold',
                onClick: () => { if (props.actions && props.actions.optimize) props.actions.optimize(); },
              }, t('optimize.retry'))
            )
            : null,
        );
      }

      if (!optimized) {
        return h('div', null,
          h(PanelHeadBlock, { title: t('optimize.title'), caption: t('optimize.caption') }),
          h(EmptyState, { t: t, icon: 'wand', title: t('optimize.missing'), text: t('optimize.missingHint') },
            h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--gold',
              style: { marginTop: 6 },
              disabled: resetting,
              onClick: runOptimize,
            }, h(IrIcon, { name: 'wand', size: 13 }), t('optimize.generate')),
            !report ? h('span', { className: 'ir-note' }, t('optimize.needReport')) : null,
          ),
        );
      }

      return h('div', null,
        h(PanelHeadBlock, { title: t('optimize.title'), caption: t('optimize.caption') }),
        h('div', { className: 'ir-card', style: { marginBottom: 14 } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' } },
            h(Tag, { tone: 'green', icon: 'check' }, t('optimize.done')),
            optimized.format ? h(Tag, null, interpolate(t('optimize.fileFormat'), { format: String(optimized.format) })) : null,
            h(Tag, { tone: 'gold' }, interpolate(t('optimize.changeCount'), { count: changes.length })),
            h('span', { className: 'ir-spacer' }),
            filePath ? h('button', { type: 'button', className: 'ir-btn ir-btn--sm ir-btn--gold', onClick: () => download(filePath) },
              h(IrIcon, { name: 'download', size: 12 }), t('optimize.download')) : null,
          ),
          h('p', { className: 'ir-note', style: { marginTop: 8 } }, t('optimize.downloadHint')),
        ),
        changes.length
          ? h('div', null,
            h(SectionHead, null, t('optimize.changes')),
            changes.map((change, index) => h('div', { key: 'chg' + index, className: 'ir-diff' },
              h('div', { className: 'ir-diffTop' },
                h('span', { className: 'ir-diffSection' }, String(change.section || interpolate(t('optimize.section'), { n: index + 1 }))),
                change.reason ? h('span', { className: 'ir-note', style: { marginLeft: 'auto' } }, String(change.reason)) : null,
              ),
              h('div', { className: 'ir-diffGrid' },
                h('div', { className: 'ir-diffCol', 'data-kind': 'before' },
                  h('span', { className: 'ir-diffLabel' }, t('optimize.before')),
                  h('p', { className: 'ir-diffText ir-diffText--before' }, String(change.before || t('common.none'))),
                ),
                h('div', { className: 'ir-diffCol', 'data-kind': 'after' },
                  h('span', { className: 'ir-diffLabel' }, t('optimize.after')),
                  h('p', { className: 'ir-diffText ir-diffText--after' }, String(change.after || t('common.none'))),
                ),
              ),
              change.reason
                ? h('div', { className: 'ir-diffReason' }, h(IrIcon, { name: 'spark', size: 12 }), h('span', null, String(change.reason)))
                : null,
            )),
          )
          : h('p', { className: 'ir-note' }, t('common.empty')),
        h('div', { style: { marginTop: 18 } },
          h(SectionHead, null, t('optimize.compare')),
          h('div', { className: 'ir-export' },
            h('span', { className: 'ir-exportLabel' }, t('optimize.compare')),
            h('button', { type: 'button', className: 'ir-btn ir-btn--sm', disabled: !nonEmpty(compare.md), onClick: () => download(compare.md) }, t('optimize.compareMd')),
            h('button', { type: 'button', className: 'ir-btn ir-btn--sm', disabled: !nonEmpty(compare.html), onClick: () => download(compare.html) }, t('optimize.compareHtml')),
            h('button', { type: 'button', className: 'ir-btn ir-btn--sm', disabled: !nonEmpty(compare.pdf), onClick: () => download(compare.pdf) }, h(IrIcon, { name: 'download', size: 12 }), t('optimize.comparePdf')),
          ),
          h('p', { className: 'ir-note', style: { marginTop: 8 } }, t('optimize.scanHint')),
          h('div', { className: 'ir-btnRow', style: { marginTop: 10 } },
            h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--sm',
              disabled: busy || resetting,
              onClick: runOptimize,
            }, h(IrIcon, { name: 'refresh', size: 12 }), resetting ? t('optimize.regenerating') : t('optimize.regenerate')),
          ),
        ),
      );
    }
