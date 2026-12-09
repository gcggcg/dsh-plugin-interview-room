    /* ========================================================================
     * 传输层：统一信封、超时、错误归一、录音与 WAV 打包
     * ------------------------------------------------------------------------
     * 宿主约定：所有接口都是 POST + JSON，返回 { ok:true, ...service } 或
     * HTTP 4xx/5xx + { ok:false, error:{ code, message } }。AI 类调用可能跑上
     * 一到三分钟，因此每个请求都带 AbortController 超时，且允许外部传入
     * signal（例如切换会话或关闭房间时整体取消）。
     * ====================================================================== */
    const API_BASE = '/api/interview-room';

/**
 * Uint8Array → base64。分块拼接，避免大数组触发栈溢出。
 * @param {Uint8Array} bytes - 原始字节。
 * @returns {string} base64 文本。
 */
function bytesToBase64(bytes) {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
  }
  if (typeof btoa === 'function') return btoa(binary);
  return Buffer.from(bytes).toString('base64');
}

/**
 * 从 /upload/init 的响应里取出上传会话。
 * 宿主可能直接回 `{ ok, uploadId, chunkSize }`，也可能包一层 `data`，两种都要认。
 * @param {*} created - 宿主响应。
 * @returns {{ uploadId: string, chunkSize: number }} 上传会话；缺 uploadId 时为空串。
 */
function readUploadSession(created) {
  const view = created && typeof created === 'object' ? created : {};
  const nested = view.data && typeof view.data === 'object' ? view.data : view;
  const uploadId = nested.uploadId ? String(nested.uploadId) : (view.uploadId ? String(view.uploadId) : '');
  const size = Number(nested.chunkSize || view.chunkSize || 0);
  return { uploadId: uploadId, chunkSize: size > 0 ? size : 262144 };
}

/**
 * 读取 Blob 分片并编码成 base64。
 * @param {Blob} blob - 分片。
 * @returns {Promise<string>} base64 文本。
 */
function readBlobBase64(blob) {
  if (blob && typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer().then((buffer) => bytesToBase64(new Uint8Array(buffer)));
  }
  return Promise.resolve('');
}

/**
 * 面包屑：发出去就不管，用于界面卡死时留下最后的执行位置。
 * @param {string} message - 要记录的文字。
 * @returns {void}
 */
