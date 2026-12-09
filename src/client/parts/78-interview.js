    /* ========================================================================
     * 面试进行中
     * ====================================================================== */

    const QUESTION_LIMIT = 180; // 每题 3 分钟
    /** 语音文件上传上限，与宿主 speech.js 的 8MiB 保持一致。 */
    const MAX_AUDIO_FILE_BYTES = 8 * 1024 * 1024;
    /** 常见录音格式；mime 为空时用扩展名推断。 */
    const AUDIO_MIME_BY_EXT = {
      mp3: 'audio/mpeg',
      m4a: 'audio/mp4',
      wav: 'audio/wav',
      webm: 'audio/webm',
      ogg: 'audio/ogg',
      oga: 'audio/ogg',
      opus: 'audio/opus',
      flac: 'audio/flac',
      aac: 'audio/aac',
      amr: 'audio/amr',
    };

    /** 根据文件名推断 MIME，供无法拿到 file.type 的浏览器兜底。 */
    function audioMimeOf(file) {
      const type = file && typeof file.type === 'string' ? file.type.trim().toLowerCase() : '';
      if (type.indexOf('audio/') === 0) return type;
      const name = String(file && file.name ? file.name : '').toLowerCase();
      const dot = name.lastIndexOf('.');
      const ext = dot >= 0 ? name.slice(dot + 1) : '';
      return AUDIO_MIME_BY_EXT[ext] || '';
    }

    function readFileAsBase64(file) {
      return new Promise((resolve, reject) => {
        if (typeof FileReader !== 'function') { reject(new Error('当前浏览器不支持读取本地文件')); return; }
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('读取语音文件失败'));
        reader.onload = () => {
          const result = typeof reader.result === 'string' ? reader.result : '';
          const comma = result.indexOf(',');
          if (comma < 0) { reject(new Error('读取语音文件失败')); return; }
          resolve(result.slice(comma + 1));
        };
        reader.readAsDataURL(file);
      });
    }

    function joinTranscript(existing, addition) {
      const base = nonEmpty(existing) ? String(existing).replace(/\s+$/, '') : '';
      const next = nonEmpty(addition) ? String(addition).trim() : '';
      if (!next) return base;
      if (!base) return next;
      return base + (base.charAt(base.length - 1) === '\n' ? '' : '\n') + next;
    }

    function WaveBars(props) {
      const level = clamp(Number(props.level) || 0, 0, 1);
      const count = props.count || 15;
      const items = [];
      for (let i = 0; i < count; i += 1) {
        const wave = Math.abs(Math.sin(i * 1.35 + level * 9.2));
        items.push({ index: i, height: Math.round(6 + wave * (10 + level * 20)) });
      }
      return h('span', { className: 'ir-wave' },
        items.map((item) => h('span', {
          key: 'w' + item.index,
          className: 'ir-waveBar',
          style: { height: String(item.height) + 'px' },
        })),
      );
    }

    function InterviewTimer(props) {
      const remaining = clamp(Number(props.remaining) || 0, 0, QUESTION_LIMIT);
      const warn = remaining <= 10;
      const percent = (remaining / QUESTION_LIMIT) * 100;
      return h('div', { className: 'ir-timer', 'data-warn': warn ? '1' : '0' },
        h(IrIcon, { name: 'clock', size: 13 }),
        h('span', { className: 'ir-timerVal' }, fmtSeconds(remaining)),
        h('span', { className: 'ir-timerTrack' },
          h('span', { className: 'ir-timerFill', style: { width: percent + '%' } }),
        ),
        warn ? h('span', { className: 'ir-voiceHint' }, props.t ? props.t('interview.timeUp') : fallbackT('interview.timeUp')) : null,
      );
    }

    /**
     * 语音是否真正可用。
     * 宿主返回 speech.settings 时以它为准（用户没启用或没配齐都算不可用），
     * 老宿主没有 settings 时退回 available，保证兼容。
     */
    function speechUsable(speech) {
      if (!speech || typeof speech !== 'object') return false;
      const settings = speech.settings;
      if (settings && typeof settings === 'object') {
        return settings.enabled === true && settings.ready === true;
      }
      return speech.available === true;
    }

    /**
     * 「语音设置」弹窗。
     * ------------------------------------------------------------------
     * 插件要发给别的用户用，语音识别由使用者自己配置（默认关闭），因此：
     *  - 「测试连接」只读当前表单值；宿主连接失败也是 HTTP 200，直接展示 message；
     *  - 「保存」走 /speech/config，成功后由 store 重拉 /state 并关闭本弹窗；
     *  - 关闭（Esc / 遮罩 / 右上角 X）后由调用方把焦点还给触发按钮。
     */
    function VoiceSettingsDialog(props) {
      const t = props.t || fallbackT;
      const actions = props.actions || {};
      const speech = props.speech || {};
      const saved = speech.settings || {};
      const [enabled, setEnabled] = React.useState(saved.enabled === true);
      const [baseUrl, setBaseUrl] = React.useState(saved.baseUrl ? String(saved.baseUrl) : '');
      const [apiKey, setApiKey] = React.useState('');
      const [model, setModel] = React.useState(saved.model ? String(saved.model) : '');
      const [phase, setPhase] = React.useState('idle'); // idle | testing | saving
      const [status, setStatus] = React.useState(null); // { ok, text }
      const firstRef = React.useRef(null);

      React.useEffect(() => {
        const node = firstRef.current;
        if (node && typeof node.focus === 'function') {
          try { node.focus(); } catch (err) { /* 忽略聚焦失败 */ }
        }
      }, []);

      const busy = phase !== 'idle';
      const keyPlaceholder = saved.keyHint ? String(saved.keyHint) : t('speech.apiKeyPlaceholder');

      function readForm() {
        return { enabled: enabled === true, baseUrl: baseUrl, apiKey: apiKey, model: model };
      }

      function runTest() {
        if (busy) return;
        if (!nonEmpty(baseUrl) || !nonEmpty(model)) {
          setStatus({ ok: false, text: t('speech.testEmpty') });
          return;
        }
        setPhase('testing');
        setStatus(null);
        const run = typeof actions.testSpeechSettings === 'function' ? actions.testSpeechSettings(readForm()) : null;
        Promise.resolve(run).then((result) => {
          setPhase('idle');
          const ok = !!(result && result.ok);
          const message = result && nonEmpty(result.message) ? String(result.message) : (ok ? t('speech.testOk') : t('speech.testFail'));
          setStatus({ ok: ok, text: message });
        }).catch((err) => {
          setPhase('idle');
          const info = errorInfo(err);
          setStatus({ ok: false, text: nonEmpty(info.message) ? String(info.message) : t('speech.testFail') });
        });
      }

      function runSave() {
        if (busy) return;
        setPhase('saving');
        setStatus(null);
        const run = typeof actions.saveSpeechSettings === 'function' ? actions.saveSpeechSettings(readForm()) : null;
        Promise.resolve(run).then((result) => {
          setPhase('idle');
          if (!result || !result.ok) {
            setStatus({ ok: false, text: result && nonEmpty(result.message) ? String(result.message) : t('speech.saveFail') });
            return;
          }
          setStatus({ ok: true, text: result.message || t('speech.saved') });
          if (typeof props.onSaved === 'function') props.onSaved();
          else if (typeof props.onClose === 'function') props.onClose();
        }).catch(() => {
          setPhase('idle');
          setStatus({ ok: false, text: t('speech.saveFail') });
        });
      }

      return h(Modal, {
        t: t,
        icon: 'mic',
        title: t('speech.title'),
        subtitle: t('speech.caption'),
        onClose: props.onClose,
      },
        h('div', { className: 'ir-speechForm' },
          h('label', { className: 'ir-switchRow' },
            h('input', {
              ref: firstRef,
              type: 'checkbox',
              className: 'ir-switchInput',
              checked: enabled === true,
              onChange: (event) => setEnabled(!!(event && event.target && event.target.checked)),
            }),
            h('span', { className: 'ir-switchLabel' }, t('speech.enable')),
          ),
          h('div', { className: 'ir-field' },
            h('span', { className: 'ir-fieldLabel' }, t('speech.baseUrl')),
            h('input', {
              type: 'url',
              className: 'ir-input',
              value: baseUrl,
              placeholder: t('speech.baseUrlPlaceholder'),
              spellCheck: false,
              autoComplete: 'off',
              onChange: (event) => setBaseUrl(event && event.target ? event.target.value : ''),
            }),
          ),
          h('div', { className: 'ir-field' },
            h('span', { className: 'ir-fieldLabel' }, t('speech.apiKey')),
            h('input', {
              type: 'password',
              className: 'ir-input',
              value: apiKey,
              placeholder: keyPlaceholder,
              autoComplete: 'off',
              onChange: (event) => setApiKey(event && event.target ? event.target.value : ''),
            }),
          ),
          h('div', { className: 'ir-field', style: { marginBottom: 0 } },
            h('span', { className: 'ir-fieldLabel' }, t('speech.model')),
            h('input', {
              type: 'text',
              className: 'ir-input',
              value: model,
              placeholder: t('speech.modelPlaceholder'),
              spellCheck: false,
              autoComplete: 'off',
              onChange: (event) => setModel(event && event.target ? event.target.value : ''),
            }),
          ),
          status
            ? h('p', { className: 'ir-speechStatus', 'data-ok': status.ok ? '1' : '0', role: 'status' },
              h(IrIcon, { name: status.ok ? 'check' : 'alert', size: 12 }),
              h('span', null, status.text))
            : null,
        ),
        h('div', { className: 'ir-modalFoot' },
          h('button', {
            type: 'button',
            className: 'ir-btn ir-btn--sm',
            disabled: busy,
            onClick: runTest,
          }, h(IrIcon, { name: 'link', size: 12 }), phase === 'testing' ? t('speech.testing') : t('speech.test')),
          h('button', {
            type: 'button',
            className: 'ir-btn ir-btn--sm ir-btn--gold',
            disabled: busy,
            onClick: runSave,
          }, h(IrIcon, { name: busy ? 'clock' : 'check', size: 12 }), phase === 'saving' ? t('speech.saving') : t('speech.save')),
          h('span', { className: 'ir-spacer' }),
          saved.keyHint
            ? h('span', { className: 'ir-note' }, interpolate(t('speech.keySaved'), { hint: saved.keyHint }))
            : null,
        )
      );
    }

    /** 面试进行中面板：答题 / 语音 / 实时评分。 */
    function InterviewPanel(props) {
      const t = props.t || fallbackT;
      const state = props.state || {};
      const store = props.store || {};
      const actions = props.actions || {};
      const active = state.active || null;
      const plan = state.plan || null;
      const answers = state.answers || {};
      const speech = normalizeSpeech(store.speech || state.speech || {});
      const speechAvailable = speechUsable(speech);

      const questionMap = {};
      asArray(plan && plan.questions).forEach((question) => { if (question && question.id !== undefined) questionMap[String(question.id)] = question; });
      let ordered = [];
      if (active && asArray(active.questionIds).length) {
        ordered = asArray(active.questionIds).map((id) => questionMap[String(id)]).filter(Boolean);
      }
      if (!ordered.length) ordered = asArray(plan && plan.questions);

      const activeKey = active ? String(active.startedAt || '') + '|' + asArray(active.questionIds).join(',') : '';
      const [cursor, setCursor] = React.useState(0);
      const [draft, setDraft] = React.useState({});
      const [remaining, setRemaining] = React.useState(QUESTION_LIMIT);
      const [voice, setVoice] = React.useState({ phase: 'idle', level: 0, hint: '', transcript: '' });
      const [showReference, setShowReference] = React.useState(false);
      const textareaRef = React.useRef(null);
      const recorderRef = React.useRef(null);
      const audioInputRef = React.useRef(null);
      const rafRef = React.useRef(0);
      const busy = store.busy || '';
      const answerError = store.stepErrors && store.stepErrors.answer ? store.stepErrors.answer : null;
      /* 语音设置弹窗：打开时记住触发元素，关闭（Esc / 遮罩 / X / 保存成功）后还焦点 */
      const [settingsOpen, setSettingsOpen] = React.useState(false);
      const settingsBtnRef = React.useRef(null);
      const settingsReturnRef = React.useRef(null);

      React.useEffect(() => {
        if (!active) { setCursor(0); return; }
        const ids = asArray(active.questionIds).map(String);
        let index = 0;
        for (let i = 0; i < ids.length; i += 1) {
          const answer = answers[ids[i]];
          if (!answer || !nonEmpty(answer.text)) { index = i; break; }
          index = i;
        }
        setCursor(clamp(index, 0, Math.max(0, ids.length - 1)));
        setDraft({});
        setVoice({ phase: 'idle', level: 0, hint: '', transcript: '' });
      }, [activeKey]);

      const current = ordered.length ? ordered[clamp(cursor, 0, ordered.length - 1)] : null;
      const currentId = current ? String(current.id) : '';

      React.useEffect(() => {
        if (!currentId) return undefined;
        setRemaining(QUESTION_LIMIT);
        const timer = setInterval(() => {
          setRemaining((prev) => (prev > 0 ? prev - 1 : 0));
        }, 1000);
        return () => clearInterval(timer);
      }, [currentId]);

      React.useEffect(() => {
        if (!speechAvailable) return;
        if (textareaRef.current && typeof textareaRef.current.focus === 'function' && !current) textareaRef.current.focus();
      }, [speechAvailable, currentId]);

      React.useEffect(() => {
        if (!speechAvailable) {
          if (textareaRef.current && typeof textareaRef.current.focus === 'function') {
            try { textareaRef.current.focus(); } catch (err) { /* 忽略聚焦失败 */ }
          }
        }
      }, [speechAvailable, currentId]);

      React.useEffect(() => {
        if (voice.phase !== 'recording') return undefined;
        let cancelled = false;
        function tick() {
          if (cancelled) return;
          const recorder = recorderRef.current;
          const level = recorder && typeof recorder.getLevel === 'function' ? recorder.getLevel() : 0;
          setVoice((prev) => (prev.phase === 'recording' ? Object.assign({}, prev, { level: clamp(level, 0, 1) }) : prev));
          rafRef.current = requestAnimationFrame(tick);
        }
        rafRef.current = requestAnimationFrame(tick);
        return () => { cancelled = true; cancelAnimationFrame(rafRef.current); };
      }, [voice.phase]);

      // /state 没带 speech 时补一次探测；失败只提示一次，避免反复请求
      const probeTriedRef = React.useRef('');
      React.useEffect(() => {
        if (!activeKey) return;
        if (store.speech && typeof store.speech.available === 'boolean') return;
        if (probeTriedRef.current === activeKey) return;
        probeTriedRef.current = activeKey;
        if (typeof actions.probeSpeech === 'function') actions.probeSpeech();
      }, [activeKey, store.speech, actions]);

      const currentAnswer = current ? answers[currentId] : null;
      const score = answerScore(currentAnswer);
      const total = scoreOf(currentAnswer);
      const currentText = draft[currentId] !== undefined ? draft[currentId] : (currentAnswer && currentAnswer.text ? currentAnswer.text : '');
      const answeredCount = ordered.filter((question) => {
        const answer = answers[String(question.id)];
        return answer && nonEmpty(answer.text);
      }).length;
      const allDone = ordered.length > 0 && answeredCount >= ordered.length;

      function goTo(index) {
        const nextIndex = clamp(index, 0, Math.max(0, ordered.length - 1));
        setCursor(nextIndex);
        setDraft((prev) => {
          const copy = Object.assign({}, prev);
          /* 保留草稿，切换题目时不清空 */
          return copy;
        });
        setVoice({ phase: 'idle', level: 0, hint: '', transcript: '' });
      }

      function ensureRecorder() {
        if (!recorderRef.current) recorderRef.current = createVoiceRecorder();
        return recorderRef.current;
      }

      function voiceErrorText(error) {
        if (isApiError(error)) {
          if (error.code === 'LLM_UNAVAILABLE') return t('interview.voiceUnavailable');
          if (error.code === 'no_media' || error.code === 'VoiceError') return t('interview.voiceDenied');
          if (nonEmpty(error.message)) return error.message;
        }
        return t('interview.voiceFail');
      }

      /** 打开语音设置：记住触发元素（麦克风或设置按钮），关闭时还焦点。 */
      function openVoiceSettings() {
        const doc = typeof document !== 'undefined' ? document : null;
        const active = doc && doc.activeElement ? doc.activeElement : null;
        const body = doc && doc.body ? doc.body : null;
        settingsReturnRef.current = active && active !== body ? active : settingsBtnRef.current;
        setSettingsOpen(true);
      }

      function closeVoiceSettings() {
        setSettingsOpen(false);
        const target = settingsReturnRef.current || settingsBtnRef.current;
        settingsReturnRef.current = null;
        if (target && typeof target.focus === 'function') {
          try { target.focus(); } catch (err) { /* 忽略聚焦失败 */ }
        }
      }

      function startVoice() {
        if (!speechAvailable || voice.phase === 'recording' || voice.phase === 'transcribing' || busy === 'answer') return;

        let recorder = null;
        try { recorder = ensureRecorder(); } catch (err) { recorder = null; }
        if (!recorder || !recorder.support()) {
          setVoice({ phase: 'idle', level: 0, hint: t('interview.voiceUnavailable'), transcript: '' });
          return;
        }
        setVoice({ phase: 'preparing', level: 0, hint: '', transcript: '' });
        Promise.resolve(recorder.start()).then(() => {
          setVoice({ phase: 'recording', level: 0, hint: '', transcript: '' });
        }).catch((error) => {
          setVoice({ phase: 'idle', level: 0, hint: voiceErrorText(error), transcript: '' });
        });
      }

      /** 把转写文本追加到当前题草稿，并给出可读提示。 */
      function applyTranscript(text) {
        setDraft((prev) => {
          const copy = Object.assign({}, prev);
          copy[currentId] = joinTranscript(copy[currentId], text);
          return copy;
        });
        setVoice({ phase: 'idle', level: 0, hint: '', transcript: text });
        if (textareaRef.current && typeof textareaRef.current.focus === 'function') {
          try { textareaRef.current.focus(); } catch (err) { /* 忽略聚焦失败 */ }
        }
      }

      /** 统一转写入口：麦克风录音与上传的语音文件走同一条链路。 */
      function transcribeAudio(recording, emptyHint) {
        setVoice((prev) => Object.assign({}, prev, { phase: 'transcribing', level: 0, hint: '' }));
        Promise.resolve()
          .then(() => {
            if (!recording || !nonEmpty(recording.audioBase64)) {
              setVoice({ phase: 'idle', level: 0, hint: emptyHint || t('interview.voiceEmpty'), transcript: '' });
              return null;
            }
            return actions.transcribe ? actions.transcribe(recording) : Promise.reject(new InterviewApiError('LLM_UNAVAILABLE', t('interview.voiceUnavailable')));
          }).then((result) => {
            if (result === null || result === undefined) return;
            const text = result && typeof result.text === 'string' ? result.text : '';
            if (!nonEmpty(text)) {
              setVoice({ phase: 'idle', level: 0, hint: emptyHint || t('interview.voiceEmpty'), transcript: '' });
              return;
            }
            applyTranscript(text);
          }).catch((error) => {
            setVoice({ phase: 'idle', level: 0, hint: voiceErrorText(error), transcript: '' });
          });
      }

      function stopVoice(cancelled) {
        const recorder = recorderRef.current;
        if (!recorder || (voice.phase !== 'recording' && voice.phase !== 'preparing')) return;
        if (cancelled) {
          try { recorder.cancel(); } catch (err) { /* 忽略取消失败 */ }
          setVoice({ phase: 'idle', level: 0, hint: '', transcript: '' });
          return;
        }
        setVoice((prev) => Object.assign({}, prev, { phase: 'transcribing', level: 0 }));
        Promise.resolve(recorder.stop()).then((recording) => {
          transcribeAudio(recording, t('interview.voiceEmpty'));
        });
      }

      /** 选择本地语音文件 → 读取为 base64 → 走同一 ASR 接口转写。 */
      function pickAudioFile() {
        if (busy === 'answer' || voice.phase === 'transcribing') return;
        if (!speechAvailable) { openVoiceSettings(); return; }
        const input = audioInputRef.current;
        if (!input || typeof input.click !== 'function') return;
        input.value = '';
        input.click();
      }

      function handleAudioFile(event) {
        const file = event && event.target && event.target.files ? event.target.files[0] : null;
        if (!file) return;
        if (file.size > MAX_AUDIO_FILE_BYTES) {
          setVoice({ phase: 'idle', level: 0, hint: t('interview.audioTooLarge'), transcript: '' });
          return;
        }
        const mime = audioMimeOf(file);
        if (!mime) {
          setVoice({ phase: 'idle', level: 0, hint: t('interview.audioTypeError'), transcript: '' });
          return;
        }
        setVoice({ phase: 'transcribing', level: 0, hint: t('interview.audioUploading'), transcript: '' });
        readFileAsBase64(file).then((audioBase64) => {
          transcribeAudio({ audioBase64: audioBase64, mime: mime, language: 'zh' }, t('interview.audioEmpty'));
        }).catch((error) => {
          setVoice({ phase: 'idle', level: 0, hint: voiceErrorText(error), transcript: '' });
        });
      }

      function submitAnswer() {
        if (!current || busy === 'answer') return;
        const text = String(currentText || '').trim();
        if (!nonEmpty(text)) {
          setVoice({ phase: 'idle', level: 0, hint: t('interview.emptyAnswer'), transcript: '' });
          if (textareaRef.current && typeof textareaRef.current.focus === 'function') {
            try { textareaRef.current.focus(); } catch (err) { /* 忽略聚焦失败 */ }
          }
          return;
        }
        const input = nonEmpty(voice.transcript) ? 'voice' : 'text';
        if (actions.submitAnswer) actions.submitAnswer({ questionId: current.id, text: text, input: input });
        setVoice({ phase: 'idle', level: 0, hint: '', transcript: '' });
      }

      /**
       * 全部提交：把每道题「草稿优先、已提交兜底」的文本一起交给宿主评分。
       * 这样即使只点了最后一题的提交，前面写过的答案也不会被当成未作答。
       * @returns {void}
       */
      function submitAll() {
        if (busy === 'answer') return;
        const payload = {};
        let count = 0;
        for (const item of ordered) {
          const id = String(item.id);
          const existing = answers[id];
          const raw = draft[id] !== undefined
            ? draft[id]
            : (existing && typeof existing.text === 'string' ? existing.text : '');
          const text = String(raw || '').trim();
          if (text !== '') {
            payload[id] = text;
            count += 1;
          }
        }
        if (count === 0) {
          setVoice({ phase: 'idle', level: 0, hint: t('interview.emptyAnswer'), transcript: '' });
          return;
        }
        if (actions.submitAllAnswers) actions.submitAllAnswers({ answers: payload });
      }

      if (!active || !ordered.length) {
        return h('div', null,
          h(PanelHeadBlock, { title: t('interview.title'), caption: t('interview.caption') }),
          h(EmptyState, { t: t, icon: 'target', title: t('interview.noActive'), text: t('interview.startHint') },
            h('button', {
              type: 'button',
              className: 'ir-btn ir-btn--gold',
              style: { marginTop: 6 },
              onClick: () => { if (typeof props.onOpenPanel === 'function') props.onOpenPanel('rounds'); },
            }, h(IrIcon, { name: 'play', size: 13 }), t('interview.goRounds')),
          ),
        );
      }

      const micState = voice.phase === 'recording' ? 'recording' : (voice.phase === 'transcribing' ? 'transcribing' : undefined);
      /* 未启用语音时按钮文案改成「启用语音输入」，点击进入设置而不是提示按住说话 */
      const micLabel = !speechAvailable
        ? t('speech.enable')
        : (voice.phase === 'recording'
          ? t('interview.voiceRecording')
          : (voice.phase === 'transcribing' ? t('interview.voiceTranscribing') : (voice.phase === 'preparing' ? t('interview.voicePreparing') : t('interview.voiceHold'))));
      const progressItems = ordered.map((question, index) => {
        const answer = answers[String(question.id)];
        return { id: String(question.id), label: 'Q' + (index + 1), answered: !!(answer && nonEmpty(answer.text)) };
      });

      const dots = h(ProgressDots, {
        items: progressItems,
        current: clamp(cursor, 0, ordered.length - 1),
        onSelect: goTo,
        t: t,
      });

      const feedback = score
        ? h('div', { className: 'ir-feedback' },
          h('div', { className: 'ir-fbHead' },
            h(Ring, { value: total === null ? 0 : total, size: 64, strokeWidth: 6, caption: t('interview.score') }),
            h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6, minWidth: 180, flex: 1 } },
              h('div', { className: 'ir-dims' }, dimensionEntries(score).map((dim) => h('div', { key: 'd' + dim.name, className: 'ir-dimRow' },
                h('span', { className: 'ir-dimName' }, dim.name),
                h('span', { className: 'ir-meterTrack', style: { flex: 1 } },
                  h('span', { className: 'ir-meterFill', style: { width: dim.value + '%' } }),
                ),
                h('span', { className: 'ir-dimVal' }, String(Math.round(dim.value))),
              ))),
            ),
          ),
          (asArray(score.strengths).length || asArray(score.gaps).length)
            ? h('div', { className: 'ir-grid2', style: { gap: 10 } },
              h('div', { className: 'ir-block' },
                h('p', { className: 'ir-blockTitle' }, t('interview.strengths')),
                h('div', { className: 'ir-tags' }, asArray(score.strengths).map((item, i) => h(Tag, { key: 'st' + i, tone: 'green' }, String(item)))),
              ),
              h('div', { className: 'ir-block' },
                h('p', { className: 'ir-blockTitle' }, t('interview.gaps')),
                h('div', { className: 'ir-tags' }, asArray(score.gaps).map((item, i) => h(Tag, { key: 'gp' + i, tone: 'rose' }, String(item)))),
              ),
            )
            : null,
          (asArray(score.hit).length || asArray(score.miss).length)
            ? h('div', { className: 'ir-grid2', style: { gap: 10 } },
              asArray(score.hit).length ? h('div', { className: 'ir-block' },
                h('p', { className: 'ir-blockTitle' }, t('interview.hits')),
                h('div', { className: 'ir-tags' }, asArray(score.hit).map((item, i) => h(Tag, { key: 'h' + i, tone: 'green' }, String(item)))),
              ) : null,
              asArray(score.miss).length ? h('div', { className: 'ir-block' },
                h('p', { className: 'ir-blockTitle' }, t('interview.misses')),
                h('div', { className: 'ir-tags' }, asArray(score.miss).map((item, i) => h(Tag, { key: 'm' + i, tone: 'rose' }, String(item)))),
              ) : null,
            )
            : null,
          (score && nonEmpty(score.advice)) || (score && nonEmpty(score.betterAnswer)) || (current && nonEmpty(current.reference))
            ? h('div', { className: 'ir-block' },
              h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
                h('p', { className: 'ir-blockTitle', style: { margin: 0 } }, t('interview.reference')),
                h('button', { type: 'button', className: 'ir-btn ir-btn--sm ir-btn--ghost', onClick: () => setShowReference((prev) => !prev) },
                  showReference ? t('common.close') : t('common.show')),
              ),
              showReference
                ? h('div', null,
                  score && nonEmpty(score.advice) ? h('p', { className: 'ir-p' }, score.advice) : null,
                  score && nonEmpty(score.betterAnswer) ? h('p', { className: 'ir-quote' }, score.betterAnswer) : null,
                  current && nonEmpty(current.reference) && !(score && nonEmpty(score.betterAnswer)) ? h('p', { className: 'ir-quote' }, current.reference) : null,
                )
                : null,
            )
            : null,
        )
        : null;

      return h('div', null,
        h(PanelHeadBlock, { title: t('interview.title'), caption: t('interview.caption') }),
        h('div', { className: 'ir-qCard' },
          h('div', { className: 'ir-qHead' },
            h('span', { className: 'ir-badges' },
              h('span', { className: 'ir-badge ir-badge--gold' }, interpolate(t('interview.questionN'), { n: cursor + 1, total: ordered.length })),
              current.round ? h('span', { className: 'ir-badge' }, interpolate(t('interview.roundBadge'), { n: current.round })) : null,
              current.category ? h('span', { className: 'ir-badge' }, String(current.category)) : null,
            ),
            h(InterviewTimer, { remaining: remaining, t: t }),
          ),
          h('div', { className: 'ir-qBody' },
            h('span', { className: 'ir-qIndex' }, pad2(cursor + 1)),
            h('h4', { className: 'ir-qTitle' }, String(current.question || '')),
          ),
          dots,
          h('div', { className: 'ir-answerArea' },
            h('textarea', {
              ref: textareaRef,
              className: 'ir-textarea ir-textarea--tall',
              value: currentText,
              placeholder: t('interview.answerPlaceholder'),
              onChange: (event) => {
                const value = event && event.target ? event.target.value : '';
                setDraft((prev) => { const copy = Object.assign({}, prev); copy[currentId] = value; return copy; });
              },
            }),
            h('div', { className: 'ir-voiceRow' },
              h('button', {
                type: 'button',
                className: 'ir-mic',
                'data-state': micState,
                /* 未启用语音时不真 disabled：保留可点，点击打开「语音设置」 */
                'data-locked': speechAvailable ? undefined : '1',
                'aria-disabled': speechAvailable ? undefined : 'true',
                'aria-haspopup': speechAvailable ? undefined : 'dialog',
                disabled: voice.phase === 'transcribing' || busy === 'answer',
                title: speechAvailable ? t('interview.voiceHold') : t('speech.disabledHint'),
                onPointerDown: (event) => {
                  if (event && event.preventDefault) event.preventDefault();
                  if (!speechAvailable) { openVoiceSettings(); return; }
                  startVoice();
                },
                onPointerUp: (event) => { if (event && event.preventDefault) event.preventDefault(); stopVoice(false); },
                onPointerLeave: () => { if (voice.phase === 'recording' || voice.phase === 'preparing') stopVoice(true); },
                onPointerCancel: () => { if (voice.phase === 'recording' || voice.phase === 'preparing') stopVoice(true); },
              },
                h(IrIcon, { name: speechAvailable ? 'mic' : 'micOff', size: 16 }),
                h('span', { className: 'ir-voiceState' }, micLabel),
              ),
              h('button', {
                ref: settingsBtnRef,
                type: 'button',
                className: 'ir-btn ir-btn--sm ir-voiceSettings',
                'aria-haspopup': 'dialog',
                'aria-expanded': settingsOpen ? 'true' : 'false',
                title: t('speech.title'),
                onClick: openVoiceSettings,
              }, h(IrIcon, { name: 'cpu', size: 12 }), t('speech.title')),
              h('button', {
                type: 'button',
                className: 'ir-btn ir-btn--sm ir-btn--ghost ir-voiceUpload',
                disabled: voice.phase === 'transcribing' || busy === 'answer',
                title: t('interview.voiceUploadHint'),
                onClick: pickAudioFile,
              }, h(IrIcon, { name: 'upload', size: 12 }),
                voice.phase === 'transcribing' && voice.hint === t('interview.audioUploading')
                  ? t('interview.audioUploading')
                  : t('interview.voiceUpload')),
              h('input', {
                ref: audioInputRef,
                type: 'file',
                accept: 'audio/*,.mp3,.m4a,.wav,.webm,.ogg,.oga,.opus,.flac,.aac,.amr',
                style: { display: 'none' },
                tabIndex: -1,
                'aria-hidden': 'true',
                onChange: handleAudioFile,
              }),
              voice.phase === 'recording' ? h(WaveBars, { level: voice.level }) : null,
              !speechAvailable
                ? h('span', { className: 'ir-voiceHint' }, speech.hint || t('speech.disabledHint'))
                : null,
              voice.hint ? h('span', { className: 'ir-voiceHint' }, voice.hint) : null,
              h('span', { className: 'ir-nowrap ir-note', style: { marginLeft: 'auto' } },
                interpolate(t('interview.answerCharCount'), { count: String(currentText || '').length }),
              ),
            ),
            h('div', { className: 'ir-btnRow', style: { marginTop: 10 } },
              h('button', {
                type: 'button',
                className: 'ir-btn ir-btn--gold',
                disabled: busy === 'answer',
                onClick: submitAnswer,
              }, h(IrIcon, { name: busy === 'answer' ? 'clock' : 'send', size: 13 }),
                busy === 'answer' ? t('interview.submitting') : t('interview.submit')),
              h('button', {
                type: 'button',
                className: 'ir-btn ir-btn--ghost',
                disabled: cursor <= 0,
                onClick: () => goTo(cursor - 1),
              }, t('interview.prev')),
              h('button', {
                type: 'button',
                className: 'ir-btn',
                disabled: cursor >= ordered.length - 1,
                onClick: () => goTo(cursor + 1),
              }, t('interview.next')),
              h('button', {
                type: 'button',
                className: 'ir-btn ir-btn--ghost',
                disabled: cursor >= ordered.length - 1,
                onClick: () => goTo(cursor + 1),
              }, t('interview.skip')),
              h('button', {
                type: 'button',
                className: 'ir-btn ir-btn--ghost',
                title: t('interview.submitAllHint'),
                disabled: busy === 'answer',
                onClick: submitAll,
              }, h(IrIcon, { name: busy === 'answer' ? 'clock' : 'layers', size: 13 }), t('interview.submitAll')),
              h('span', { className: 'ir-spacer' }),
              h('span', { className: 'ir-note' }, interpolate(t('interview.answeredCount'), { done: answeredCount, total: ordered.length })),
            ),
          ),
        ),
        feedback,
        allDone
          ? h('div', { className: 'ir-card ir-fill', style: { marginTop: 14, borderColor: 'rgba(217,178,106,.35)' } },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' } },
              h('span', { className: 'ir-badge ir-badge--gold' }, h(IrIcon, { name: 'check', size: 11 }), t('interview.answered')),
              h('strong', { style: { color: '#f2d59a', fontSize: 16 } }, t('interview.reportReady')),
              h('span', { className: 'ir-spacer' }),
              h('button', {
                type: 'button',
                className: 'ir-btn ir-btn--gold',
                disabled: busy === 'report',
                onClick: () => { if (actions.generateReport) actions.generateReport(); },
              }, h(IrIcon, { name: 'chart', size: 13 }), busy === 'report' ? t('interview.reporting') : t('interview.generateReport')),
              h('button', {
                type: 'button',
                className: 'ir-btn',
                onClick: () => { if (typeof props.onOpenPanel === 'function') props.onOpenPanel('report'); },
              }, t('interview.viewReport')),
            ),
          )
          : null,
        settingsOpen
          ? h(VoiceSettingsDialog, {
            t: t,
            speech: speech,
            actions: actions,
            onClose: closeVoiceSettings,
            onSaved: closeVoiceSettings,
          })
          : null,
        answerError
          ? h(StepErrorDialog, {
            t: t,
            error: answerError,
            busy: busy === 'answer',
            title: t('interview.submit'),
            onRetry: () => {
              if (actions.dismissStepError) actions.dismissStepError('answer');
              submitAnswer();
            },
            onClose: () => { if (actions.dismissStepError) actions.dismissStepError('answer'); },
          })
          : null,
      );
    }