function diag(message) {
  try {
    fetch(API_BASE + '/diag', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ msg: String(message ?? '').slice(0, 400) }),
      keepalive: true,
    }).catch(() => {});
  } catch (err) { /* 诊断失败不能影响业务 */ }
}

    const TIMEOUT = {
      state: 30000,
      presence: 20000,
      speech: 30000,
      speechConfig: 20000,
      speechTest: 30000,
      uploadInit: 20000,
      uploadChunk: 60000,
      rounds: 60000,
      plan: 900000,
      resume: 150000,
      job: 150000,
      start: 180000,
      answer: 180000,
      report: 240000,
      optimize: 900000,
      transcribe: 150000,
      reset: 30000,
      resetStep: 30000,
      artifact: 60000,
      models: 20000,
      model: 20000,
      settings: 60000,
      browserBridge: 15000,
      archive: 60000,
      archives: 30000,
      archiveGet: 30000,
      archiveDelete: 30000,
      extension: 30000,
    };

    /** 统一错误对象：code/message 直接来自宿主，可原样展示。 */
    function InterviewApiError(code, message, extra) {
      const err = extra instanceof Error ? extra : new Error(message || '');
      err.name = 'InterviewApiError';
      err.code = code || 'unknown';
      err.message = message || err.message || 'interview-room error';
      err.status = extra && typeof extra.status === 'number' ? extra.status : 0;
      err.timedOut = !!(extra && extra.timedOut);
      err.hint = extra && extra.hint ? extra.hint : '';
      return err;
    }

    function isApiError(err) {
      return !!err && err.name === 'InterviewApiError';
    }

    function buildQuery(params) {
      const list = [];
      for (const key of Object.keys(params || {})) {
        const value = params[key];
        if (value === undefined || value === null || value === '') continue;
        list.push(encodeURIComponent(key) + '=' + encodeURIComponent(String(value)));
      }
      return list.length ? '?' + list.join('&') : '';
    }

    /**
     * 低层请求。返回完整信封（{ ok, ...payload }）；失败时抛 InterviewApiError。
     */
    function interviewRequest(method, path, options) {
      const opts = options || {};
      const timeoutMs = typeof opts.timeoutMs === 'number' && opts.timeoutMs > 0 ? opts.timeoutMs : 60000;
      const url = API_BASE + path + buildQuery(opts.query);
      const controller = typeof AbortController === 'function' ? new AbortController() : null;
      const externalSignal = opts.signal || null;
      let timer = null;
      let timedOut = false;
      let detach = null;

      if (controller && externalSignal) {
        if (externalSignal.aborted) controller.abort();
        else {
          const onAbort = () => {
            try { controller.abort(); } catch (e) { /* 忽略 */ }
          };
          externalSignal.addEventListener('abort', onAbort);
          detach = () => externalSignal.removeEventListener('abort', onAbort);
        }
      }

      const init = {
        method: method,
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      };
      if (opts.body !== undefined && opts.body !== null) {
        init.headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(opts.body);
      } else if (opts.raw !== undefined && opts.raw !== null) {
        /* 原始字节（简历文件）直接作为请求体：不经过 base64，避免几十 MB 字符串
           在渲染进程里反复复制造成页面假死。 */
        init.headers['Content-Type'] = opts.contentType || 'application/octet-stream';
        init.body = opts.raw;
      }
      if (controller) init.signal = controller.signal;

      if (timeoutMs > 0) {
        timer = setTimeout(() => {
          timedOut = true;
          try { if (controller) controller.abort(); } catch (e) { /* 忽略 */ }
        }, timeoutMs);
      }

      return fetch(url, init).then((response) => response.text().then((text) => ({ response, text }))).then((packed) => {
        const response = packed.response;
        const text = packed.text;
        let payload = null;
        if (text) {
          try { payload = JSON.parse(text); } catch (e) { payload = null; }
        }
        if (response.ok) {
          if (payload && typeof payload === 'object') return payload;
          return { ok: true, data: payload, raw: text };
        }
        const error = payload && payload.error ? payload.error : null;
        const message = error && error.message
          ? String(error.message)
          : '接口请求失败（HTTP ' + response.status + '）';
        throw InterviewApiError(error && error.code ? String(error.code) : 'http_' + response.status, message, {
          status: response.status,
          hint: response.status === 404 ? 'not_found' : '',
        });
      }).catch((err) => {
        if (timedOut) {
          const what = opts.timeoutLabel ? String(opts.timeoutLabel) : '模型响应';
          throw InterviewApiError('timeout', what + '超时，已等待 ' + Math.round(timeoutMs / 1000) + ' 秒，请重试。', { timedOut: true });
        }
        if (isApiError(err)) throw err;
        if (externalSignal && externalSignal.aborted) {
          throw InterviewApiError('aborted', '请求已取消。', { status: 0 });
        }
        const message = err && err.message ? String(err.message) : '网络异常';
        throw InterviewApiError('network', '无法连接宿主接口：' + message, { status: 0 });
      }).then((payload) => {
        if (timer) clearTimeout(timer);
        if (detach) detach();
        if (payload && payload.ok === false) {
          const error = payload.error || {};
          throw InterviewApiError(String(error.code || 'failed'), String(error.message || '操作失败'), { status: 200 });
        }
        return payload;
      }, (err) => {
        if (timer) clearTimeout(timer);
        if (detach) detach();
        throw err;
      });
    }

    /**
     * 会话作用域 API。sessionId/cwd 由调用方每次给出，避免闭包持有过期会话。
     */
    function createInterviewApi() {
      function post(path, body, timeoutMs, signal) {
        return interviewRequest('POST', path, { body: body, timeoutMs: timeoutMs, signal: signal });
      }

      return {
        request: interviewRequest,

        /**
         * 面包屑：界面卡死时，浏览器主线程只能靠这种「发出去就不管」的请求把线索留给宿主。
         * 用 keepalive 保证页面被强杀前请求仍会发出。
         */
        diag(message) {
          diag(message);
        },

        state(sessionId, cwd, signal) {
          return interviewRequest('POST', '/state', {
            body: { sessionId: sessionId, cwd: cwd },
            timeoutMs: TIMEOUT.state,
            signal: signal,
          });
        },

        presence(sessionId, cwd, signal) {
          return interviewRequest('POST', '/presence', {
            body: { sessionId: sessionId, cwd: cwd },
            timeoutMs: TIMEOUT.presence,
            signal: signal,
          });
        },

        browserBridgePairing(sessionId, cwd, platform, signal) {
          return post('/extension/pairing', { sessionId: sessionId, cwd: cwd, platform: platform }, TIMEOUT.browserBridge, signal);
        },

        browserBridgeStatus(sessionId, cwd, signal) {
          return post('/extension/status', { sessionId: sessionId, cwd: cwd }, TIMEOUT.browserBridge, signal);
        },

        browserBridgeRevoke(sessionId, cwd, signal) {
          return post('/extension/revoke', { sessionId: sessionId, cwd: cwd }, TIMEOUT.browserBridge, signal);
        },

        speech(sessionId, cwd, signal) {
          return post('/speech', { sessionId: sessionId, cwd: cwd }, TIMEOUT.speech, signal);
        },

        /**
         * 保存语音设置。apiKey 传空串表示“沿用已保存的 Key”，
         * 宿主按会话落盘，成功后回 settings + speech 两个块。
         */
        speechConfig(sessionId, cwd, settings, signal) {
          const value = settings || {};
          return post('/speech/config', {
            sessionId: sessionId,
            cwd: cwd,
            settings: {
              enabled: value.enabled === true,
              baseUrl: nonEmpty(value.baseUrl) ? String(value.baseUrl).trim() : '',
              apiKey: value.apiKey ? String(value.apiKey) : '',
              model: nonEmpty(value.model) ? String(value.model).trim() : '',
            },
          }, TIMEOUT.speechConfig, signal);
        },

        /**
         * 测试语音服务连通性。连接失败依然是 HTTP 200 + result.ok=false，
         * 因此这里不抛错，由界面读取 result.message 内联展示。
         */
        speechTest(sessionId, cwd, settings, signal) {
          const value = settings || {};
          return post('/speech/test', {
            sessionId: sessionId,
            cwd: cwd,
            settings: {
              baseUrl: nonEmpty(value.baseUrl) ? String(value.baseUrl).trim() : '',
              apiKey: value.apiKey ? String(value.apiKey) : '',
              model: nonEmpty(value.model) ? String(value.model).trim() : '',
            },
          }, TIMEOUT.speechTest, signal);
        },

        reset(sessionId, cwd, signal) {
          return post('/reset', { sessionId: sessionId, cwd: cwd }, TIMEOUT.reset, signal);
        },

        /**
         * 回退单个步骤：step 取 resume|job|rounds|report|optimize。
         * 返回与 /reset、/state 相同的完整快照 { state, files, progress, speech }。
         */
        resetStep(sessionId, cwd, step, signal) {
          return post('/reset-step', {
            sessionId: sessionId,
            cwd: cwd,
            step: step,
          }, TIMEOUT.resetStep, signal);
        },

        /** 可切换的模型清单：{ current, providers:[{id,name,models:[{id,name}]}] }。 */
        models(sessionId, cwd, signal) {
          return post('/models', { sessionId: sessionId, cwd: cwd }, TIMEOUT.models, signal);
        },

        /** 切换本会话使用的模型。 */
        setModel(sessionId, cwd, payload, signal) {
          const value = payload || {};
          return post('/model', {
            sessionId: sessionId,
            cwd: cwd,
            provider: value.provider,
            model: value.model,
          }, TIMEOUT.model, signal);
        },

        /** 保存插件配置（参考答案上限 / 画像字数），写回 profile 的配置层。 */
        settingsSave(sessionId, cwd, settings, signal) {
          const value = settings || {};
          return post('/settings', {
            sessionId: sessionId,
            cwd: cwd,
            settings: {
              referenceMaxChars: value.referenceMaxChars,
              profileChars: value.profileChars,
            },
          }, TIMEOUT.settings, signal);
        },

        /** 把当前会话的成果保存为一条历史归档。 */
        archive(sessionId, cwd, signal) {
          return post('/archive', { sessionId: sessionId, cwd: cwd }, TIMEOUT.archive, signal);
        },

        /** 列出当前会话的历史归档（轻量元信息）。 */
        archives(sessionId, cwd, signal) {
          return post('/archives', { sessionId: sessionId, cwd: cwd }, TIMEOUT.archives, signal);
        },

        /** 读取一条归档的完整快照（含 state / files）。 */
        archiveGet(sessionId, cwd, id, signal) {
          return post('/archive/get', {
            sessionId: sessionId,
            cwd: cwd,
            id: id,
          }, TIMEOUT.archiveGet, signal);
        },

        /** 删除一条历史归档（连同磁盘目录）。 */
        archiveDelete(sessionId, cwd, id, signal) {
          return post('/archive/delete', {
            sessionId: sessionId,
            cwd: cwd,
            id: id,
          }, TIMEOUT.archiveDelete, signal);
        },

        /**
         * 导出浏览器扩展：宿主复制一份到会话目录，同时返回 zip 的 base64。
         * 界面据此既能让用户"下载 zip"，也能直接告诉用户解压后的绝对路径。
         * @param {string} sessionId - 会话标识。
         * @param {string} cwd - 工作目录（可空）。
         * @param {AbortSignal} [signal] - 外部取消信号。
         * @returns {Promise<object>} { path, files, zipBase64, zipName } 信封。
         */
        exportExtension(sessionId, cwd, signal) {
          return post('/extension/export', { sessionId: sessionId, cwd: cwd }, TIMEOUT.extension, signal);
        },

        resume(sessionId, cwd, file, signal) {
          return post('/resume', {
            sessionId: sessionId,
            cwd: cwd,
            name: file.name,
            mime: file.mime,
            dataBase64: file.dataBase64,
          }, TIMEOUT.resume, signal);
        },

        /**
         * 原始字节上传简历（推荐路径）。
         *
         * 直接把 File 作为请求体发给 `/resume/upload`：不经过 base64 与
         * `JSON.stringify`，所以 20MB 的 PDF 也不会把渲染进程拖死。
         *
         * @param {string} sessionId - 会话标识。
         * @param {string} cwd - 工作目录（可空）。
         * @param {File} file - 用户选择的文件。
         * @returns {Promise<object>} 宿主返回的信封。
         */
        /**
         * 分片上传简历：init → 逐片 POST（JSON + base64）→ finish。
         *
         * 为什么不一次性 POST 整个文件：大请求体会在某些运行环境里被直接丢掉，
         * 表现就是「点了上传但什么也没发生」。分片把每个请求压到 256KB，
         * 并且走 JSON——那是这条链路上唯一被反复验证过的请求形态。
         */
        uploadResumeFile(sessionId, cwd, file, onProgress, signal) {
          const size = file && typeof file.size === 'number' ? file.size : 0;
          const name = (file && file.name) || '';
          if (!size) {
            return Promise.resolve({ ok: false, code: 'FILE/EMPTY', message: '文件为空，无法导入。' });
          }
          diag('resume.upload begin size=' + size + ' name=' + name);
          return interviewRequest('POST', '/upload/init', {
            body: { sessionId: sessionId, cwd: cwd || '', name: name },
            timeoutMs: TIMEOUT.uploadInit,
            timeoutLabel: '简历上传',
            signal: signal,
          }).then((created) => {
            if (!created.ok) return created;
            /*
             * 兼容两种信封：宿主直接回 { ok, uploadId, chunkSize }，也可能包一层 data。
             * 之前只读 created.data.uploadId，导致拿到 200 却拿不到会话 id，
             * 于是界面表现为「点了上传、什么也没发生」。
             */
            const session = readUploadSession(created);
            const uploadId = session.uploadId;
            if (!uploadId) {
              return { ok: false, code: 'UPLOAD/INVALID', message: '宿主没有返回上传会话，请重试。' };
            }
            const chunkSize = session.chunkSize;
            diag('resume.upload init ok ' + uploadId + ' chunk=' + chunkSize);
            let offset = 0;
            const report = (percent) => {
              if (typeof onProgress === 'function') {
                try { onProgress(percent); } catch (e) { /* 进度回调不应影响上传 */ }
              }
            };
            report(0);
            const step = () => {
              if (offset >= size) {
                diag('resume.upload finish ' + uploadId);
                return interviewRequest('POST', '/upload/finish', {
                  body: { uploadId: uploadId },
                  timeoutMs: TIMEOUT.resume,
                  timeoutLabel: '简历解析',
                  signal: signal,
                });
              }
              const end = Math.min(size, offset + chunkSize);
              const slice = typeof file.slice === 'function' ? file.slice(offset, end) : file;
              return readBlobBase64(slice).then((dataBase64) => interviewRequest('POST', '/upload/chunk', {
                body: { uploadId: uploadId, dataBase64: dataBase64 },
                timeoutMs: TIMEOUT.uploadChunk,
                timeoutLabel: '简历上传',
                signal: signal,
              })).then((sent) => {
                if (!sent.ok) {
                  diag('resume.upload chunk fail ' + JSON.stringify(sent).slice(0, 160));
                  return sent;
                }
                offset = end;
                report(Math.min(100, Math.round((offset / size) * 100)));
                return step();
              });
            };
            return step();
          });
        },

        job(sessionId, cwd, payload, signal) {
          return post('/job', {
            sessionId: sessionId,
            cwd: cwd,
            url: payload && payload.url ? payload.url : undefined,
            text: payload && payload.text ? payload.text : undefined,
          }, TIMEOUT.job, signal);
        },

        rounds(sessionId, cwd, rounds, signal) {
          return post('/rounds', { sessionId: sessionId, cwd: cwd, rounds: rounds }, TIMEOUT.rounds, signal);
        },

        plan(sessionId, cwd, rounds, top, signal) {
          return post('/plan', {
            sessionId: sessionId,
            cwd: cwd,
            rounds: rounds,
            top: typeof top === 'number' && Number.isFinite(top) ? Math.round(top) : undefined,
          }, TIMEOUT.plan, signal);
        },

        /** 停止生成：保留已生成题目，立刻返回（不等当前这题超时）。 */
        planStop(sessionId, cwd) {
          return post('/plan/stop', { sessionId: sessionId, cwd: cwd }, TIMEOUT.browserBridge);
        },

        start(sessionId, cwd, payload, signal) {
          return post('/start', {
            sessionId: sessionId,
            cwd: cwd,
            mode: payload && payload.mode ? payload.mode : 'all',
            n: payload && typeof payload.n === 'number' ? payload.n : undefined,
            rounds: payload && payload.rounds ? payload.rounds : undefined,
          }, TIMEOUT.start, signal);
        },

        answer(sessionId, cwd, payload, signal) {
          return post('/answer', {
            sessionId: sessionId,
            cwd: cwd,
            questionId: payload.questionId,
            text: payload.text,
            input: payload.input === 'voice' ? 'voice' : 'text',
          }, TIMEOUT.answer, signal);
        },

        /**
         * 一次提交本次面试的全部作答。
         * @param {string} sessionId - 会话标识。
         * @param {string|undefined} cwd - 工作目录。
         * @param {Record<string, string>} answers - 题目 id → 答案文本。
         * @param {AbortSignal} [signal] - 取消信号。
         * @returns {Promise<object>} 信封。
         */
        answerAll(sessionId, cwd, answers, signal) {
          return post('/answer/all', {
            sessionId: sessionId,
            cwd: cwd,
            answers: answers || {},
          }, TIMEOUT.answer, signal);
        },

        transcribe(sessionId, cwd, payload, signal) {
          return post('/transcribe', {
            sessionId: sessionId,
            cwd: cwd,
            audioBase64: payload.audioBase64,
            mime: payload.mime || 'audio/wav',
            language: payload.language || undefined,
          }, TIMEOUT.transcribe, signal);
        },

        report(sessionId, cwd, signal) {
          return post('/report', { sessionId: sessionId, cwd: cwd }, TIMEOUT.report, signal);
        },

        optimize(sessionId, cwd, signal) {
          return post('/optimize', { sessionId: sessionId, cwd: cwd }, TIMEOUT.optimize, signal);
        },

        /** 日志/下载直链，交给浏览器携带 cookie 打开。 */
        artifactUrl(sessionId, cwd, path) {
          return API_BASE + '/artifact' + buildQuery({ sessionId: sessionId, cwd: cwd, path: path });
        },

        openArtifact(sessionId, cwd, path) {
          const target = API_BASE + '/artifact' + buildQuery({ sessionId: sessionId, cwd: cwd, path: path });
          try {
            if (typeof window !== 'undefined' && typeof window.open === 'function') {
              const win = window.open(target, '_blank', 'noopener,noreferrer');
              if (win) return target;
            }
          } catch (e) { /* 被拦截时退回同页跳转 */ }
          try {
            if (typeof window !== 'undefined' && window.location) window.location.href = target;
          } catch (e) { /* 忽略 */ }
          return target;
        },

        /* 供冒烟测试直接验证上传会话的两种信封；界面本身用的是同一份实现。 */
        readUploadSession: readUploadSession,
      };
    }

    /** 读取文件为 base64（去掉 data URL 前缀）。 */
    function readFileBase64(file) {
      return new Promise((resolve, reject) => {
        try {
          const reader = new FileReader();
          reader.onload = () => {
            const result = String(reader.result || '');
            const comma = result.indexOf(',');
            resolve(comma >= 0 ? result.slice(comma + 1) : result);
          };
          reader.onerror = () => reject(new Error('读取文件失败'));
          reader.readAsDataURL(file);
        } catch (err) {
          reject(err);
        }
      });
    }

    function guessMime(name) {
      const ext = fileExt(name);
      if (ext === 'pdf') return 'application/pdf';
      if (ext === 'docx') return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      if (ext === 'doc') return 'application/msword';
      if (ext === 'md' || ext === 'markdown') return 'text/markdown';
      return 'text/plain';
    }

    /** 把 File 变成 /resume 需要的载荷。 */
    function toResumePayload(file) {
      async function run() {
        const base64 = await readFileBase64(file);
        return {
          name: file.name,
          mime: file.type || guessMime(file.name),
          dataBase64: base64,
          size: file.size,
        };
      }
      return run();
    }

    /* ------------------------------------------------------------------ *
     * PCM 采集 → 16kHz / 16-bit / mono WAV
     * ------------------------------------------------------------------ */
    const WAV_SAMPLE_RATE = 16000;

    function floatToInt16(input) {
      const out = new Int16Array(input.length);
      for (let i = 0; i < input.length; i += 1) {
        let sample = input[i];
        if (sample > 1) sample = 1;
        else if (sample < -1) sample = -1;
        out[i] = sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff);
      }
      return out;
    }

    /** 线性重采样到 16k，足够本地 ASR 使用。 */
    function resampleTo16k(input, sourceRate) {
      if (!sourceRate || sourceRate === WAV_SAMPLE_RATE || !input.length) return input;
      const ratio = sourceRate / WAV_SAMPLE_RATE;
      const length = Math.max(1, Math.floor(input.length / ratio));
      const out = new Float32Array(length);
      for (let i = 0; i < length; i += 1) {
        const pos = i * ratio;
        const left = Math.floor(pos);
        const right = Math.min(left + 1, input.length - 1);
        const mix = pos - left;
        out[i] = input[left] * (1 - mix) + input[right] * mix;
      }
      return out;
    }

    function mergeFloat32(chunks) {
      let total = 0;
      for (let i = 0; i < chunks.length; i += 1) total += chunks[i].length;
      const merged = new Float32Array(total);
      let offset = 0;
      for (let i = 0; i < chunks.length; i += 1) {
        merged.set(chunks[i], offset);
        offset += chunks[i].length;
      }
      return merged;
    }

    function encodeWavBase64(samples, sampleRate) {
      const pcm = floatToInt16(samples);
      const dataBytes = pcm.length * 2;
      const buffer = new ArrayBuffer(44 + dataBytes);
      const view = new DataView(buffer);
      const writeString = (offset, text) => {
        for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
      };
      writeString(0, 'RIFF');
      view.setUint32(4, 36 + dataBytes, true);
      writeString(8, 'WAVE');
      writeString(12, 'fmt ');
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true);
      view.setUint16(22, 1, true);
      view.setUint32(24, sampleRate, true);
      view.setUint32(28, sampleRate * 2, true);
      view.setUint16(32, 2, true);
      view.setUint16(34, 16, true);
      writeString(36, 'data');
      view.setUint32(40, dataBytes, true);
      const bytes = new Uint8Array(buffer);
      bytes.set(new Uint8Array(pcm.buffer), 44);
      return arrayBufferToBase64(buffer);
    }

    function arrayBufferToBase64(buffer) {
      const bytes = new Uint8Array(buffer);
      let binary = '';
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
      }
      try {
        return btoa(binary);
      } catch (e) {
        return '';
      }
    }

    function rmsLevel(samples) {
      if (!samples || !samples.length) return 0;
      let sum = 0;
      for (let i = 0; i < samples.length; i += 1) sum += samples[i] * samples[i];
      const rms = Math.sqrt(sum / samples.length);
      return Math.min(1, rms * 4.2);
    }

    /**
     * 录音器：优先 WebAudio（ScriptProcessor 采集 PCM → WAV），
     * 环境不支持时退回 MediaRecorder（webm/opus）。
     */
    function createVoiceRecorder() {
      const state = {
        stream: null,
        context: null,
        source: null,
        processor: null,
        recorder: null,
        chunks: [],
        level: 0,
        mode: 'pcm',
        startedAt: 0,
        error: '',
      };

      function support() {
        const nav = typeof navigator !== 'undefined' ? navigator : null;
        const hasMedia = !!(nav && nav.mediaDevices && typeof nav.mediaDevices.getUserMedia === 'function');
        return {
          hasMedia,
          hasAudioContext: typeof (window.AudioContext || window.webkitAudioContext) === 'function',
          hasMediaRecorder: typeof window.MediaRecorder === 'function',
        };
      }

      function getLevel() {
        return state.level;
      }

      function reset() {
        state.chunks = [];
        state.level = 0;
        state.error = '';
      }

      function teardown() {
        try {
          if (state.processor) {
            state.processor.disconnect();
            state.processor.onaudioprocess = null;
          }
        } catch (e) { /* 忽略 */ }
        try { if (state.source) state.source.disconnect(); } catch (e) { /* 忽略 */ }
        try { if (state.context && state.context.state === 'running') state.context.close(); } catch (e) { /* 忽略 */ }
        try {
          if (state.stream) {
            const tracks = state.stream.getTracks();
            for (let i = 0; i < tracks.length; i += 1) tracks[i].stop();
          }
        } catch (e) { /* 忽略 */ }
        if (state.recorder) {
          try { state.recorder.stop(); } catch (e) { /* 忽略 */ }
        }
        state.stream = null;
        state.context = null;
        state.source = null;
        state.processor = null;
        state.recorder = null;
      }

      function startPcm(stream) {
        const Ctor = window.AudioContext || window.webkitAudioContext;
        const context = new Ctor();
        const source = context.createMediaStreamSource(stream);
        const node = context.createScriptProcessor(4096, 1, 1);
        node.onaudioprocess = (event) => {
          const buffer = event.inputBuffer.getChannelData(0);
          state.chunks.push(new Float32Array(buffer));
          state.level = rmsLevel(buffer);
        };
        source.connect(node);
        // 部分浏览器需要连到目的地才会持续触发 onaudioprocess；音量近乎静音。
        node.connect(context.destination);
        state.context = context;
        state.source = source;
        state.processor = node;
        state.mode = 'pcm';
      }

      function startFallback(stream) {
        const options = {};
        try { options.mimeType = 'audio/webm;codecs=opus'; } catch (e) { /* 忽略 */ }
        const recorder = new window.MediaRecorder(stream, options);
        state.chunks = [];
        recorder.ondataavailable = (event) => {
          if (event.data && event.data.size) state.chunks.push(event.data);
        };
        recorder.start();
        state.recorder = recorder;
        state.mode = 'webm';
      }

      function start() {
        reset();
        const caps = support();
        if (!caps.hasMedia) {
          return Promise.reject(InterviewApiError('no_media', '当前环境不支持麦克风采集。', {}));
        }
        return navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        }).then((stream) => {
          state.stream = stream;
          state.startedAt = Date.now();
          if (caps.hasAudioContext) {
            try {
              startPcm(stream);
              return { mode: 'pcm' };
            } catch (err) {
              state.error = err && err.message ? String(err.message) : 'AudioContext 初始化失败';
            }
          }
          if (caps.hasMediaRecorder) {
            startFallback(stream);
            return { mode: 'webm' };
          }
          teardown();
          throw InterviewApiError('no_recorder', '当前浏览器无法录制音频。', {});
        });
      }

      function stop() {
        const mode = state.mode;
        const sampleRate = state.context && state.context.sampleRate ? state.context.sampleRate : 48000;
        const startedAt = state.startedAt;

        if (mode === 'webm') {
          const recorder = state.recorder;
          const chunks = state.chunks;
          return new Promise((resolve) => {
            const finish = () => {
              const blob = new Blob(chunks, { type: 'audio/webm' });
              teardown();
              const reader = new FileReader();
              reader.onload = () => {
                const result = String(reader.result || '');
                const comma = result.indexOf(',');
                resolve({
                  audioBase64: comma >= 0 ? result.slice(comma + 1) : result,
                  mime: 'audio/webm',
                  sampleRate: 0,
                  seconds: Math.max(0.2, (Date.now() - startedAt) / 1000),
                  mode: 'webm',
                });
              };
              reader.onerror = () => resolve({ audioBase64: '', mime: 'audio/webm', sampleRate: 0, seconds: 0, mode: 'webm' });
              reader.readAsDataURL(blob);
            };
            try {
              if (recorder && recorder.state !== 'inactive') {
                recorder.onstop = finish;
                recorder.stop();
              } else {
                finish();
              }
            } catch (e) {
              finish();
            }
          });
        }

        const merged = mergeFloat32(state.chunks);
        teardown();
        const resampled = resampleTo16k(merged, sampleRate);
        const seconds = resampled.length / WAV_SAMPLE_RATE;
        const audioBase64 = resampled.length ? encodeWavBase64(resampled, WAV_SAMPLE_RATE) : '';
        return Promise.resolve({
          audioBase64: audioBase64,
          mime: 'audio/wav',
          sampleRate: WAV_SAMPLE_RATE,
          seconds: seconds,
          mode: 'pcm',
        });
      }

      function cancel() {
        teardown();
        reset();
      }

      return {
        support: support,
        start: start,
        stop: stop,
        cancel: cancel,
        getLevel: getLevel,
        mode: () => state.mode,
      };
    }
